import { privateStorage } from '../brain/privateStorage';
import type { Change, Meaning } from '../brain/meaning';

import { useEffect, useMemo, useState, useRef } from 'react';
import {
  commercialChange,
  combinedDebts,
  collectionAnswer,
  attention,
  repMemory,
  repIntent,
  repAnswer,
  type RepAnswer,
  type RepPlan,
} from '../brain/repDesk';
import { remoteStore, synchronizer } from '../brain/sync';
import { rpc, supabase, canSeeFinance, type Profile } from '../supabase';
import type { Snapshot } from './repLedger';
import { norm } from '../brain/work';
import { useNav } from '../nav';

export function useRepDesk(profile: Profile, scope: string, active: boolean) {
  const { openCommercial } = useNav();
  const finance = canSeeFinance(profile.role);
  const store = useMemo(() => repMemory(scope), [scope]);
  const [alert, show] = useState<string>();
  const [status, report] = useState('');
  const [, refresh] = useState(0);
  const command = useRef<(choice?: 'local' | 'remote') => Promise<boolean>>(async () => true);
  const [conflict, setConflict] = useState(false);
  const [version, renew] = useState(0);
  useEffect(() => {
    if (!finance || !active) return;
    let valid = true;
    const check = () =>
      rpc<Snapshot>('rep_snapshot', {})
        .then((book) => {
          if (valid) show(attention(book));
        })
        .catch(() => {
          if (valid) show(undefined);
        });
    void check();
    window.addEventListener('focus', check);
    return () => {
      valid = false;
      window.removeEventListener('focus', check);
    };
  }, [scope, finance, active]);
  useEffect(() => {
    if (!profile.direction || !finance) return;
    let alive = true,
      busy = false,
      paused = false;
    let sync: ReturnType<typeof synchronizer>;
    try {
      sync = synchronizer(scope, privateStorage(), remoteStore(supabase, profile.id));
    } catch {
      report('Mémoire locale indisponible.');
      return;
    }
    let polls = 0;
    const run = async (force = false, choice?: 'local' | 'remote') => {
      if (!alive || busy || (paused && !choice)) return false;
      busy = true;
      try {
        const before = privateStorage().getItem('oury.scenario.' + scope);
        const conflicts = await sync(force, choice);
        if (!alive) return false;
        paused = !!conflicts.length;
        setConflict(paused);
        report(paused ? 'Ce dossier a été modifié sur deux appareils. Quel exemplaire garder ?' : '');
        if (before !== privateStorage().getItem('oury.scenario.' + scope)) renew((n) => n + 1);
        if (force || paused) refresh((n) => n + 1);
        return !paused;
      } catch {
        if (alive) report('Mémoire sur cet appareil · synchronisation en attente.');
        return false;
      } finally {
        busy = false;
      }
    };
    command.current = (choice) => run(true, choice);
    const resume = () => {
      void run(!document.hidden);
    };
    const flush = () => {
      void run();
    };
    const timer = setInterval(() => {
      if (!document.hidden) void run(++polls % 15 === 0);
    }, 1500);
    void run(true);
    window.addEventListener('focus', resume);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', resume);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener('focus', resume);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [scope, finance, profile.direction, profile.id]);
  const prior = finance ? store.get() : undefined;
  async function turn(
    text: string,
    valid = () => true,
    interpreted?: { action: Meaning['action']; fields: Change },
  ): Promise<RepAnswer> {
    if (!finance) return { text: 'Les comptes commerciaux nécessitent un accès aux créances.' };
    if (/^(?:annule|oublie|abandonne)(?: le (?:dossier|brouillon) commercial)?[.! ]*$/i.test(text)) {
      if (valid()) {
        store.put();
        void command.current();
        refresh((n) => n + 1);
      }
      return { text: 'Dossier commercial fermé. Le journal reste inchangé.' };
    }
    try {
      if (interpreted?.action === 'receivables' || combinedDebts(text)) {
        const [book, clients] = await Promise.allSettled([
          rpc<Snapshot>('rep_snapshot', {}),
          supabase
            .from('v_client_balances')
            .select('client_name,balance_xof,overdue_xof', { count: 'exact' })
            .gt('balance_xof', 0)
            .order('overdue_xof', { ascending: false })
            .order('balance_xof', { ascending: false }),
        ]);
        const direct = clients.status === 'fulfilled' && !clients.value.error ? clients.value : undefined;
        return collectionAnswer(
          book.status === 'fulfilled' ? book.value : undefined,
          direct?.data ?? undefined,
          direct?.count == null || direct.count > direct.data!.length,
        );
      }
      const prev = store.get();
      const book = await rpc<Snapshot>('rep_snapshot', {});
      const answer = interpreted
        ? commercialChange(interpreted.action, interpreted.fields, book, prev)
        : repAnswer(text, book, prev);
      if (!valid()) return { text: 'Tour interrompu.' };
      if (answer.plan) {
        if (
          prev?.kind &&
          (prev.id !== answer.plan.id ||
            (answer.plan.kind &&
              prev.kind !== answer.plan.kind &&
              !interpreted?.fields.terms &&
              !/^(?:non|corrige|finalement|reprends|a la revente|des la sortie|a credit|credit|depot|en fait|rectifie|plutot)/.test(
                norm(text),
              )))
        ) {
          return {
            text:
              'Un brouillon est déjà ouvert pour ' +
              prev.name +
              '. Reprends-le ou abandonne-le avant le suivant.',
            options: ['Reprends le dossier commercial', 'Abandonne le dossier commercial'],
          };
        }
        if (JSON.stringify(prev) !== JSON.stringify(store.get()))
          return { text: 'Le brouillon a changé. Reprends la dernière version avant de continuer.' };
        if ((!prev?.kind || answer.plan.kind) && JSON.stringify(prev)!==JSON.stringify(answer.plan)) {
          store.put(answer.plan);
          void command.current();
        }
      }
      refresh((n) => n + 1);
      return answer;
    } catch {
      return { text: 'Journal commercial indisponible. Réessaie avant de te fier au solde.' };
    }
  }
  function matches(t: string) {
    return (
      repIntent(t, finance ? store.get() : undefined) ||
      /^(?:abandonne|oublie|annule) le (?:dossier|brouillon) commercial/i.test(t)
    );
  }
  function review(plan: RepPlan) {
    if (!finance || conflict) return;
    openCommercial?.(plan);
  }
  return {
    turn,
    matches,
    alert,
    prior,
    current: () => (finance ? store.get() : undefined),
    review,
    version,
    status,
    conflict,
    resolve: command,
    forget: () => store.put(),
  };
}
