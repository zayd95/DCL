import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { rpc, type Profile } from '../supabase';
import { ErrorNote, Sheet, fcfa } from '../ui';
import { useSocietes } from '../facture/societes';
import '../facture/facture.css';

type Chiffres = { stock_xof: number; sales_xof: number; due_xof: number; overdue_xof: number; cash_xof: number };
export type VueGroupe = { month: string; companies: (Chiffres & { code: string; name: string; ready: boolean; cash_day: string | null })[]; total: Chiffres; between: { from: string; to: string; balance_xof: number; invoices: number }[] };
const LIGNES: [keyof Chiffres, string][] = [['stock_xof', 'Stock'], ['sales_xof', 'Ventes du mois'], ['due_xof', 'Créances'], ['cash_xof', 'Caisse']];

/** Les sociétés côte à côte, puis le total : ce qu'elles se vendent et se doivent n'y compte pas. */
export function Groupe({ vue }: { vue: VueGroupe }) {
  const T = ({ c }: { c: Chiffres }) => <dl>{LIGNES.map(([k, titre]) => <div key={k}><dt>{titre}</dt><dd>{fcfa(c[k])}{k === 'due_xof' && c.overdue_xof > 0 && <small>{fcfa(c.overdue_xof)} en retard</small>}</dd></div>)}</dl>;
  return <div className="vue-groupe">
    <section className="ensemble"><h3>Groupe</h3><T c={vue.total} />{vue.between.length > 0 && <p>Sans les ventes entre tes sociétés.</p>}</section>
    {vue.companies.map((c) => <section key={c.code}><h3>{c.code}<small>{c.name}</small></h3><T c={c} /></section>)}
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
