import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { rpc } from '../supabase';
import { Button, ErrorNote, Field, Input, fcfa } from '../ui';
import { cx } from '../cx';
import { dakarDay, METHODS } from '../office/cash';
import { FiltreCaisse, useSocietes } from '../facture/societes';

interface CashDay {
  day: string; opening: number; previous_day: string | null; cash_in: number; by_method: Record<string, number>;
  receipts: number; demo_receipts: number;
  closing: { counted_xof: number; cash_out_xof: number; out_note: string | null; difference_xof: number; note: string | null; closed_at: string; by: string | null } | null;
}
const digits = (s: string) => s.replace(/\D/g, '').slice(0, 12);
const n = (s: string) => Number(s || 0);
const shift = (day: string, by: number) => new Date(Date.parse(day + 'T00:00:00Z') + by * 864e5).toISOString().slice(0, 10);
const label = (day: string) => day === dakarDay() ? 'Aujourd’hui' : day === shift(dakarDay(), -1) ? 'Hier'
  : new Date(day + 'T00:00:00Z').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
export const gapText = (d: number) => d === 0 ? 'La caisse est juste.' : d > 0 ? `${fcfa(d)} de trop` : `Il manque ${fcfa(-d)}`;

/** Clôture du soir : ce qui devait être en caisse, ce qui y est, l'écart. Enregistrée et corrigeable. */
export function CashClose({ initialDay, onDone }: { initialDay?: string; onDone: (msg: string) => void }) {
  const [day, setDay] = useState(/^\d{4}-\d{2}-\d{2}$/.test(initialDay ?? '') ? initialDay! : dakarDay());
  const [data, setData] = useState<CashDay | null>(null);
  const [v, setV] = useState({ opening: '', out: '', outNote: '', counted: '', note: '' });
  const societes = useSocietes(), [soc, setSoc] = useState('');
  const caisse = soc || (societes.length > 1 ? societes[0].code : '');
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setData(null); setError(null); setEdit(false);
    rpc<CashDay>('cash_day', { p_day: day, ...(caisse ? { p_company: caisse } : {}) }).then((d) => {
      if (!live) return;
      if ((d as { companies?: unknown }).companies) return; // plusieurs caisses : la liste des sociétés arrive
      const c = d.closing;
      setData(d);
      setV({ opening: String(d.opening || ''), out: c?.cash_out_xof ? String(c.cash_out_xof) : '', outNote: c?.out_note ?? '', counted: c ? String(c.counted_xof) : '', note: c?.note ?? '' });
    }, (e) => live && setError((e as Error).message));
    return () => { live = false; };
  }, [day, caisse]);

  const expected = data ? n(v.opening) + Number(data.cash_in) - n(v.out) : 0;
  const gap = v.counted === '' ? null : n(v.counted) - expected;
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const r = await rpc<{ difference_xof: number }>('close_cash', {
        p_day: day, p_counted_xof: n(v.counted), p_opening_xof: n(v.opening), p_cash_out_xof: n(v.out), p_out_note: v.outNote, p_note: v.note, ...(caisse ? { p_company: caisse } : {}),
      });
      onDone(`Caisse ${caisse ? `${caisse} ` : ''}${day === dakarDay() ? 'du jour' : 'du ' + day.slice(8) + '/' + day.slice(5, 7)} clôturée. ${gapText(Number(r.difference_xof))}`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const field = (k: keyof typeof v, money = true) => ({ value: v[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: money ? digits(e.target.value) : e.target.value }), ...(money ? { inputMode: 'numeric' as const, placeholder: '0' } : {}) });
  const line = (k: string, amount: string, strong = false) => <div className={cx('flex justify-between gap-3 py-2 text-body', strong && 'font-bold border-t border-border-default')}><span className={strong ? '' : 'text-text-secondary'}>{k}</span><span className="tabular-nums">{amount}</span></div>;
  const other = Object.entries(data?.by_method ?? {}).filter(([m, a]) => m !== 'especes' && Number(a) > 0);
  const done = data?.closing && !edit;

  return (
    <div className="space-y-4">
      <FiltreCaisse value={caisse} onChange={setSoc} />
      <div className="flex items-center justify-between">
        <button aria-label="Jour précédent" onClick={() => setDay(shift(day, -1))} className="w-11 h-11 flex items-center justify-center text-brand"><ChevronLeft size={22} /></button>
        <p className="text-body font-semibold text-text-primary">{label(day)}</p>
        <button aria-label="Jour suivant" disabled={day >= dakarDay()} onClick={() => setDay(shift(day, 1))} className="w-11 h-11 flex items-center justify-center text-brand disabled:opacity-25"><ChevronRight size={22} /></button>
      </div>
      {!data && !error && <p className="text-body text-text-secondary" role="status">Chargement…</p>}
      {data && done && <>
        <div className={cx('rounded-2xl p-5 text-center', Number(data.closing!.difference_xof) === 0 ? 'bg-status-success-bg text-status-success' : 'bg-status-warning-bg text-status-warning')}>
          <p className="text-title font-bold">{gapText(Number(data.closing!.difference_xof))}</p>
          <p className="text-caption mt-1">Compté {fcfa(data.closing!.counted_xof)}{data.closing!.by ? ` · ${data.closing!.by}` : ''}</p>
        </div>
        <div className="rounded-2xl bg-surface-subtle px-4 py-2">
          {line('En caisse au départ', fcfa(data.opening))}{line('Espèces reçues', '+ ' + fcfa(data.cash_in))}
          {data.closing!.cash_out_xof > 0 && line(`Sorties${data.closing!.out_note ? ` · ${data.closing!.out_note}` : ''}`, '− ' + fcfa(data.closing!.cash_out_xof))}
          {line('Attendu', fcfa(expected), true)}
        </div>
        {data.closing!.note && <p className="text-caption text-text-secondary">{data.closing!.note}</p>}
        <Button variant="ghost" className="w-full" onClick={() => setEdit(true)}>Corriger</Button>
      </>}
      {data && !done && <>
        <div className="rounded-2xl bg-surface-subtle px-4 py-2">
          {line('Espèces reçues', fcfa(data.cash_in))}
          {other.map(([m, a]) => <React.Fragment key={m}>{line(METHODS[m] ?? m, fcfa(a))}</React.Fragment>)}
        </div>
        {data.demo_receipts > 0 && <p className="text-caption text-text-muted">{data.demo_receipts} encaissement{data.demo_receipts > 1 ? 's' : ''} de démo non compté{data.demo_receipts > 1 ? 's' : ''}.</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="En caisse au départ"><Input {...field('opening')} /></Field>
          <Field label="Argent sorti"><Input {...field('out')} /></Field>
        </div>
        {n(v.out) > 0 && <Field label="Sorti pour quoi ?"><Input {...field('outNote', false)} placeholder="Carburant, manutention…" /></Field>}
        <Field label="Espèces comptées ce soir (FCFA)"><Input {...field('counted')} className="text-title font-bold" /></Field>
        <div aria-live="polite" className={cx('rounded-2xl p-4 flex justify-between gap-3 text-body font-semibold', gap === null ? 'bg-surface-subtle text-text-secondary' : gap === 0 ? 'bg-status-success-bg text-status-success' : 'bg-status-warning-bg text-status-warning')}>
          <span>{gap === null ? 'Attendu en caisse' : gapText(gap)}</span><span className="tabular-nums">{gap === null ? fcfa(expected) : gap !== 0 ? `Attendu ${fcfa(expected)}` : ''}</span>
        </div>
        {gap !== null && gap !== 0 && <Field label="Explication (facultatif)"><Input {...field('note', false)} placeholder="Monnaie rendue, versement oublié…" /></Field>}
      </>}
      <ErrorNote error={error} />
      {data && !done && <Button className="w-full" disabled={busy || v.counted === '' || expected < 0 || (n(v.out) > 0 && !v.outNote.trim())} onClick={save}>{busy ? 'Enregistrement…' : n(v.out) > 0 && !v.outNote.trim() ? 'Dites à quoi a servi l’argent sorti' : 'Clôturer la caisse'}</Button>}
    </div>
  );
}
