import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, Printer, MessageCircle, AlertTriangle, Share } from 'lucide-react';
import { Cash } from '../icons';
import { supabase, rpc, type Profile, canSeeFinance, canManage } from '../supabase';
import { Field, Input, Select, Button, ErrorNote, Badge, fcfa, qty, shortDate } from '../ui';
import { cx } from '../cx';
import { useNav } from '../nav';
import { overStock } from '../brain/order';
import { charger, fichierPdf, partager, type Chargee } from '../facture/charger';
import { manque } from '../facture/entreprise';
import { DeQuelleSociete, Pastille, QuiFacture, type LigneDe, type PartDe } from '../facture/societes';
import { Apercu } from '../facture/Apercu';
import type { Modele } from '../facture/modeles';
import '../facture/facture.css';

interface Product { sku: string; name: string; unit_type: string; default_price_xof: number | null }
interface QuoteLine extends LigneDe {
  product: string; sku: string; unit: string; qty: number; price: number | null; default_price: number | null; available: number;
  line_total: number; cost: number; margin: number; unit_cost: number | null; warnings: string[];
}
export interface Quote {
  client: string | null; credit_limit: number | null; terms_days: number | null; balance: number; overdue: number;
  total: number; cost: number; margin: number; margin_pct: number | null; over_limit: boolean; ok: boolean; due_date: string; lines: QuoteLine[]; companies?: PartDe[]; to_company?: string | null;
}
type Line = { product: string; qty: string; price: string; company?: string };

export type Vendu = { invoice_id: string; invoice_number: string; total_xof: number; invoices?: { company: string; invoice_number: string; total_xof: number }[]; to_company?: string | null };
/** « Facture FAC-… créée », ou une par société. */
export const direFactures = (r: Vendu) => (r.invoices?.length ?? 0) > 1 ? `${r.invoices!.length} factures créées : ${r.invoices!.map((f) => `${f.company} ${f.invoice_number}, ${fcfa(f.total_xof)}`).join(' ; ')}.`
  : `Facture ${r.invoice_number} créée : ${fcfa(r.total_xof)}.${r.to_company ? ` La marchandise est chez ${r.to_company}.` : ''}`;

export const waNumber = (phone: string) => {
  const d = phone.replace(/\D/g, '');
  return d.length === 9 ? '221' + d : d;
};

/** Nouvelle facture : plusieurs produits, contrôle en direct du stock, du prix de revient, de la marge et du crédit. */
export function InvoiceForm({ profile, initialClient, initial, currentDraft, onDone }: {
  initial?: Record<string,string>; currentDraft?:()=>boolean;
  profile: Profile; initialClient?: string; onDone: (r: Vendu) => void;
}) {
  const finance = canSeeFinance(profile.role);
  const manager = canManage(profile.role);
  const [products, setProducts] = useState<Product[]>([]);
  const [clients, setClients] = useState<{ name: string }[]>([]);
  const [depots, setDepots] = useState<{ code: string; name: string }[]>([]);
  const [client, setClient] = useState(initialClient ?? '');
  const [depot, setDepot] = useState(initial?.depot??'');
  const [lines, setLines] = useState<Line[]>([{ product: initial?.product??'', qty: initial?.qty??'', price: initial?.price??'' }]);
  const [dueDays, setDueDays] = useState('');
  const [notes, setNotes] = useState('');
  const [force, setForce] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    Promise.all([
      supabase.from('products').select('sku,name,unit_type,default_price_xof').eq('active', true).order('name'),
      supabase.from('clients').select('name').eq('active', true).order('name'),
      supabase.from('depots').select('code,name').eq('active', true).order('code'),
    ]).then(([p, c, d]) => { setProducts((p.data ?? []) as Product[]); setClients(c.data ?? []); setDepots(d.data ?? []); });
  }, []);

  const payload = useMemo(() => lines.filter((l) => l.product).map((l) => ({
    product: l.product, qty: Number(l.qty.replace(',', '.')) || 0, ...(l.price ? { price: Math.round(Number(l.price.replace(/\s/g, ''))) } : {}), ...(l.company ? { company: l.company } : {}),
  })), [lines]);

  // Aperçu en direct (prix, stock, marge, crédit)
  useEffect(() => {
    window.clearTimeout(timer.current);
    if (!payload.length) { setQuote(null); return; }
    timer.current = window.setTimeout(async () => {
      try { setQuote(await rpc<Quote>('sale_quote', { p_client: client || null, p_lines: payload, p_depot: depot || null })); setPreview(null); }
      catch { setQuote(null); setPreview('Contrôle du stock et du prix indisponible. Vérifiez votre réseau ; la facture reste contrôlée à l’enregistrement.'); }
    }, 350);
    return () => window.clearTimeout(timer.current);
  }, [payload, client, depot]);

  const setLine = (i: number, k: keyof Line, val: string) => setLines(lines.map((l, j) => (j === i ? { ...l, ...(k === 'product' ? { company: undefined } : {}), [k]: val } : l)));
  // Une ligne d'aperçu par ligne remplie, dans le même ordre (le même produit peut revenir)
  const qline = (i: number) => {
    const q = lines[i].product ? quote?.lines[lines.slice(0, i).filter((l) => l.product).length] : undefined;
    return q?.sku === lines[i].product ? q : undefined;
  };
  const short = quote ? overStock(payload, quote.lines) : null;
  const blocked = !!quote && (!quote.ok || !!short);
  // Société à choisir ou profil à compléter : aucune dérogation ne les remplace
  const attend = !!quote && (quote.lines.some((l) => l.choices?.length) || !!quote.companies?.some((c) => !c.ready));
  const unfinished = payload.some((l) => !(l.qty > 0));

  const submit = async () => {
    if (short) { setError(`Stock insuffisant pour ${short.name} : ${qty(short.asked)} demandés au total, ${qty(short.available)} disponibles.`); return; }
    if(currentDraft&&!currentDraft()){setError('Brouillon remplacé ou expiré. Reviens dans OURY.');return;}
    setBusy(true); setError(null);
    try {
      const r = await rpc<Vendu>('create_sale', {
        p_client: client, p_lines: payload, p_depot: depot || null,
        p_due_days: dueDays ? Number(dueDays) : null, p_force: force, p_notes: notes || null,
      });
      onDone(r);
    } catch (e) { setError((e as Error).message.replace(/^VENTE BLOQUÉE — /, 'Bloquée : ')); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      <Field label="Client"><Select options={clients.map((c) => ({ value: c.name, label: c.name }))} value={client} onChange={(e) => setClient(e.target.value)} /></Field>
      {quote?.client && finance && (
        <div className="flex flex-wrap gap-2">
          <Badge tone={quote.overdue > 0 ? 'danger' : 'muted'}>Doit {fcfa(quote.balance)}{quote.overdue > 0 ? ` · ${fcfa(quote.overdue)} en retard` : ''}</Badge>
          {quote.credit_limit ? <Badge tone={quote.over_limit ? 'danger' : 'info'}>Limite {fcfa(quote.credit_limit)}</Badge> : null}
          <Badge tone="muted">Paiement {quote.terms_days ?? 0} j</Badge>
        </div>
      )}

      {lines.map((l, i) => {
        const p = products.find((x) => x.sku === l.product);
        const q = qline(i);
        return (
          <div key={i} className="rounded-2xl border border-border-default p-3 space-y-2">
            <div className="flex gap-2 items-end">
              <div className="flex-1"><Field label={`Produit ${i + 1}`}>
                <Select options={products.map((x) => ({ value: x.sku, label: x.name }))} value={l.product} onChange={(e) => setLine(i, 'product', e.target.value)} />
              </Field></div>
              {lines.length > 1 && (
                <button aria-label="Retirer" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="h-12 w-10 flex items-center justify-center text-text-muted">
                  <Trash2 size={18} /></button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label={`Quantité${p ? ` (${p.unit_type})` : ''}`}><Input inputMode="decimal" value={l.qty} onChange={(e) => setLine(i, 'qty', e.target.value)} /></Field>
              <Field label="Prix unitaire"><Input inputMode="numeric" value={l.price} onChange={(e) => setLine(i, 'price', e.target.value)}
                placeholder={p?.default_price_xof ? String(p.default_price_xof) : 'FCFA'} /></Field>
            </div>
            {q && (
              <p className="text-caption text-text-secondary">
                {(quote?.companies?.length ?? 0) > 1 && <><Pastille code={q.company} /> </>}{qty(q.available)} dispo · {fcfa(q.line_total)}
                {finance && q.unit_cost != null && q.unit_cost > 0 && ` · revient à ${fcfa(q.unit_cost)} l’unité · marge ${fcfa(q.margin)}`}
              </p>
            )}
            <DeQuelleSociete ligne={q} disabled={busy} onPick={(code) => setLine(i, 'company', code)} />
            {!q?.choices?.length && q?.warnings.map((w) => (
              <p key={w} className="flex items-center gap-1 text-caption text-status-danger font-semibold"><AlertTriangle size={14} /> {w}</p>
            ))}
          </div>
        );
      })}
      <button onClick={() => setLines([...lines, { product: '', qty: '', price: '' }])}
        className="w-full flex items-center justify-center gap-2 rounded-2xl border border-dashed border-border-strong py-3 text-body text-brand font-semibold">
        <Plus size={18} /> Ajouter un produit
      </button>

      <div className="grid grid-cols-2 gap-3">
        {(initial||depots.length > 1) && <Field label="Entrepôt (optionnel)"><Select options={depots.map((d) => ({ value: d.code, label: d.name }))} value={depot} onChange={(e) => setDepot(e.target.value)} /></Field>}
        <Field label="Paiement à (jours)"><Input inputMode="numeric" value={dueDays} onChange={(e) => setDueDays(e.target.value)} placeholder={String(quote?.terms_days ?? 0)} /></Field>
      </div>
      <Field label="Note sur la facture"><Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Bon de commande n°…" /></Field>

      <QuiFacture parts={quote?.companies} vers={quote?.to_company} profile={profile} />
      {quote && quote.total > 0 && (
        <div className="rounded-2xl bg-surface-subtle p-4 space-y-1">
          <div className="flex justify-between text-body"><span>Total</span><b className="tabular-nums">{fcfa(quote.total)}</b></div>
          {finance && <div className="flex justify-between text-caption text-text-secondary"><span>Marge estimée</span>
            <span className={cx('tabular-nums', quote.margin < 0 && 'text-status-danger')}>{fcfa(quote.margin)}{quote.margin_pct != null ? ` (${String(quote.margin_pct).replace('.', ',')} %)` : ''}</span></div>}
          <div className="flex justify-between text-caption text-text-secondary"><span>Échéance</span>
            <span>{shortDate(dueDays ? new Date(Date.now() + Number(dueDays) * 864e5).toISOString() : quote.due_date)}</span></div>
          {quote.over_limit && <p className="text-caption text-status-danger font-semibold pt-1">Limite de crédit dépassée avec cette facture.</p>}
        </div>
      )}
      {short && <ErrorNote error={`${short.name} est sur plusieurs lignes : ${qty(short.asked)} demandés au total, ${qty(short.available)} disponibles.`} />}
      {blocked && !short && !unfinished && manager && !attend && (
        <label className="flex items-center gap-2 text-caption text-text-secondary">
          <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Dérogation manager (sera signalée)
        </label>
      )}
      {preview && <p className="text-caption text-status-warning" role="status">{preview}</p>}
      <ErrorNote error={error} />
      <Button className="w-full" disabled={busy || !client || !payload.length || unfinished || !!short || attend || (blocked && !force)} onClick={submit}>
        {busy ? '…' : `Créer ${(quote?.companies?.length ?? 0) > 1 ? `les ${quote!.companies!.length} factures` : 'la facture'}${quote?.total ? ` · ${fcfa(quote.total)}` : ''}`}
      </Button>
      <p className="text-caption text-text-muted text-center">Les lots qui expirent en premier sortent d’abord (FEFO). Le stock et la créance se mettent à jour tout de suite.</p>
    </div>
  );
}

const STATUS: Record<string, { label: string; tone: 'ok' | 'warn' | 'danger' | 'muted' }> = {
  emise: { label: 'À payer', tone: 'warn' }, partielle: { label: 'Partiellement payée', tone: 'warn' }, payee: { label: 'Payée', tone: 'ok' },
  annulee: { label: 'Annulée', tone: 'muted' }, brouillon: { label: 'Brouillon', tone: 'muted' },
};

/** Facture : aperçu imprimable (PDF depuis l'iPhone), envoi WhatsApp, encaissement. */
export function InvoiceView({ invoiceId, profile, onChange }: { invoiceId: string; profile: Profile; onChange?: (msg: string) => void }) {
  const { openOp, openSettings } = useNav();
  const [d, setD] = useState<Chargee | null>(null);
  const [modele, setModele] = useState<Modele>('classique');
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [undo, setUndo] = useState<{ payment?: Chargee['payments'][number] } | null>(null);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const cancel = async () => {
    setBusy(true); setRefused(null);
    try {
      const r = undo!.payment
        ? await rpc<{ invoice_number: string; amount_xof: number }>('cancel_payment', { p_payment: undo!.payment.id, p_reason: why })
        : await rpc<{ invoice_number: string; quantity: number }>('cancel_sale', { p_invoice: invoiceId, p_reason: why });
      onChange?.('amount_xof' in r ? `Encaissement de ${fcfa(r.amount_xof)} annulé sur ${r.invoice_number}.` : `Facture ${r.invoice_number} annulée, ${qty(Number(r.quantity))} remis en stock.`);
      setUndo(null); setWhy(''); setVersion((v) => v + 1);
    } catch (e) { setRefused((e as Error).message); } finally { setBusy(false); }
  };

  useEffect(() => {
    let on = true;
    charger({ id: invoiceId }).then((c) => {
      if (!on) return;
      if (!c) { setError('Facture introuvable.'); return; }
      setD(c); setModele((m) => (version ? m : c.e.modele ?? 'classique'));
    }).catch((x) => { if (on) setError((x as Error).message); });
    return () => { on = false; };
  }, [invoiceId, version]);

  const pdf = useMemo(() => (d ? fichierPdf(d.e, d.facture, modele) : null), [d, modele]);
  if (error) return <ErrorNote error={error} />;
  if (!d) return <p className="text-caption text-text-muted">Chargement…</p>;
  const { inv, payments, facture: f, e } = d;
  const void_ = inv.status === 'annulee';
  const balance = void_ ? 0 : f.total - f.paye;
  const late = balance > 0 && new Date(inv.due_date) < new Date(new Date().toDateString());
  const st = STATUS[inv.status] ?? { label: inv.status, tone: 'muted' as const };
  const text = `${e.nom || 'ODS'} — Facture ${inv.number} du ${shortDate(inv.issue_date)}\n` +
    f.lignes.map((l) => `• ${l.nom} : ${l.qte} × ${fcfa(l.pu)} = ${fcfa(l.total)}`).join('\n') +
    `\nTotal : ${fcfa(f.total)}` + (f.paye > 0 ? `\nDéjà payé : ${fcfa(f.paye)}` : '') +
    (balance > 0 ? `\nReste à payer : ${fcfa(balance)} avant le ${shortDate(inv.due_date)}` : void_ ? '\nFacture annulée : rien à payer.' : '\nFacture réglée. Merci !');
  const share = () => partager(pdf!).then((r) => setSent(r === 'telecharge' ? 'PDF enregistré sur cet appareil.' : null)).catch(() => setSent('Le partage n’a pas abouti. Utilisez Imprimer.'));
  const lack = profile.role === 'admin' ? manque(e) : [];
  const action = 'min-h-16 flex flex-col items-center justify-center gap-1 rounded-2xl text-caption font-semibold';

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Badge tone={late ? 'danger' : st.tone}>{late ? 'En retard' : st.label}</Badge>
        {balance > 0 && <span className="text-caption text-text-secondary">Reste {fcfa(balance)} · échéance {shortDate(inv.due_date)}</span>}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <button onClick={share} className={cx(action, 'bg-brand text-white')}><Share size={20} aria-hidden="true" /> Envoyer le PDF</button>
        <button onClick={() => window.print()} className={cx(action, 'bg-surface-subtle text-brand')}><Printer size={20} aria-hidden="true" /> Imprimer</button>
        <button disabled={balance <= 0} onClick={() => openOp('encaissement', { client: inv.clients.name, amount: String(balance) })}
          className={cx(action, 'bg-surface-subtle text-brand disabled:opacity-40')}><Cash size={20} /> Encaisser</button>
      </div>
      {sent && <p role="status" className="text-caption text-text-secondary">{sent}</p>}

      {/* L'essentiel, lisible d'un coup d'œil sur le téléphone */}
      <div className="rounded-2xl bg-surface-subtle p-4 space-y-2">
        <p className="flex justify-between gap-3 text-body"><b className="text-text-primary">{inv.clients.name}</b><span className="text-text-secondary whitespace-nowrap">{inv.number}</span></p>
        {f.lignes.map((l, i) => <p key={i} className="flex justify-between gap-3 text-body"><span>{l.nom}<span className="block text-caption text-text-secondary">{l.qte} × {fcfa(l.pu)}</span></span><span className="tabular-nums whitespace-nowrap">{fcfa(l.total)}</span></p>)}
        <p className="flex justify-between gap-3 border-t border-border-default pt-2 text-body font-bold"><span>Total</span><span className="tabular-nums whitespace-nowrap">{fcfa(f.total)}</span></p>
      </div>
      {lack.length > 0 && <button onClick={() => openSettings('company')} className="w-full text-left rounded-2xl bg-status-warning-bg p-3 text-caption text-text-primary">
        Il manque {lack.length > 1 ? lack.slice(0, -1).join(', ') + ' et ' + lack.at(-1) : lack[0]} sur les factures{inv.company ? ` ${inv.company}` : ''}. <b>Compléter une fois pour toutes</b></button>}

      <Apercu e={e} f={f} modele={modele} onModele={setModele} />

      <a href={`https://wa.me/${inv.clients.phone ? waNumber(inv.clients.phone) : ''}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"
        className="flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-status-success-bg px-3 text-caption font-semibold text-status-success">
        <MessageCircle size={18} aria-hidden="true" /> Écrire à {inv.clients.name} sur WhatsApp</a>

      {/* Corriger une erreur : l'argent d'abord, la facture ensuite */}
      {!undo && canSeeFinance(profile.role) && payments.map((p) => (
        <button key={p.id} onClick={() => setUndo({ payment: p })} className="w-full min-h-11 text-caption font-semibold text-status-danger">Annuler l’encaissement de {fcfa(p.amount_xof)}</button>
      ))}
      {!undo && canManage(profile.role) && inv.kind === 'vente' && inv.status !== 'annulee' && payments.length === 0 && (
        <button onClick={() => setUndo({})} className="w-full min-h-11 text-caption font-semibold text-status-danger">Annuler cette facture</button>
      )}
      {undo && (
        <div className="space-y-3 rounded-2xl bg-surface-subtle p-4">
          <p className="text-body font-semibold text-text-primary">{undo.payment ? `Annuler l’encaissement de ${fcfa(undo.payment.amount_xof)} ?` : `Annuler ${inv.number} et remettre la marchandise en stock ?`}</p>
          <Field label="Pourquoi ?"><Input autoFocus value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Erreur de quantité, mauvais client…" /></Field>
          <ErrorNote error={refused} />
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => { setUndo(null); setWhy(''); setRefused(null); }} className="min-h-11 rounded-xl bg-surface-card text-body font-semibold text-brand">Garder</button>
            <button disabled={busy || !why.trim()} onClick={cancel} className="min-h-11 rounded-xl bg-status-danger text-body font-semibold text-white disabled:opacity-40">{busy ? '…' : undo.payment ? 'Annuler le paiement' : 'Annuler la facture'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
