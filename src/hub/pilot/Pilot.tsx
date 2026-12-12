import { Agents } from './Agents';
import { Direction } from './Direction';
import React, { useEffect, useState, useRef } from 'react';
import { rpc, type Profile } from '../supabase';
import { useNav } from '../nav';
import { Board } from './Board';
import type { Lot, Review } from './model';
export function Pilot({ profile }: { profile: Profile }) {
  const { openOp } = useNav();
  const [lots, show] = useState<Lot[] | null>(null),
    [error, fail] = useState(false);
  const request = useRef(0);
  async function reload() {
    const id = ++request.current;
    fail(false);
    try {
      const data = await rpc<Lot[]>('pilot_snapshot', {});
      if (data.some((l) => !l.productId))
        throw new Error('Migration 20 requise');
      if (request.current === id) show(data);
    } catch {
      if (request.current === id) fail(true);
    }
  }
  useEffect(() => {
    show(null);
    reload();
    return () => {
      request.current++;
    };
  }, [profile.id]);
  async function save(l: Lot, r: Review) {
    await rpc('review_lot', {
      p_id: l.id,
      p_revision: l.reviews[0]?.revision ?? 0,
      p_owner: r.owner,
      p_payer: r.payer,
      p_expected: r.expected,
      p_fees: r.fees,
      p_evidence: r.evidence,
    });
    await reload();
  }
  if (error)
    return (
      <p role="alert">
        Pilotage indisponible. Vérifiez la connexion, les droits et les
        migrations 19 et 20. <button onClick={reload}>Réessayer</button>
      </p>
    );
  if (!lots) return <p>Rapprochement en cours…</p>;
  return (
    <>
      {profile.direction && (
        <Direction key={profile.id} role={profile.direction} />
      )}
      {profile.direction && <Agents key={profile.id} />}
      <Board
        lots={lots}
        reload={reload}
        save={['admin', 'cfo'].includes(profile.role) ? save : undefined}
        collect={(client) => openOp('encaissement', { client })}
      />
    </>
  );
}
