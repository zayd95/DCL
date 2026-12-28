import { supabase } from '../supabase';
import { METHODS } from '../office/cash';
import { qty } from '../ui';
import { entreprise, versEntreprise } from './entreprise';
import type { Entreprise, Facture, Modele } from './modeles';
import { dessiner } from './modeles';
import { ecrirePdf } from './pdf';

export interface Brute {
  id: string; number: string; kind: string; issue_date: string; due_date: string; status: string; total_xof: number; paid_xof: number; notes: string | null;
  clients: { name: string; phone: string | null }; /** nom court de la société qui l'a émise */ company: string | null; company_versions: { profile: Record<string, string> } | null;
}
export interface Chargee { inv: Brute; payments: { id: string; amount_xof: number; method: string; paid_at: string; reference: string | null }[]; facture: Facture; /** l'en-tête du jour où elle a été faite */ e: Entreprise }
const unite = (u: string, n: number) => { const x = u === 'piece' ? 'pièce' : u; return n >= 2 && /^(carton|sac|pièce|bidon|tonne)$/.test(x) ? x + 's' : x; };

/** Par identifiant, ou par numéro (FAC-2026-00013). Rien si la personne n'a pas le droit de la voir. */
export async function charger(ref: { id: string } | { number: string }): Promise<Chargee | null> {
  const [k, v] = Object.entries(ref)[0];
  const { data: inv, error } = await supabase.from('invoices').select('id,number,kind,issue_date,due_date,status,total_xof,paid_xof,notes,company,clients(name,phone),company_versions(profile)').eq(k, v).maybeSingle();
  if (error) throw new Error(error.message);
  if (!inv) return null;
  const i = inv as unknown as Brute;
  const [l, p] = await Promise.all([
    supabase.from('invoice_lines').select('description,qty,unit_price_xof,product_id,products(name,unit_type),lots(lot_number)').eq('invoice_id', i.id).order('id'),
    supabase.from('payments').select('id,amount_xof,method,paid_at,reference').eq('invoice_id', i.id).order('paid_at'),
  ]);
  if (l.error || p.error) throw new Error((l.error ?? p.error)!.message);
  // Une ligne par lot dans la base, une ligne par produit et par prix sur la facture
  const rows = new Map<string, { nom: string; unit: string; n: number; pu: number; total: number; lots: string[] }>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const r of (l.data ?? []) as any[]) {
    const nom = r.products?.name ?? r.description, key = `${nom}|${r.unit_price_xof}`;
    const c = rows.get(key) ?? { nom, unit: r.products?.unit_type ?? '', n: 0, pu: Number(r.unit_price_xof), total: 0, lots: [] };
    c.n += Number(r.qty); c.total += Number(r.qty) * Number(r.unit_price_xof); if (r.lots?.lot_number) c.lots.push(r.lots.lot_number); rows.set(key, c);
  }
  const payments = (p.data ?? []) as Chargee['payments'];
  return { inv: i, payments, e: i.company_versions ? versEntreprise(i.company_versions.profile) : await entreprise(), facture: {
    numero: i.number, stockage: i.kind === 'stockage', date: i.issue_date, echeance: i.due_date, annulee: i.status === 'annulee', note: i.notes,
    client: { nom: i.clients.name, tel: i.clients.phone },
    lignes: [...rows.values()].map((r) => ({ nom: r.nom, detail: r.lots.length ? `Lot ${r.lots.join(', ')}` : undefined, qte: `${qty(r.n)} ${unite(r.unit, r.n)}`.trim(), pu: r.pu, total: r.total })),
    paiements: payments.map((x) => ({ date: x.paid_at, mode: METHODS[x.method] ?? x.method, montant: Number(x.amount_xof) })), total: Number(i.total_xof), paye: Number(i.paid_xof) } };
}

export const fichierPdf = (e: Entreprise, f: Facture, m?: Modele) => {
  const name = `Facture ${f.numero} - ${f.client.nom}`.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);
  return new File([ecrirePdf(dessiner(e, f, m), `Facture ${f.numero}`, e.nom)], name + '.pdf', { type: 'application/pdf' });
};
/** Feuille de partage du téléphone (WhatsApp, mail, imprimante, fichiers) ; sur ordinateur : téléchargement. À appeler dans le geste même. */
export async function partager(file: File): Promise<'partage' | 'telecharge' | 'annule'> {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'partage'; } catch (e) { if ((e as Error).name === 'AbortError') return 'annule'; if ((e as Error).name !== 'NotAllowedError') throw e; }
  }
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  return 'telecharge';
}
/** Numéros de facture cités dans un texte, une fois chacun. */
export const numeros = (t: string) => [...new Set(t.match(/\b[A-Z][A-Z0-9]{1,9}-20\d{2}-\d{5,}\b/g) ?? [])];
