import React, { useState } from 'react';
import { rpc } from '../supabase';
import { Input, Field, Button, ErrorNote, fcfa } from '../ui';
import {
  channels,
  parseRows,
  reconcile,
  type Receipt,
  type Channel,
} from './control';
export function Direction({ role }: { role: string }) {
  const today = new Date().toISOString().slice(0, 10);
  const [result, show] = useState<ReturnType<typeof reconcile> | null>(null);
  const [error, fail] = useState(''),
    [busy, wait] = useState(false);
  async function check(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    wait(true);
    fail('');
    show(null);
    try {
      const f = new FormData(event.currentTarget);
      const read = (k: string) => String(f.get(k) ?? '').trim();
      const start = read('start'),
        end = read('end'),
        method = read('method');
      const proof = parseRows(read('proof'), start, end, 'Justificatif');
      const office = read('office')
        ? parseRows(read('office'), start, end, 'Bureau')
        : undefined;
      const rows = await rpc<Receipt[]>('direction_receipts', {
        p_start: start,
        p_end: end,
      });
      show(
        reconcile(
          rows.filter((x) => x.method === method),
          proof,
          office,
        ),
      );
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <details
      className="dp rounded-2xl bg-surface-card p-4 mb-3"
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          show(null);
          fail('');
          e.currentTarget.querySelector('form')?.reset();
        }
      }}
    >
      <summary className="px-4">{role} · Contrôle des encaissements</summary>
      <form
        className="space-y-3 px-4"
        onSubmit={check}
        onChange={() => {
          show(null);
          fail('');
        }}
      >
        <fieldset disabled={busy} className="space-y-3 min-w-0">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Du">
              <Input
                type="date"
                required
                name="start"
                defaultValue={today.slice(0, 8) + '01'}
              />
            </Field>
            <Field label="Au">
              <Input type="date" required name="end" defaultValue={today} />
            </Field>
          </div>
          <Field label="Mode de règlement">
            <select name="method" className="w-full p-2 border rounded-xl">
              {Object.keys(channels).map((k) => (
                <option key={k} value={k}>
                  {channels[k as Channel]}
                </option>
              ))}
            </select>
          </Field>
          <p className="note">
            Collez trois colonnes Excel sans en-tête. Date AAAA-MM-JJ,
            référence, montant en FCFA. Un seul mode et la même période pour
            tous les comptes du hub. Crédits uniquement.
          </p>
          <Field label="Relevé bancaire ou journal de caisse indépendant">
            <textarea
              name="proof"
              required
              spellCheck={false}
              autoComplete="off"
              rows={3}
              className="w-full border rounded-xl p-2"
              placeholder={today + ';VIR-001;250000'}
            />
          </Field>
          <Field label="Relevé du bureau · facultatif">
            <textarea
              name="office"
              spellCheck={false}
              autoComplete="off"
              className="w-full border rounded-xl p-2"
            />
          </Field>
          <p className="note">
            Comparaison locale sans modifier les comptes. Une concordance ne
            valide ni l’origine du fichier ni la compensation d’un chèque.
          </p>
          <Button className="primary w-full" type="submit">
            {busy ? 'Vérification…' : 'Comparer'}
          </Button>
        </fieldset>
        <ErrorNote error={error} />
        {result && (
          <div aria-live="polite">
            <b>
              {result.filter((x) => !x.match).length} à vérifier ·{' '}
              {result.filter((x) => x.match).length} concordances
            </b>
            {result.map(({ rows, status }, i) => (
              <details key={i}>
                <summary>
                  {rows[0].ref || 'Sans référence'} · {status}
                </summary>
                {rows.map((r, j) => (
                  <p className="note" key={j}>
                    {r.source} · {r.document} · {r.day} · {fcfa(r.amount)}
                  </p>
                ))}
              </details>
            ))}
          </div>
        )}
      </form>
    </details>
  );
}
