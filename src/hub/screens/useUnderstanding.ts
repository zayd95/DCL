import { collectBrief, renderBrief, type Brief, type Step } from '../brain/brief';
import { recentClient, clientRead, clientReader, type ClientSubject } from '../brain/clientRead';
import { runAgents, type Intent } from '../brain/agents';
import { fileStock, stockReport, stockDepotMatches, stockDepotFollowUp, productFollowUp, type StockScope, type StockDepot, type Position, type Ownership } from '../brain/inventory';
import { stockQuestion, periodOf } from '../brain/stockQuestion';
import type { Source } from '../brain/stockStudy';
import type { Job } from '../StockLab';
import { rpc, canSeeFinance } from '../supabase';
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

type Answer = Feedback & Knowledge & { briefHistory?: Brief[]; clientSubject?: ClientSubject; documentAction?:'document_advice'|'document_receipt'; stockScope?: StockScope; source?: 'file' | 'stock'; study?: Job; rep?: RepAnswer };

// The active draft is the source of truth even if the user switches between
// spoken and written messages. Never send the journal, saved notes or files.
export function useUnderstanding(
  profile: Profile,
  desk: ReturnType<typeof useWork>,
  reps: ReturnType<typeof useRepDesk>,
  messages: Answer[],
  prefs: Preferences,
  sheet: { current: Source | undefined },
) {
  const latest = useRef(messages);
  latest.current = messages;
  return async function understandTurn(
    text: string,
    valid = () => true,
    spoken = false,
    display?: (text: string) => void,
    general = false,
    attached = false,
    document = false,
    documentTurn = false,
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
          .find((m) => m.briefHistory || m.clientSubject || m.discussion || m.work || m.rep || m.source)
      : latest.current.at(-1);
    const discussing = !!previous?.discussion;
    const ctx = frame(work, prior, discussing ? '' : question?.slice(0, 180));
    const client = attached ? undefined : recentClient(latest.current);
    ctx.briefFollowUp = !!previous?.briefHistory && !attached;
    ctx.clientFollowUp = !!client;
    ctx.inventory = !!sheet.current;
    ctx.attached = attached;
    ctx.document = document;
    ctx.documentTurn = documentTurn;
    ctx.source = previous?.source;
    const scope = !attached && previous?.source === 'stock' ? previous.stockScope : undefined;
    const filter = productFollowUp(text, scope);
    const depotFollowUp = !!scope?.depots && stockDepotFollowUp(text, scope.depots);
    ctx.productFollowUp = !!filter || depotFollowUp;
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
    if (document && (result?.action==='document_advice'||result?.action==='document_receipt'))
      return {text:'',documentAction:result.action};
    if (document && !sheet.current && (result?.action==='file'||result?.action==='file_lots'))
      return {text:'',documentAction:'document_advice'};
    if (
      work?.id !== desk.current()?.id ||
      (!work && JSON.stringify(reps.current()) !== JSON.stringify(prior))
    )
      return { text: 'Le dossier a changé pendant ta réponse. Reprends-le pour vérifier.' };
    if (result?.action==='direction_brief' && !attached) {
      if (!canSeeFinance(profile.role) || !__RECEPTION_PREVIEW__)
        return {text:'Ce bilan est réservé à la direction en préversion.'};
      const facts=await collectBrief({
        lots:()=>rpc('pilot_snapshot',{}),
        book:()=>rpc('rep_snapshot',{}),
        stock:async()=>{
          const r=await supabase.from('v_stock_lots')
            .select('lot_id,depot_code,product_name,lot_number,quantity,unit_type,fefo_status',{count:'exact'})
            .is('owner_client_id',null).gt('quantity',0).limit(1000);
          if(r.error||!r.data||r.data.length!==r.count)throw Error('Stock incomplet');
          return r.data;
        },
        debts:async()=>{
          const r=await supabase.from('v_client_balances')
            .select('client_name,balance_xof,overdue_xof',{count:'exact'}).gt('balance_xof',0).limit(500);
          if(r.error||!r.data||r.data.length!==r.count)throw Error('Créances incomplètes');
          return r.data;
        },
      });
      if(!valid())return;
      const history=previous?.briefHistory??[];
      let steps:Step[]=[];
      try {
        const token=(await supabase.auth.getSession()).data.session?.access_token;
        if(!token||!valid())return;
        if(Object.keys(facts).length){
          const response=await fetch('/api/interpret',{
            method:'POST',redirect:'error',signal:AbortSignal.timeout(39000),
            headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
            body:JSON.stringify({text,language:languages[prefs.lang],context:frame(),brief:{facts,previous:history}}),
          });
          if(response.ok)steps=(await response.json()).steps??[];
        }
      } catch { /* Show local sources if private synthesis times out. */ }
      if(!valid())return;
      const answer=renderBrief(facts,steps);
      const next={question:text.slice(0,1200),answer:answer.slice(0,2000)};
      return {text:answer,briefHistory:[...history,next].slice(-3)};
    }
    if (result?.action.startsWith('client_') && !attached)
      return clientRead(text,result,client,clientReader(supabase),canSeeFinance(profile.role),prefs.lang==='en-US');
    if (result && !attached && result.action.startsWith('report_')) {
      if (!canSeeFinance(profile.role)) return {text:'Cette consultation est réservée à la direction.'};
      const intent = result.action.slice('report_'.length) as Intent;
      const source = intent === 'capital' ? 'journal commercial'
        : intent === 'all' ? 'lots, ventes et journal commercial' : 'lots et ventes';
      return {text:'Depotek · '+source+'\n'+await runAgents(intent,rpc)};
    }
    const clarification = (): Answer => ({
      text:
        ctx.expect === 'method'
          ? 'Je garde le montant. Quel moyen de paiement dois-je retenir pour ce versement ?'
          : ctx.expect === 'amount'
            ? 'Quel montant a été réellement versé ?'
            : question || askAgain,
    });
    const q = norm(text);
    if (
      result?.action === 'promise' ||
      (/\b(?:reglera|paiera|payera|versera|enverra|promet|(?:prevoit de|compte|projette de) (?:me |nous )?(?:faire parvenir|envoyer|verser|solder|payer|regler)|va (?:payer|regler|verser))\b/.test(
        q,
      ) &&
        !text.includes('?'))
    )
      return {
        text:
          'C’est une promesse. Aucun versement ajouté.' +
          (prior?.kind || work ? ' Le brouillon reste inchangé.' : ''),
      };
    const entities = [...new Set(q.match(/\b(?:ods|boxus)\b/g))].map((v) => v.toUpperCase());
    const entity = entities.length === 1 ? entities[0] : filter ? scope?.entity : undefined;
    // Entity and product are independent dimensions, even if the router conflates them.
    const productFilter = (value?: string) =>
      value && !entities.includes(value.toUpperCase()) ? value : undefined;
    if (result?.action === 'file' || result?.action === 'file_lots') {
      const src = sheet.current;
      if (!src) return { text: 'Joins le tableau à lire.' };
      const topic = stockQuestion(text);
      const fields = grounded(text, result);
      if (!fields) return { text: 'Quelle partie du fichier veux-tu vérifier ?' };
      return {
        source: 'file',
        text: fileStock(src, result.action === 'file_lots', fields.depot, productFilter(fields.product), entity),
        study: topic ? { src, topic, days: periodOf(text) || 7 } : undefined,
      };
    }
    if (result?.action === 'stock') {
      if (!canSeeFinance(profile.role)) return { text: 'Cette consultation est réservée à la direction.' };
      const fields = grounded(text, result);
      if (!fields) return { text: 'Pour quel dépôt ?' };
      try {
        const [positions, owners, registry] = await Promise.all([
          supabase
            .from('v_stock_lots')
            .select('lot_id,depot_code,product_name,lot_number,quantity,unit_type,fefo_status', { count: 'exact' })
            .is('owner_client_id', null)
            .gt('quantity', 0)
            .limit(1000),
          rpc<Ownership[]>('pilot_snapshot', {}),
          supabase.from('depots').select('code,name'),
        ]);
        if (positions.error || !positions.data || positions.count !== positions.data.length)
          return { text: 'Inventaire partiel. Je ne peux pas garantir le total.' };
        if (registry.error || !registry.data)
          return { text: 'Liste des dépôts indisponible. Je ne peux pas vérifier ce stock.' };
        const rows = positions.data as Position[];
        const depots = registry.data as StockDepot[];
        const mentioned = stockDepotMatches(text, depots);
        const named = fields.depot ? stockDepotMatches(fields.depot, depots) : [];
        if (mentioned.length > 1 || named.length > 1)
          return { text: 'Tu as cité plusieurs dépôts. Lequel veux-tu consulter ?' };
        if ((!mentioned.length && fields.depot && !named.length) ||
            (!mentioned.length && /\balmadies\b/.test(q)))
          return { text: 'De quel dépôt parles-tu ?' };
        const depot = mentioned[0] || named[0] || (filter ? scope?.depot : undefined);
        const product = depotFollowUp ? scope?.product : filter || productFilter(fields.product);
        const owner = depotFollowUp ? entity || scope?.entity : entity;
        return {
          source: 'stock',
          stockScope: { depot, entity: owner, product, products: [...new Set(rows.map(row => row.product_name))], depots },
          text: stockReport(rows, owners, depot, owner, product, depots),
        };
      } catch {
        return { text: 'Stock Depotek indisponible. Je ne peux pas vérifier les quantités.' };
      }
    }
    if (attached) return;
    if (result?.action === 'rep_held') {
      const patch = grounded(text, result);
      if (!patch?.qty || !patch.sold || Number(patch.sold) > Number(patch.qty))
        return { text: 'Combien de cartons confiés et combien revendus sur cette sortie ?' };
      const rep = patch.person
        ? await reps.turn(text, valid, { action: 'rep_account', fields: { person: patch.person } })
        : undefined;
      const left = Number(patch.qty) - Number(patch.sold);
      return {
        text:
          'D’après tes indications · ' +
          patch.qty +
          ' confiés − ' +
          patch.sold +
          ' revendus = ' +
          left +
          ' cartons encore confiés, hors retours. Aucun encaissement déduit.' +
          (rep ? '\nDepotek · journal commercial\n' + rep.text : ''),
        rep,
      };
    }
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
    const prefix = rep.plan?.kind ? 'Brouillon · rien de comptabilisé\n' : '';
    return { text: prefix + rep.text + '\nDepotek · journal commercial', rep };
  };
}
