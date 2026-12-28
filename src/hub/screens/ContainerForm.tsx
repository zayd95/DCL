import React, { useCallback, useEffect, useState } from 'react';
import { ChevronRight, MessageCircle, Plus, Trash2 } from 'lucide-react';
import { supabase, rpc, type Profile, canManage, canSeeFinance } from '../supabase';
import { Button, ErrorNote, Field, Input, Select, fcfa, qty } from '../ui';
import { Parcel } from '../icons';
import { cx } from '../cx';
import { useRooms } from './Rooms';
import { ChoixSociete, Pastille, useSocietes } from '../facture/societes';
import { claim, gaps, num, validContainer, type ContainerRow } from '../brain/container';

type Product = { sku: string; name: string; category: string; unit_type: string; unit_weight_kg: number | null };
type Plan = { sku: string; expected: string; cost: string };
type Count = { received: string; damaged: string; lot: string; expiry: string; room: string; room2: string; qty2: string };
const FEES = [['fret', 'Fret'], ['douane', 'Douane'], ['transit', 'Transit et port'], ['manutention', 'Manutention'], ['autre', 'Autres']] as const;
const day = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const emptyHead = { id: '', number: '', supplier: '', invoice_ref: '', currency: 'USD', fx: '', eta: '', company: '' };

/** Conteneur : préparé avant l'arrivée, compté au déchargement, puis chargé de ses frais. */
export function ContainerForm({ profile, initial, onDone }: { profile: Profile; initial?: string; onDone: (msg: string) => void }) {
  const [view, setView] = useState<'list' | 'plan' | 'count' | 'done'>('list');
  const [rows, setRows] = useState<ContainerRow[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [depots, setDepots] = useState<{ code: string; name: string }[]>([]);
  const { rooms } = useRooms();
  const plusieurs = useSocietes().length > 1;
  const [current, setCurrent] = useState<ContainerRow | null>(null);
  const [head, setHead] = useState(emptyHead);
  const [plan, setPlan] = useState<Plan[]>([]);
  const [counts, setCounts] = useState<Count[]>([]);
  const [depot, setDepot] = useState('');
  const [fees, setFees] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const manage = canManage(profile.role) || canSeeFinance(profile.role);
  const finance = canSeeFinance(profile.role);
  const unload = profile.role !== 'cfo';

  const [costs, setCosts] = useState<Record<string, number>>({}); // prix de revient d'un carton, frais compris, par lot
  useEffect(() => {
    if (view !== 'done' || !finance || !current?.received_at) return;
    supabase.from('v_stock_lots').select('lot_number,cost_unit_xof').in('lot_number', current.lines.map((l) => l.lot).filter(Boolean))
      .then(({ data }) => setCosts(Object.fromEntries((data ?? []).filter((x) => x.cost_unit_xof).map((x) => [x.lot_number, Number(x.cost_unit_xof)]))));
  }, [view, finance, current]);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('v_containers').select('*').neq('status', 'annule').order('created_at', { ascending: false }).limit(40);
    if (e) { setError(/containers/.test(e.message) ? 'La base doit être mise à jour avant d’utiliser les conteneurs.' : e.message); setRows([]); return []; }
    setRows(data as ContainerRow[]);
    return data as ContainerRow[];
  }, []);
  useEffect(() => {
    load();
    supabase.from('products').select('sku,name,category,unit_type,unit_weight_kg').eq('active', true).order('name').then(({ data }) => setProducts((data ?? []) as Product[]));
    supabase.from('depots').select('code,name').eq('active', true).order('code').then(({ data }) => { setDepots(data ?? []); if (data?.length === 1) setDepot(data[0].code); });
  }, [load]);

  const act = async (f: () => Promise<void>) => { setBusy(true); setError(null); try { await f(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  const go = (v: typeof view) => { setError(null); setView(v); };
  const edit = (c?: ContainerRow) => {
    setHead(c ? { id: c.id, number: c.number, supplier: c.supplier ?? '', invoice_ref: c.invoice_ref, currency: c.currency, fx: c.fx_rate_to_xof ? String(c.fx_rate_to_xof) : '', eta: c.eta ?? '', company: c.company ?? '' } : emptyHead);
    setPlan(c ? c.lines.map((l) => ({ sku: l.sku, expected: String(l.expected), cost: l.cost_unit == null ? '' : String(l.cost_unit) })) : [{ sku: '', expected: '', cost: '' }]);
    go('plan');
  };
  const open = (c: ContainerRow) => {
    setCurrent(c); setFees(c.fees ?? {});
    if (c.status === 'recu') return go('done');
    if (!unload) return edit(c);
    let saved: Count[] | null = null;
    try { saved = JSON.parse(localStorage.getItem('depotek.container.' + c.id) || 'null'); } catch { /* reprise facultative */ }
    setCounts(saved?.length === c.lines.length ? saved : c.lines.map((l) => ({ received: '', damaged: '', lot: l.lot ?? '', expiry: l.expiry ?? '', room: '', room2: '', qty2: '' })));
    go('count');
  };
  // Ouvert depuis une alerte : directement sur le bon conteneur
  useEffect(() => {
    const c = initial && !current ? rows?.find((r) => r.id === initial) : undefined;
    if (c) open(c);
  }, [rows, initial]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = (i: number, v: Partial<Count>) => setCounts((cur) => {
    const next = cur.map((x, j) => (j === i ? { ...x, ...v } : x));
    try { localStorage.setItem('depotek.container.' + current!.id, JSON.stringify(next)); } catch { /* reprise facultative */ }
    return next;
  });

  const save = () => act(async () => {
    await rpc('save_container', { p: { ...head, fx: head.currency === 'USD' ? num(head.fx) || '' : '', lines: plan.map((l) => ({ sku: l.sku, expected: num(l.expected), cost_unit: l.cost ? num(l.cost) : '' })) } });
    await load(); go('list'); onDone(`Conteneur ${head.number.toUpperCase()} prêt.`);
  });

  const mine = rooms.filter((r) => r.depot_code === depot);
  // Mêmes règles que la base : catégorie acceptée, chambre non louée. Rien n'échoue après le comptage.
  const accepts = (sku: string) => { const cat = products.find((p) => p.sku === sku)?.category; return mine.filter((r) => r.status !== 'louee' && (!r.categories?.length || !cat || r.categories.includes(cat))); };
  const good = (c: Count) => num(c.received) - num(c.damaged);
  const weight = (sku: string) => products.find((p) => p.sku === sku)?.unit_weight_kg ?? 0;
  const incoming = (code: string) => (current?.lines ?? []).reduce((s, l, i) => {
    const c = counts[i]; if (!c) return s;
    const second = c.room2 ? num(c.qty2) : 0;
    return s + ((c.room === code ? good(c) - second : 0) + (c.room2 === code ? second : 0)) * weight(l.sku) / 1000;
  }, 0);
  const overfull = mine.filter((r) => r.capacity_tonnes && incoming(r.room_code) > 0 && Number(r.used_tonnes ?? 0) + incoming(r.room_code) > Number(r.capacity_tonnes));
  const ready = !!depot && counts.every((c) => c.received !== '' && good(c) >= 0 && (good(c) === 0 || (c.room && (!c.room2 || (num(c.qty2) > 0 && num(c.qty2) < good(c))))));

  const receive = () => act(async () => {
    const c = current!;
    await rpc('receive_container', { p_id: c.id, p_depot: depot, p_lines: c.lines.map((l, i) => {
      const x = counts[i], second = x.room2 ? num(x.qty2) : 0;
      return { sku: l.sku, received: num(x.received), damaged: num(x.damaged), lot: x.lot, expiry: x.expiry,
        rooms: good(x) > 0 ? [{ room: x.room, qty: good(x) - second }, ...(second ? [{ room: x.room2, qty: second }] : [])] : [] };
    }) });
    try { localStorage.removeItem('depotek.container.' + c.id); } catch { /* sans effet */ }
    const fresh = (await load()).find((r) => r.id === c.id);
    if (fresh) setCurrent(fresh);
    go('done'); onDone(`Conteneur ${c.number} reçu et rangé.`);
  });
  const saveFees = () => act(async () => {
    await rpc('set_container_fees', { p_id: current!.id, p_fees: Object.fromEntries(Object.entries(fees).filter(([, v]) => num(v) > 0).map(([k, v]) => [k, String(Math.round(num(v)))])) });
    const fresh = (await load()).find((r) => r.id === current!.id);
    if (fresh) setCurrent(fresh);
    onDone('Frais répartis : les prix de revient sont à jour.');
  });

  const back = <button onClick={() => go('list')} className="min-h-11 text-body font-semibold text-brand">‹ Conteneurs</button>;
  const productName = (sku: string) => products.find((p) => p.sku === sku)?.name ?? sku;

  if (view === 'plan') {
    const complete = head.number && (!plusieurs || head.company) && plan.every((l) => l.sku && num(l.expected) > 0) && (head.currency !== 'USD' || num(head.fx) > 0);
    return (
      <div className="space-y-4">
        {back}
        <ChoixSociete titre="Ce conteneur est à quelle société ?" value={head.company} onChange={(company) => setHead({ ...head, company })} profile={profile} disabled={busy} />
        <Field label="N° du conteneur"><Input value={head.number} autoCapitalize="characters" placeholder="MSCU 1234567" onChange={(e) => setHead({ ...head, number: e.target.value })} /></Field>
        {head.number.replace(/\W/g, '').length >= 11 && !validContainer(head.number) && <p className="text-caption text-status-danger">Ce numéro semble contenir une faute. Vérifiez-le sur le connaissement.</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fournisseur"><Input value={head.supplier} onChange={(e) => setHead({ ...head, supplier: e.target.value })} /></Field>
          <Field label="N° de facture"><Input value={head.invoice_ref} onChange={(e) => setHead({ ...head, invoice_ref: e.target.value })} /></Field>
        </div>
        <Field label="Arrivée prévue"><Input type="date" value={head.eta} onChange={(e) => setHead({ ...head, eta: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Devise d’achat"><Select options={[{ value: 'USD', label: 'USD' }, { value: 'EUR', label: 'EUR' }, { value: 'XOF', label: 'FCFA' }]} value={head.currency} onChange={(e) => setHead({ ...head, currency: e.target.value || 'USD' })} /></Field>
          {head.currency === 'USD' && <Field label="1 USD en FCFA"><Input inputMode="decimal" value={head.fx} onChange={(e) => setHead({ ...head, fx: e.target.value })} /></Field>}
        </div>
        {plan.map((l, i) => (
          <div key={i} className="space-y-2 rounded-2xl bg-surface-subtle p-3">
            <div className="flex items-end gap-2">
              <div className="flex-1 min-w-0"><Field label={`Produit ${i + 1}`}><Select options={products.map((p) => ({ value: p.sku, label: p.name }))} value={l.sku} onChange={(e) => setPlan(plan.map((x, j) => (j === i ? { ...x, sku: e.target.value } : x)))} /></Field></div>
              {plan.length > 1 && <button aria-label="Retirer" onClick={() => setPlan(plan.filter((_, j) => j !== i))} className="w-11 h-11 flex items-center justify-center text-status-danger"><Trash2 size={18} /></button>}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Quantité facturée"><Input inputMode="numeric" value={l.expected} onChange={(e) => setPlan(plan.map((x, j) => (j === i ? { ...x, expected: e.target.value } : x)))} /></Field>
              <Field label={`Prix unitaire (${head.currency === 'XOF' ? 'FCFA' : head.currency})`}><Input inputMode="decimal" value={l.cost} onChange={(e) => setPlan(plan.map((x, j) => (j === i ? { ...x, cost: e.target.value } : x)))} /></Field>
            </div>
          </div>
        ))}
        <button onClick={() => setPlan([...plan, { sku: '', expected: '', cost: '' }])} className="min-h-11 flex items-center gap-2 text-body font-semibold text-brand"><Plus size={18} /> Ajouter un produit</button>
        <ErrorNote error={error} />
        <Button className="w-full" disabled={busy || !complete} onClick={save}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
      </div>
    );
  }

  if (view === 'count' && current) return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">{back}{manage && <button onClick={() => edit(current)} className="min-h-11 text-body font-semibold text-brand">Modifier la fiche</button>}</div>
      <p className="text-body font-semibold text-text-primary">{current.number}{current.supplier ? ` · ${current.supplier}` : ''} <Pastille code={current.company} /></p>
      {depots.length > 1 && <Field label="Dépôt"><Select options={depots.map((d) => ({ value: d.code, label: d.name }))} value={depot} onChange={(e) => { setDepot(e.target.value); setCounts(counts.map((c) => ({ ...c, room: '', room2: '', qty2: '' }))); }} /></Field>}
      {current.lines.map((l, i) => {
        const c = counts[i]; if (!c) return null;
        const diff = c.received === '' ? 0 : num(c.received) - l.expected;
        const fits = accepts(l.sku);
        const opts = fits.map((r) => ({ value: r.room_code, label: `${r.room_name}${r.capacity_tonnes ? ` · ${qty(Math.max(0, Number(r.capacity_tonnes) - Number(r.used_tonnes ?? 0)))} t libres` : ''}` }));
        return (
          <div key={i} className="space-y-3 rounded-2xl bg-surface-subtle p-4">
            <div className="flex items-center gap-3">
              <span className="w-11 h-11 rounded-xl bg-brand-tint text-brand flex items-center justify-center"><Parcel size={21} /></span>
              <span className="flex-1"><span className="block text-body font-semibold text-text-primary">{l.product}</span>
                <span className={cx('text-caption', diff < 0 ? 'text-status-danger font-semibold' : 'text-text-secondary')}>{qty(l.expected)} attendus{diff < 0 ? ` · ${qty(-diff)} manquants` : diff > 0 ? ` · ${qty(diff)} en plus` : ''}</span></span>
              {c.received === '' && <button onClick={() => count(i, { received: String(l.expected) })} className="min-h-11 rounded-full bg-surface-card px-4 text-body font-semibold text-brand">Tout y est</button>}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Cartons comptés"><Input inputMode="numeric" value={c.received} onChange={(e) => count(i, { received: e.target.value })} /></Field>
              <Field label="Dont abîmés"><Input inputMode="numeric" value={c.damaged} placeholder="0" onChange={(e) => count(i, { damaged: e.target.value })} /></Field>
              <Field label="N° de lot"><Input value={c.lot} placeholder="Automatique" onChange={(e) => count(i, { lot: e.target.value })} /></Field>
              <Field label="Expire le"><Input type="date" value={c.expiry} onChange={(e) => count(i, { expiry: e.target.value })} /></Field>
            </div>
            <Field label="Chambre froide"><Select options={opts} value={c.room} onChange={(e) => count(i, { room: e.target.value })} /></Field>
            {depot && products.length > 0 && fits.length === 0 && <p className="text-caption text-status-danger">Aucune chambre n’accepte ce produit. Ajoutez sa catégorie à une chambre dans Réglages › Chambres froides.</p>}
            {c.room && <div className="grid grid-cols-2 gap-2">
              <Field label="2e chambre (facultatif)"><Select options={opts.filter((o) => o.value !== c.room)} value={c.room2} onChange={(e) => count(i, { room2: e.target.value, qty2: e.target.value ? c.qty2 : '' })} /></Field>
              {c.room2 && <Field label="Cartons dans la 2e"><Input inputMode="numeric" value={c.qty2} onChange={(e) => count(i, { qty2: e.target.value })} /></Field>}
            </div>}
          </div>
        );
      })}
      {overfull.map((r) => <p key={r.room_id} className="rounded-2xl bg-status-danger-bg p-4 text-body text-status-danger"><b>{r.room_name} trop pleine.</b> {qty(Number(r.used_tonnes ?? 0) + incoming(r.room_code))} t pour {qty(r.capacity_tonnes)} t.</p>)}
      <ErrorNote error={error} />
      <Button className="w-full" disabled={busy || !ready} onClick={receive}>{busy ? 'Rangement…' : 'Valider l’arrivée'}</Button>
    </div>
  );

  if (view === 'done' && current) {
    const letter = claim(current);
    const stocked = current.lines.reduce((s, l) => s + (l.received ?? 0) - (l.damaged ?? 0), 0);
    const changed = FEES.some(([k]) => num(fees[k]) !== num(current.fees?.[k]));
    const total = FEES.reduce((s, [k]) => s + num(fees[k]), 0);
    return (
      <div className="space-y-4">
        {back}
        <p className="text-body font-semibold text-text-primary">{current.number} · {qty(stocked)} cartons en stock <Pastille code={current.company} /></p>
        <div>{current.lines.map((l, i) => { const g = gaps(l); return (
          <div key={i} className={cx('flex items-center justify-between gap-3 py-3', i > 0 && 'border-t border-border-default')}>
            <span><span className="block text-body text-text-primary">{l.product}</span><span className="text-caption text-text-secondary">Lot {l.lot} · {(l.rooms ?? []).map((r) => rooms.find((x) => x.room_code === r.room && (!depot || x.depot_code === depot))?.room_name ?? r.room).join(', ')}</span>
              {l.lot && costs[l.lot] > 0 && <span className="block text-caption font-semibold text-text-primary">Revient à {fcfa(costs[l.lot])} l’unité</span>}</span>
            <span className="text-right text-caption">{qty(l.received)} / {qty(l.expected)}{(g.missing > 0 || g.damaged > 0) && <span className="block font-semibold text-status-danger">{[g.missing && `${qty(g.missing)} manquants`, g.damaged && `${qty(g.damaged)} abîmés`].filter(Boolean).join(', ')}</span>}</span>
          </div>); })}</div>
        {letter && manage && <a href={`https://wa.me/?text=${encodeURIComponent(letter)}`} target="_blank" rel="noreferrer" className="hub-button w-full flex items-center justify-center gap-2 rounded-xl bg-surface-subtle px-4 py-3 text-body font-semibold text-brand"><MessageCircle size={18} /> Réclamer au fournisseur</a>}
        {finance && <>
          <p className="hub-section-title">Frais du conteneur (FCFA)</p>
          <div className="grid grid-cols-2 gap-3">{FEES.map(([k, label]) => <React.Fragment key={k}><Field label={label}><Input inputMode="numeric" value={fees[k] ?? ''} placeholder="0" onChange={(e) => setFees({ ...fees, [k]: e.target.value })} /></Field></React.Fragment>)}</div>
          <p className="text-caption text-text-secondary">Ajoutez-les dès que vous les connaissez. Ils entrent dans le prix de revient de chaque carton.</p>
          <ErrorNote error={error} />
          <Button className="w-full flex items-center justify-between" disabled={busy || !changed} onClick={saveFees}><span>{busy ? 'Calcul…' : 'Répartir les frais'}</span><span className="tabular-nums">{fcfa(total)}</span></Button>
        </>}
      </div>
    );
  }

  const list = (s: ContainerRow['status']) => (rows ?? []).filter((r) => r.status === s);
  const card = (c: ContainerRow, i: number) => (
    <button key={c.id} onClick={() => open(c)} className={cx('w-full flex items-center gap-3 py-3 text-left', i > 0 && 'border-t border-border-default')}>
      <span className="flex-1 min-w-0"><span className="block text-body font-semibold text-text-primary">{c.number} <Pastille code={c.company} /></span>
        <span className="block text-caption text-text-secondary">{c.lines.map((l) => productName(l.sku) || l.product).join(', ')}</span></span>
      <span className="text-caption text-text-secondary">{c.status === 'recu' ? (c.fees_xof || !finance ? 'Complet' : 'Frais à saisir') : c.eta ? day(c.eta) : 'Sans date'}</span>
      <ChevronRight size={18} className="text-text-muted" />
    </button>
  );
  return (
    <div className="space-y-4">
      <ErrorNote error={error} />
      {rows === null && <p className="text-body text-text-secondary">Chargement…</p>}
      {rows?.length === 0 && !error && <p className="text-body text-text-secondary">Préparez un conteneur avant son arrivée. Le jour du déchargement, l’équipe n’aura plus qu’à compter.</p>}
      {list('en_route').length > 0 && <div><p className="hub-section-title">En route</p>{list('en_route').map(card)}</div>}
      {list('recu').length > 0 && <div><p className="hub-section-title">Reçus</p>{list('recu').map(card)}</div>}
      {manage && !error && <Button className="w-full" onClick={() => edit()}>Nouveau conteneur</Button>}
    </div>
  );
}
