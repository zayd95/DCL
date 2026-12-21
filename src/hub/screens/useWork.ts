import type { Change } from '../brain/meaning';
import { useMemo, useState, useEffect } from 'react';
import { workspace, workScope, resolveWork, missing, type Work, type Kind } from '../brain/work';
import { canOpenOp } from './Operations';
import { useNav } from '../nav';
import { supabase, type Profile } from '../supabase';

export function useWork(profile: Profile, active: boolean) {
  const scope = workScope(profile);
  const desk = useMemo(() => workspace(scope), [scope]);
  const { openOp } = useNav();
  const [, refresh] = useState(0);
  const [checking, check] = useState(false);
  const [issue, warn] = useState('');
  const permits = (k: Kind) => canOpenOp(profile.role, k);
  const rows = desk.list().filter((w) => permits(w.kind));
  const update = () => {
    warn('');
    refresh((n) => n + 1);
  };
  useEffect(() => {
    const change = () => refresh((n) => n + 1);
    window.addEventListener('storage', change);
    return () => window.removeEventListener('storage', change);
  }, []);
  const session = useMemo(() => ({ current: true }), [scope, active]);
  useEffect(() => {
    session.current = true;
    return () => {
      session.current = false;
    };
  }, [session]);
  function turn(text: string) {
    const response = desk.turn(text, permits);
    if (response) update();
    return response;
  }
  async function review(w: Work) {
    if (checking || !active || !permits(w.kind) || missing(w)) return;
    check(true);
    warn('');
    try {
      const [p, c, d] = await Promise.all([
        w.values.product ? supabase.from('products').select('name,sku,unit_type').eq('active', true) : null,
        w.values.client ? supabase.from('clients').select('name',{count:'exact'}).eq('active', true) : null,
        w.values.depot || w.values.from
          ? supabase.from('depots').select('name,code').eq('active', true)
          : null,
      ]);
      if (!session.current) return;
      if (p?.error || c?.error || d?.error) throw Error('Catalogue indisponible. Réessaie dans un instant.');
      if (c && (!c.data || c.count!==c.data.length)) throw Error('Catalogue clients incomplet. Création suspendue.');
      if (!desk.list().some((r) => r.id === w.id))
        throw Error('Brouillon modifié ou expiré. Reprends-le pour vérifier.');
      const preset = resolveWork(w, {
        products: p?.data ?? [],
        clients: c?.data ?? [],
        depots: d?.data ?? [],
      });
      openOp(w.kind, preset);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      check(false);
    }
  }
  function apply(kind: Kind, values: Change, expected?: string) {
    if (!permits(kind)) return { text: 'Ton rôle ne permet pas de préparer cette opération.' };
    const answer = desk.apply(kind, values, expected);
    update();
    return answer;
  }
  return {
    rows,
    apply,
    current: desk.current,
    review,
    checking,
    issue,
    turn,
    focused: desk.focused,
    pause: desk.pause,
    scope,
  };
}
