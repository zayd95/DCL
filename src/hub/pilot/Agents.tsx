import React, { useState } from 'react';
import { rpc } from '../supabase';
import type { Receipt } from './control';
import type { Snapshot } from '../screens/repLedger';
import { checkBooks } from './agents';
import { fmt } from './decisions';

export function Agents() {
  const [report, set] = useState<ReturnType<typeof checkBooks> | null>(null);
  const [busy, wait] = useState(false),
    [error, fail] = useState(false);
  async function run() {
    wait(true);
    fail(false);
    set(null);
    const end = new Date(),
      start = new Date(end.getTime() - 29 * 86400000);
    try {
      const [rows, book] = await Promise.all([
        rpc<Receipt[]>('direction_receipts', {
          p_start: start.toISOString().slice(0, 10),
          p_end: end.toISOString().slice(0, 10),
        }),
        rpc<Snapshot>('rep_snapshot', {}),
      ]);
      set(checkBooks(rows, book, end.toISOString().slice(0, 10)));
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="dp mb-3">
      <div className="pcard">
        <button onClick={run} disabled={busy}>
          {busy
            ? 'Contrôle en cours…'
            : report
              ? 'Relancer les contrôles'
              : 'Lancer les contrôles de direction'}
        </button>
        {error && (
          <p role="alert">
            Contrôle incomplet. Vérifier les droits et la connexion.
          </p>
        )}
        {report && (
          <>
            <p className="note">
              Comptes commerciaux à ce jour · {fmt(report.due)} dus ·{' '}
              {fmt(report.advance)} d’avances
            </p>
            <p className="note">
              Journal sur 30 jours · {fmt(report.cheques)} en chèques
              enregistrés. Compensation à vérifier sur relevé.
            </p>
            {(
              [
                ['Trésorerie', report.finance],
                ['Audit', report.audit],
                ['Suivi commercial', report.sales],
              ] as const
            ).map(([name, items]) => (
              <details key={name}>
                <summary>
                  {name} · {items.length}
                </summary>
                {items.length ? (
                  items.map((x, i) => (
                    <p className="note py-2" key={i}>
                      {x}
                    </p>
                  ))
                ) : (
                  <p className="note">
                    Aucun signal sur les données examinées.
                  </p>
                )}
              </details>
            ))}
          </>
        )}
      </div>
    </section>
  );
}
