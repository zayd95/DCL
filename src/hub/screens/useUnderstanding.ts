import { safeReadQuestion } from '../brain/conversation';
import { recentDiscussion, type Knowledge } from '../brain/discussion';
import { languages, type Preferences } from '../brain/oury';
import { useRef } from 'react';
import { supabase, type Profile } from '../supabase';
import { frame, grounded, interpret, askAgain } from '../brain/meaning';
import { type Feedback, type Kind, norm } from '../brain/work';
import { type RepAnswer } from '../brain/repDesk';
import type { useWork } from './useWork';
import type { useRepDesk } from './useRepDesk';

type Answer = Feedback & Knowledge & { rep?: RepAnswer };

// The active draft is the source of truth even if the user switches between
// spoken and written messages. Never send the journal, saved notes or files.
export function useUnderstanding(
  profile: Profile,
  desk: ReturnType<typeof useWork>,
  reps: ReturnType<typeof useRepDesk>,
  messages: Answer[],
  prefs: Preferences,
) {
  const latest = useRef(messages);
  latest.current = messages;
  return async function understandTurn(
    text: string,
    valid = () => true,
    spoken = false,
    display?: (text: string) => void,
    general = false,
  ): Promise<Answer | undefined> {
    if (
      !profile.direction ||
      !valid() ||
      /^(?:mes notes|retiens|note pour moi|souviens|oublie|rappelle moi|mot de passe|code pin)\b/.test(
        norm(text),
      )
    )
      return;
    const work = desk.current();
    const prior = work ? undefined : reps.current();
    const last = latest.current
      .slice()
      .reverse()
      .find((x) => x.rep || x.work);
    const question =
      last && ((work?.id && last.work?.id === work.id) || (prior && last.rep?.plan?.id === prior.id))
        ? last.text.split('\n').find((s) => s.endsWith('?'))
        : '';
    const previous = spoken
      ? latest.current
          .slice()
          .reverse()
          .find((m) => m.discussion || m.work || m.rep)
      : latest.current.at(-1);
    const discussing = !!previous?.discussion;
    const ctx = frame(work, prior, discussing ? '' : question?.slice(0, 180));
    const reply = await interpret(
      text,
      ctx,
      async () => (await supabase.auth.getSession()).data.session?.access_token,
      {
        history: recentDiscussion(latest.current),
        discussing,
        language: languages[prefs.lang],
        detailed: prefs.style === 'Détaillé',
        spoken,
        display,
      },
    );
    if (!valid()) return;
    if (reply && 'text' in reply) return reply;
    const result = reply && 'action' in reply ? reply : undefined;
    if (general) return;
    if (
      work?.id !== desk.current()?.id ||
      (!work && JSON.stringify(reps.current()) !== JSON.stringify(prior))
    )
      return { text: 'Le dossier a changé pendant ta réponse. Reprends-le pour vérifier.' };
    const clarification = (): Answer => ({
      text:
        ctx.expect === 'method'
          ? 'Je garde le montant. Quel moyen de paiement dois-je retenir pour ce versement ?'
          : ctx.expect === 'amount'
            ? 'Quel montant a été réellement versé ?'
            : question || askAgain,
    });
    if ((!result || result.action === 'other' || result.action === 'clarify') && safeReadQuestion(text))
      return;
    if (!result || result.action === 'other') {
      // A short unclassified answer to a payment question is never a client search.
      if (
        ctx.expect === 'method' &&
        !text.includes('?') &&
        text.trim().split(/\s+/).length <= 3 &&
        !reps.matches(text) &&
        !work
      )
        return clarification();
      return;
    }
    if (result.action === 'clarify') return clarification();
    const patch = grounded(text, result);
    if (!patch) return clarification();
    const key = result.action;
    if (key === 'continue' && !work && (!prior?.kind || !['cash', 'deposit', 'credit'].includes(prior.kind)))
      return;
    if (key === 'continue' && !Object.keys(patch).length) return clarification();
    if (ctx.expect === 'method' && key === 'rep_account' && !patch.person && !text.includes('?'))
      return clarification();
    if (ctx.kind === 'rep_payment' && key === 'encaissement' && !patch.person) return clarification();
    if (['reception', 'vente', 'transfert', 'encaissement'].includes(key) || (key === 'continue' && work)) {
      const kind = key === 'continue' ? work!.kind : (key as Kind);
      if (prior?.kind && kind === 'encaissement' && !patch.person)
        return { text: 'Est-ce pour le commercial en cours ou pour un client direct ?' };
      if (
        work?.kind === kind &&
        patch.person &&
        work.values.client &&
        norm(patch.person) !== norm(work.values.client)
      )
        return {
          text: 'Un autre dossier est ouvert. Termine-le ou abandonne-le avant de changer de client.',
        };
      if (key !== 'continue' && !Object.keys(patch).length) return;
      return desk.apply(kind, patch, work?.kind === kind ? work.id : undefined);
    }
    if (key === 'rep_payment' && !patch.person && !prior && work) return clarification();
    if (key === 'rep_account' && !patch.person && !prior) return;
    if (key === 'rep_issue' && patch.product)
      return { text: 'Pour cette sortie, précise le lot et le dépôt afin de vérifier le produit.' };
    if (!['rep_issue', 'rep_payment', 'continue', 'rep_account', 'rep_list', 'receivables'].includes(key))
      return;
    const rep = await reps.turn(text, valid, { action: key, fields: patch });
    if (rep.plan && valid()) desk.pause();
    return { text: rep.text, rep };
  };
}
