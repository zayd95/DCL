import { useEffect, useState } from 'react';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { supabase } from '../supabase';
import { useNav } from '../nav';
import { FiltreSociete, Pastille } from '../facture/societes';
import { fcfa } from '../ui';
import { cashDifference, dakarDay, dayBounds, METHODS, sumPaymentMethods, type CashPayment } from './cash';

const fields = 'id,amount_xof,method,paid_at,reference,invoices!inner(number,status,company,clients!inner(name,demo))';
const directionTime = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Dakar', hour: '2-digit', minute: '2-digit' });

async function dayPayments(day: string, signal: AbortSignal) {
  const [start, end] = dayBounds(day);
  const rows: CashPayment[] = [];
  let last = '';
  const page = 200;
  for (;;) {
    let q = supabase.from('payments').select(fields)
      .gte('paid_at', start).lt('paid_at', end)
      .eq('invoices.clients.demo', false).neq('invoices.status', 'annulee')
      .order('id').limit(page).abortSignal(signal);
    if (last) q = q.gt('id', last);
    const { data, error } = await q;
    if (error || !data) throw new Error('Impossible de lire les encaissements.');
    const chunk = data as unknown as CashPayment[];
    rows.push(...chunk);
    if (chunk.length < page) break;
    last = chunk[chunk.length - 1].id;
    if (rows.length >= 10000) throw new Error('Volume trop important pour afficher un total fiable.');
  }
  return { rows: rows.sort((a, b) => Date.parse(b.paid_at) - Date.parse(a.paid_at)), totals: sumPaymentMethods(rows) };
}

export function CashDesk() {
  const { openOp } = useNav();
  const [day, setDay] = useState(dakarDay);
  const [refresh, setRefresh] = useState(0);
  const [counted, setCounted] = useState('');
  const [method, setMethod] = useState('');
  const [soc, setSoc] = useState('');
  const [visible, setVisible] = useState(25);
  const [result, setResult] = useState<{ key: string; data?: Awaited<ReturnType<typeof dayPayments>>; error?: string } | null>(null);
  const key = day + '/' + refresh;
  useEffect(() => {
    const controller = new AbortController();
    void dayPayments(day, controller.signal).then(
      data => { if (!controller.signal.aborted) setResult({ key, data }); },
      error => { if (!controller.signal.aborted) setResult({ key, error: (error as Error).message }); },
    );
    return () => controller.abort();
  }, [day, key]);

  const current = result?.key === key ? result : null;
  const data = current?.data;
  const de = (p: CashPayment) => !soc || (p.invoices as { company?: string }).company === soc;
  const totals = data ? sumPaymentMethods(data.rows.filter(de)) : new Map<string, number>();
  const cash = totals.get('especes') ?? 0;
  const difference = data ? cashDifference(counted, cash) : null;
  const rows = data?.rows.filter(p => de(p) && (!method || p.method === method)) ?? [];
  return <div className="office-cash">
    <header className="office-cash-head">
      <div><span className="office-eyebrow">FINANCE</span><h1>Contrôle de caisse</h1><p>Rapproche les encaissements saisis avant la clôture.</p></div>
      <button className="office-primary" onClick={() => openOp('encaissement')}>Saisir un versement <ArrowUpRight size={16} /></button>
    </header>
    <div className="office-toolbar">
      <label>Journée <input type="date" required value={day} max={dakarDay()} onChange={e => {
        if (e.target.value && e.target.validity.valid) { setDay(e.target.value); setVisible(25); setCounted(''); }
      }} /></label>
      <span className="office-scope">Tous dépôts · heure de Dakar</span>
      <button className="office-icon" title="Actualiser" aria-label="Actualiser les encaissements" onClick={() => setRefresh(i => i + 1)}><RefreshCw size={17} /></button>
    </div>
    <FiltreSociete value={soc} onChange={c => { setSoc(c); setCounted(''); }} />
    {!current ? <p role="status" className="office-state">Chargement des encaissements…</p>
      : current.error ? <p role="alert" className="office-state">{current.error} Utilise « Actualiser » pour réessayer.</p>
      : data && <>
        <div className="office-cash-grid">
          <section className="office-panel"><h2>Versements par mode</h2>
            <dl>{[...new Set([...Object.keys(METHODS), ...totals.keys()])].map(m => <div key={m}><dt>{METHODS[m] ?? m}</dt><dd>{fcfa(totals.get(m) ?? 0)}</dd></div>)}</dl>
            <p>Chèques et virements saisis, sans confirmation bancaire.</p>
          </section>
          <section className="office-panel"><h2>Rapprocher les espèces</h2>
            <dl><div><dt>Espèces saisies</dt><dd>{fcfa(cash)}</dd></div></dl>
            <label className="office-count">Recettes espèces vérifiées (FCFA)
              <input type="text" pattern="[0-9]*" inputMode="numeric" value={counted} onChange={e => {
                if (/^\d{0,15}$/.test(e.target.value)) setCounted(e.target.value);
              }} />
            </label>
            <output aria-live="polite">{difference === null ? 'Écart non calculé' : difference === 0 ? 'Aucun écart' : `Écart : ${difference > 0 ? '+' : '−'}${fcfa(Math.abs(difference))}`}</output>
            <button className="office-primary" onClick={() => openOp('caisse', { day })}>Clôturer cette journée <ArrowUpRight size={16} /></button>
            <p>Saisis les recettes de la journée, hors fonds de caisse. Les versements ne sont pas rattachés à une caisse par dépôt.</p>
          </section>
        </div>
        <section className="office-panel office-ledger">
          <div className="office-ledger-head"><h2>Journal des versements <small>{rows.length}</small></h2>
            <label>Mode <select aria-label="Mode de paiement" value={method} onChange={e => { setMethod(e.target.value); setVisible(25); }}>
              <option value="">Tous</option>{Object.entries(METHODS).map(([m, label]) => <option key={m} value={m}>{label}</option>)}
            </select></label>
          </div>
          {!rows.length ? <p>Aucun versement enregistré pour cette sélection.</p> : <div className="office-table-scroll"><table>
            <thead><tr><th>Heure</th><th>Client</th><th>Facture</th><th>Mode</th><th>Référence</th><th>Montant</th></tr></thead>
            <tbody>{rows.slice(0, visible).map(p => <tr key={p.id}>
              <td>{directionTime.format(new Date(p.paid_at))}</td><td>{p.invoices.clients.name}</td><td>{p.invoices.number} <Pastille code={(p.invoices as { company?: string }).company} /></td>
              <td>{METHODS[p.method] ?? p.method}</td><td>{p.reference || '—'}</td><td>{fcfa(p.amount_xof)}</td>
            </tr>)}</tbody>
          </table></div>}
          {rows.length > visible && <button className="office-more" onClick={() => setVisible(n => n + 25)}>Voir les versements suivants</button>}
        </section>
      </>}
  </div>;
}
