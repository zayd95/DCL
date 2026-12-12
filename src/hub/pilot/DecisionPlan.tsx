import React, { useState } from 'react';
import type { Result } from './model';
import { decide, fmt } from './decisions';

export function DecisionPlan({
  rows,
  history,
  today,
  open,
}: {
  rows: Result[];
  history: Result[];
  today: string;
  open: (id: string) => void;
}) {
  const [expanded, toggle] = useState(false);
  const { items, partial, due7 } = decide(rows, today, history);
  if (!rows.length) return null;
  return (
    <section className="plan">
      <div className="line">
        <h3>Plan du jour</h3>
        {items.length > 1 && (
          <button aria-expanded={expanded} onClick={() => toggle(!expanded)}>
            {expanded ? 'Réduire' : 'Voir les ' + items.length}
          </button>
        )}
      </div>
      <p className="note">
        Échéances de ce jour à J+7 · {fmt(due7)}
        {partial ? ' (partiel)' : ''}
      </p>
      {!items.length && <p>Aucune priorité détectée dans cette sélection.</p>}
      {items.slice(0, expanded ? undefined : 1).map((d) => (
        <article key={JSON.stringify([d.kind, d.id, d.why])}>
          <strong>{d.title}</strong>
          {d.amount !== null && (
            <div className="figure">
              {fmt(d.amount)}{' '}
              <small>
                {d.kind === 'late'
                  ? 'à recevoir'
                  : d.kind === 'loss'
                    ? 'sous le coût'
                    : d.kind === 'payer'
                      ? 'de coût estimé'
                      : 'en stock au coût'}
              </small>
            </div>
          )}
          <p>{d.action}</p>
          <div className="line">
            <details>
              <summary>Pourquoi ?</summary>
              <p className="note">{d.why}</p>
            </details>
            <button onClick={() => open(d.id)}>
              {d.kind === 'late' ? 'Lot le plus ancien' : 'Voir le lot'}
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
