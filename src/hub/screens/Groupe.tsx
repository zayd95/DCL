import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { rpc, type Profile } from '../supabase';
import { ErrorNote, Sheet, fcfa, qty } from '../ui';
import { useSocietes } from '../facture/societes';
import '../facture/facture.css';

type Chiffres = { stock_xof: number; sales_xof: number; due_xof: number; overdue_xof: number; cash_xof: number };
export type VueGroupe = { month: string; companies: (Chiffres & { code: string; name: string; ready: boolean; cash_day: string | null })[]; total: Chiffres; between: { from: string; to: string; balance_xof: number; invoices: number }[] };
const LIGNES: [keyof Chiffres, string][] = [['stock_xof', 'Stock'], ['sales_xof', 'Ventes du mois'], ['due_xof', 'Créances'], ['cash_xof', 'Caisse']];

const millions = (n: number) => { const a = Math.abs(n); return a >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: a >= 1e8 ? 0 : 1 })} M` : a >= 1e3 ? `${Math.round(n / 1e3)} k` : qty(n); };

/** Le total exact d'abord, puis les sociétés côte à côte : ce qu'elles se vendent et se doivent ne compte pas dans le total. */
export function Groupe({ vue }: { vue: VueGroupe }) {
  return <div className="vue-groupe">
    <section className="ensemble"><h3>Toutes tes sociétés</h3>
      <dl>{LIGNES.map(([k, titre]) => <div key={k}><dt>{titre}</dt><dd>{fcfa(vue.total[k])}{k === 'due_xof' && vue.total.overdue_xof > 0 && <small>{fcfa(vue.total.overdue_xof)} en retard</small>}</dd></div>)}</dl>
      {vue.between.length > 0 && <p>Sans ce que tes sociétés se vendent entre elles.</p>}</section>
    <section className="defile"><table><caption>En FCFA : M pour million, k pour mille</caption>
      <thead><tr><td />{vue.companies.map((c) => <th key={c.code} scope="col">{c.code}</th>)}</tr></thead>
      <tbody>{LIGNES.map(([k, titre]) => <tr key={k}><th scope="row">{titre === 'Ventes du mois' ? 'Ventes' : titre}</th>{vue.companies.map((c) => <td key={c.code}>{millions(c[k])}</td>)}</tr>)}
        {vue.total.overdue_xof > 0 && <tr><th scope="row">En retard</th>{vue.companies.map((c) => <td key={c.code}>{millions(c.overdue_xof)}</td>)}</tr>}</tbody></table></section>
    {vue.between.length > 0 && <section><h3>Entre tes sociétés</h3>{vue.between.map((b) => <p key={b.from + b.to} className="entre"><span>{b.from} doit à {b.to}</span><b>{fcfa(b.balance_xof)}</b></p>)}</section>}
  </div>;
}

/** Sur l'accueil du patron : une ligne, la vue complète au toucher. */
export function LigneGroupe({ profile }: { profile: Profile }) {
  const liste = useSocietes(), [vue, setVue] = useState<VueGroupe | null>(null), [open, setOpen] = useState(false), [error, setError] = useState<string | null>(null);
  const montre = profile.role === 'admin' && liste.length > 1;
  useEffect(() => { if (montre) rpc<VueGroupe>('group_view', {}).then((x) => { setVue(x); setError(null); }, (e) => setError((e as Error).message)); }, [montre, open]);
  if (!montre) return null;
  return <>
    <button type="button" className="ligne-groupe" onClick={() => setOpen(true)}>
      <span><b>Vue groupe</b><small>{vue ? `${fcfa(vue.total.sales_xof)} vendus ce mois, ${fcfa(vue.total.due_xof)} à encaisser` : liste.map((s) => s.code).join(', ')}</small></span><ChevronRight size={18} aria-hidden="true" /></button>
    {createPortal(<Sheet open={open} title="Vue groupe" onClose={() => setOpen(false)}><ErrorNote error={error} />{vue && <Groupe vue={vue} />}</Sheet>, document.querySelector('.hub-shell') ?? document.body)}
  </>;
}
