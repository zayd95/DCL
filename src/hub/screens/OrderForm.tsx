import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, ChevronDown, ClipboardPaste, MessageCircle, Minus, Plus, Trash2 } from 'lucide-react';
import { Parcel } from '../icons';
import { supabase, rpc, type Profile, canManage, canSeeFinance } from '../supabase';
import { Button, ErrorNote, Field, Input, Select, fcfa, qty as fmtQty, useDocPicker } from '../ui';
import { prepareFile, type Attachment } from '../attach';
import { cx } from '../cx';
import { fromAi, readLocally, type RawOrder } from '../brain/order';
import { DeQuelleSociete, Pastille, QuiFacture } from '../facture/societes';
import '../facture/facture.css';
import { waNumber, type Quote, type Vendu } from './Billing';

interface Product { sku: string; name: string; unit_type: string; default_price_xof: number | null }
interface Client { name: string; phone: string | null }
type Line = { key: number; sku: string; text: string; qty: string; price: string; company?: string };
type Sale = Vendu;

const num = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.')) || 0;
let nextKey = 1;

/** Commande WhatsApp → facture : coller, vérifier, confirmer au client. */
export function OrderForm({ profile, initialText = '', onSaved, onClose }: { profile: Profile; initialText?: string; onSaved: (r: Sale) => void; onClose: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [products, setProducts] = useState<Product[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [depots, setDepots] = useState<{ code: string; name: string }[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState(initialText);
  const [photos, setPhotos] = useState<Attachment[]>([]);
  const [client, setClient] = useState('');
  const [signed, setSigned] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [depot, setDepot] = useState('');
  const [note, setNote] = useState('');
  const [questions, setQuestions] = useState<string[]>([]);
  const [quote, setQuote] = useState<{ key: string; data: Quote } | null>(null);
  const [force, setForce] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sale, setSale] = useState<Sale | null>(null);
  const finance = canSeeFinance(profile.role);

  useEffect(() => {
    Promise.all([
      supabase.from('products').select('sku,name,unit_type,default_price_xof').eq('active', true).order('name'),
      supabase.from('clients').select('name,phone').eq('active', true).order('name'),
      supabase.from('depots').select('code,name').eq('active', true).order('code'),
    ]).then(([p, c, d]) => {
      const failed = p.error ?? c.error ?? d.error;
      if (failed) { setError(failed.message); return; }
      setProducts((p.data ?? []) as Product[]); setClients((c.data ?? []) as Client[]); setDepots(d.data ?? []); setLoaded(true);
    });
  }, []);

  const picker = useDocPicker(async (f) => {
    try {
      const a = await prepareFile(f);
      if (a.kind !== 'image') throw new Error('Ajoutez une photo ou une capture d’écran.');
      setPhotos((cur) => [...cur, a].slice(0, 3)); setError(null);
    } catch (e) { setError((e as Error).message); }
  }, { accept: 'image/*' });

  const pasteClipboard = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) setText(t); } catch { setError('Touchez longuement la zone de texte puis « Coller ».'); }
  };

  const read = async () => {
    setBusy(true); setError(null);
    try {
      const names = clients.map((c) => c.name);
      let order = photos.length ? null : readLocally(text, products, names);
      if (!order) {
        const { data } = await supabase.auth.getSession();
        const images = photos.map((p) => p.data);
        if (images.reduce((n, d) => n + d.length, 0) > 4_000_000) throw new Error('Photos trop lourdes. Envoyez-en une à la fois.');
        const res = await fetch('/api/commande', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token ?? ''}` },
          body: JSON.stringify({ text, images, products: products.map((p) => ({ id: p.sku, name: p.name, unit: p.unit_type })) }),
        }).catch(() => null);
        if (!res?.ok) throw new Error(res?.status === 429 ? 'Trop de lectures à la suite. Attendez une minute.' : 'Lecture automatique indisponible. Réessayez ou saisissez à la main.');
        order = fromAi((await res.json()) as RawOrder, products, names);
      }
      setClient(order.client); setSigned(order.signed); setNote(order.note); setQuestions(order.questions);
      setLines(order.lines.map((l) => ({ key: nextKey++, sku: l.sku, text: l.text, qty: l.qty ? String(l.qty) : '', price: '' })));
      setOpen(null); setForce(false); setStep(2);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  // Message venu d'OURY : lu dès que le catalogue est là, une seule fois
  const started = useRef(false);
  useEffect(() => {
    if (initialText && loaded && products.length && !started.current) { started.current = true; void read(); }
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const byHand = () => { setClient(''); setSigned(''); setLines([]); setNote(''); setQuestions([]); setForce(false); setError(null); setStep(2); };

  const payload = useMemo(() => lines.filter((l) => l.sku).map((l) => ({
    product: l.sku, qty: num(l.qty), ...(num(l.price) ? { price: Math.round(num(l.price)) } : {}), ...(l.company ? { company: l.company } : {}),
  })), [lines]);
  const quoteKey = JSON.stringify([client, depot, payload]);
  useEffect(() => {
    if (step !== 2 || !payload.length) return;
    let stale = false;
    const t = window.setTimeout(async () => {
      try {
        const data = await rpc<Quote>('sale_quote', { p_client: client || null, p_lines: payload, p_depot: depot || null });
        if (!stale) { setQuote({ key: quoteKey, data }); setError(null); }
      } catch (e) { if (!stale) setError(`Contrôle du stock et du crédit impossible : ${(e as Error).message}`); }
    }, 300);
    return () => { stale = true; window.clearTimeout(t); };
  }, [quoteKey, step]); // eslint-disable-line react-hooks/exhaustive-deps

  // On ne facture que sur un contrôle correspondant exactement à ce qui est affiché
  const q = quote && payload.length ? quote.data : null;
  const fresh = !!q && quote!.key === quoteKey;
  const incomplete = lines.some((l) => !l.sku || !(num(l.qty) > 0));
  const blocked = fresh && !q!.ok;
  const attend = fresh && (q!.lines.some((l) => l.choices?.length) || !!q!.companies?.some((c) => !c.ready));
  const canForce = blocked && !attend && canManage(profile.role) && q!.lines.every((l) => l.qty > 0 && l.price != null && l.qty <= l.available);
  const total = payload.reduce((s, l) => s + Math.round(l.qty * (l.price ?? products.find((p) => p.sku === l.product)?.default_price_xof ?? 0)), 0);

  const patch = (key: number, v: Partial<Line>) => { setForce(false); setLines((cur) => cur.map((l) => (l.key === key ? { ...l, ...v } : l))); };
  const choose = (key: number, sku: string) => {
    if (sku && lines.some((l) => l.key !== key && l.sku === sku)) { setError('Ce produit est déjà dans la commande. Modifiez sa quantité.'); return; }
    setError(null); patch(key, { sku, price: '', company: undefined });
  };
  const bump = (l: Line, d: number) => { const v = num(l.qty) + d; if (v > 0) patch(l.key, { qty: String(v) }); };
  const remove = (key: number) => { setForce(false); setLines((cur) => cur.filter((l) => l.key !== key)); };

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const r = await rpc<Sale>('create_sale', { p_client: client, p_lines: payload, p_depot: depot || null, p_force: force, p_notes: note || null });
      setSale(r); setStep(3); onSaved(r);
    } catch (e) {
      const m = (e as Error).message;
      setError(/fetch|network|load failed/i.test(m)
        ? 'Connexion coupée. Avant de recommencer, vérifiez dans Créances › Factures que la facture n’existe pas déjà.'
        : m.replace(/^VENTE BLOQUÉE — /, 'Bloquée : '));
    } finally { setBusy(false); }
  };

  const phone = clients.find((c) => c.name === client)?.phone;
  const wa = (t: string) => `https://wa.me/${phone ? waNumber(phone) : ''}?text=${encodeURIComponent(t)}`;
  const waClass = 'hub-button w-full flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-body font-semibold';

  const dots = (
    <div className="flex items-center gap-1.5" role="img" aria-label={`Étape ${step} sur 3`}>
      {[1, 2, 3].map((i) => <span key={i} className={cx('h-1.5 rounded-full transition-all', i === step ? 'w-7' : 'w-1.5', i <= step ? 'bg-brand' : 'bg-border-strong')} />)}
    </div>
  );

  if (step === 1) return (
    <div className="space-y-4">
      {dots}
      <div className="relative">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} maxLength={3000} aria-label="Message du client"
          placeholder={'Salam, c’est Mor.\n2 cartons de foie et 3 cuisses.\nLivraison demain matin'}
          className="w-full rounded-2xl bg-surface-subtle p-4 pb-14 text-text-primary resize-none" />
        {!text && <button onClick={pasteClipboard} className="absolute left-3 bottom-4 min-h-11 flex items-center gap-2 rounded-full bg-surface-card px-4 text-body font-semibold text-brand">
          <ClipboardPaste size={18} /> Coller</button>}
      </div>
      {photos.length > 0 && <div className="flex gap-2">{photos.map((p, i) => (
        <button key={i} aria-label={`Retirer la photo ${i + 1}`} onClick={() => setPhotos(photos.filter((_, j) => j !== i))} className="relative">
          <img src={p.preview} alt="" className="w-16 h-16 rounded-xl object-cover" />
          <span className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-brand text-white leading-6 text-center">×</span>
        </button>))}</div>}
      {photos.length < 3 && <Button variant="ghost" className="w-full flex items-center justify-center gap-2" onClick={picker.open}><Camera size={18} /> Photo de la liste</Button>}
      {picker.element}
      <ErrorNote error={error} />
      <Button className="w-full" disabled={busy || !loaded || !products.length || (!text.trim() && !photos.length)} onClick={read}>{busy ? 'Lecture…' : 'Lire la commande'}</Button>
      <button disabled={busy || !loaded} onClick={byHand} className="w-full min-h-11 text-body font-semibold text-brand">Saisir à la main</button>
    </div>
  );

  if (step === 3 && sale) {
    const confirm = `Bonjour ${client}, votre commande est enregistrée :\n${payload.map((l) => {
      const p = products.find((x) => x.sku === l.product);
      return `• ${fmtQty(l.qty)} × ${p?.name} : ${fcfa(l.qty * (l.price ?? p?.default_price_xof ?? 0))}`;
    }).join('\n')}\nTotal : ${fcfa(sale.total_xof)}${note ? `\n${note}` : ''}\n${(sale.invoices?.length ?? 0) > 1 ? `Factures ${sale.invoices!.map((f) => f.invoice_number).join(' et ')}` : `Facture ${sale.invoice_number}`}. Merci !`;
    return (
      <div className="space-y-4">
        {dots}
        <p className="text-body text-text-secondary">{(sale.invoices?.length ?? 0) > 1 ? `Factures ${sale.invoices!.map((f) => f.invoice_number).join(' et ')} créées` : `Facture ${sale.invoice_number} créée`}, stock mis à jour. Prévenez {client}.</p>
        <p className="whitespace-pre-wrap rounded-2xl bg-status-success-bg p-4 text-body text-text-primary">{confirm}</p>
        <a href={wa(confirm)} target="_blank" rel="noreferrer" className={cx(waClass, 'bg-brand text-white')}><MessageCircle size={18} /> Confirmer sur WhatsApp</a>
        <Button variant="ghost" className="w-full" onClick={onClose}>Terminé</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">{dots}<button onClick={() => { setStep(1); setError(null); }} className="min-h-11 px-2 text-body font-semibold text-brand">Revoir le message</button></div>

      <Field label={!client && signed ? `Client (signé « ${signed} »)` : 'Client'}>
        <Select options={clients.map((c) => ({ value: c.name, label: c.name }))} value={client} onChange={(e) => { setForce(false); setClient(e.target.value); }}
          className={cx('font-semibold', !client && 'border-status-danger')} />
      </Field>
      {client && q?.client === client && (q.over_limit || q.overdue > 0) && (
        <p className="rounded-2xl bg-status-danger-bg p-4 text-body text-status-danger">
          <b>{q.over_limit ? 'Crédit dépassé.' : 'Paiement en retard.'}</b>{' '}
          {finance ? (q.over_limit ? `Il devrait ${fcfa(q.balance + q.total)}, sa limite est ${fcfa(q.credit_limit)}.` : `${fcfa(q.overdue)} à régler avant de livrer.`) : 'Voyez avec le manager.'}
        </p>
      )}

      <div>
        {lines.map((l, i) => {
          const p = products.find((x) => x.sku === l.sku);
          const ql = fresh ? q!.lines.find((x) => x.sku === l.sku) : undefined;
          const price = num(l.price) || p?.default_price_xof || 0;
          const expanded = open === l.key || !p;
          const alert = !p ? 'Produit à choisir' : (ql?.choices?.length ? 'Société à choisir' : ql?.warnings[0]) ?? (num(l.qty) > 0 ? null : 'Quantité à saisir');
          return (
            <div key={l.key} className={cx('py-3', i > 0 && 'border-t border-border-default')}>
              <div className="flex items-center gap-3">
                <button onClick={() => setOpen(open === l.key ? null : l.key)} aria-expanded={expanded} className="flex flex-1 min-w-0 items-center gap-3 text-left">
                  <span className={cx('w-11 h-11 shrink-0 rounded-xl flex items-center justify-center', alert ? 'bg-status-danger-bg text-status-danger' : 'bg-brand-tint text-brand')}>
                    {alert ? <AlertTriangle size={20} /> : <Parcel size={21} />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold text-text-primary">{p?.name ?? (l.text ? `« ${l.text} »` : 'Produit')}</span>
                    <span className={cx('flex items-center gap-1 text-caption', alert ? 'text-status-danger font-semibold' : 'text-text-secondary')}>
                      {alert ?? fcfa(num(l.qty) * price)}{(q?.companies?.length ?? 0) > 1 && <Pastille code={ql?.company} />}{p && <ChevronDown size={14} className={cx('transition', expanded && 'rotate-180')} />}</span>
                  </span>
                </button>
                {p && (
                  <span className="flex shrink-0 items-center rounded-full bg-surface-subtle">
                    <button aria-label={`Moins de ${p.name}`} disabled={num(l.qty) <= 1} onClick={() => bump(l, -1)} className="w-11 h-11 flex items-center justify-center text-brand disabled:opacity-30"><Minus size={18} /></button>
                    <b className="min-w-6 text-center text-body tabular-nums">{l.qty || '0'}</b>
                    <button aria-label={`Plus de ${p.name}`} onClick={() => bump(l, 1)} className="w-11 h-11 flex items-center justify-center text-brand"><Plus size={18} /></button>
                  </span>
                )}
              </div>
              <DeQuelleSociete ligne={ql} disabled={busy} onPick={(code) => patch(l.key, { company: code })} />
              {expanded && (
                <div className="mt-3 space-y-2 rounded-2xl bg-surface-subtle p-3">
                  <Field label="Produit"><Select options={products.map((x) => ({ value: x.sku, label: x.name }))} value={l.sku} onChange={(e) => choose(l.key, e.target.value)} /></Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label={`Quantité${p ? ` (${p.unit_type})` : ''}`}><Input inputMode="decimal" value={l.qty} onChange={(e) => patch(l.key, { qty: e.target.value })} /></Field>
                    <Field label="Prix unitaire"><Input inputMode="numeric" value={l.price} placeholder={p?.default_price_xof ? String(p.default_price_xof) : 'FCFA'} onChange={(e) => patch(l.key, { price: e.target.value })} /></Field>
                  </div>
                  <button onClick={() => remove(l.key)} className="min-h-11 flex items-center gap-2 text-body font-semibold text-status-danger"><Trash2 size={16} /> Retirer</button>
                </div>
              )}
            </div>
          );
        })}
        <button onClick={() => setLines([...lines, { key: nextKey++, sku: '', text: '', qty: '1', price: '' }])}
          className="w-full min-h-12 flex items-center gap-3 text-body font-semibold text-brand"><span className="w-11 h-11 rounded-xl bg-surface-subtle flex items-center justify-center"><Plus size={20} /></span>Ajouter un produit</button>
      </div>

      {questions.length > 0 && (
        <div className="space-y-3 rounded-2xl bg-surface-subtle p-4 text-body">
          {questions.map((x) => <p key={x}>{x}</p>)}
          <a href={wa(`Bonjour, ${questions.join(' ')}`)} target="_blank" rel="noreferrer" className={cx(waClass, 'bg-surface-card text-brand')}><MessageCircle size={18} /> Demander au client</a>
        </div>
      )}
      <Field label="Livraison"><Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Heure, lieu" /></Field>
      {depots.length > 1 && <Field label="Dépôt (vide : tous)"><Select options={depots.map((d) => ({ value: d.code, label: d.name }))} value={depot} onChange={(e) => { setForce(false); setDepot(e.target.value); }} /></Field>}
      {canForce && (
        <label className="min-h-11 flex items-center gap-3 text-body text-text-secondary">
          <input type="checkbox" className="w-5 h-5" checked={force} onChange={(e) => setForce(e.target.checked)} /> Accepter quand même (sera signalé)
        </label>
      )}
      <QuiFacture parts={fresh ? q!.companies : undefined} vers={q?.to_company} profile={profile} />
      <ErrorNote error={error} />
      <div className="sticky bottom-0 z-10 rounded-xl bg-surface-card">
        <Button className="w-full flex items-center justify-between" disabled={busy || !client || !lines.length || incomplete || !fresh || attend || (blocked && !force)} onClick={submit}>
          <span>{busy ? 'Création…' : (q?.companies?.length ?? 0) > 1 ? `Créer les ${q!.companies!.length} factures` : 'Créer la facture'}</span><span className="tabular-nums">{fcfa(total)}</span>
        </Button>
      </div>
    </div>
  );
}
