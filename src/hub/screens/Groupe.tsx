import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { rpc, type Profile } from '../supabase';
import { ErrorNote, Sheet, fcfa, qty } from '../ui';
import { ensemble, MONTANTS, vrai, type VueGroupe } from './chiffresGroupe';
import { useSocietes } from '../facture/societes';
import '../facture/facture.css';

/** Le montant sans l'unité : elle est écrite une fois, en haut. */
const nombre = (n: number) => fcfa(n).replace(' FCFA', '');
/** Un montant qui ne se coupe pas en deux lignes. */
const uni = (n: number) => fcfa(n).replace(/ /g, '\u00a0');

/** Le total, puis une carte par société. Les vrais montants d'abord ; la démo et les ventes sans facture sont dites à part. */
export function Groupe({ vue }: { vue: VueGroupe }) {
  const tout = ensemble(vue);
  const cases = (de: { [K in (typeof MONTANTS)[number][0]]: number } & { overdue_xof: number }) => <dl>{MONTANTS.map(([k, titre]) => <div key={k}><dt>{titre}</dt><dd>{nombre(de[k])}</dd>
    {k === 'due_xof' && de.overdue_xof > 0 && <dd className="retard">{nombre(de.overdue_xof)} en retard</dd>}</div>)}</dl>;
  return <div className="vue-groupe">
    <section className="ensemble"><h3>Les {vue.companies.length} ensemble<small>en FCFA{tout.demo && ', sans la démo'}</small></h3>{cases(tout)}
      {tout.sansFacture.xof > 0 && <p className="apart"><span>Vendu sans facture</span><b>{nombre(tout.sansFacture.xof)}</b></p>}
      {vue.between.length > 0 && <p className="note">Sans ce que tes sociétés se vendent entre elles.</p>}</section>
    {vue.companies.map((c) => {
      const v = vrai(c), sf = c.unbilled, vide = MONTANTS.every(([k]) => v[k] === 0) && !(sf && sf.qty > 0);
      const demo = MONTANTS.filter(([k]) => k !== 'cash_xof' && (c.demo?.[k as 'stock_xof'] ?? 0) > 0);
      return <section key={c.code} aria-label={c.code}><h3>{c.code}{vide && <small>Tout est à 0</small>}</h3>
        {!vide && cases(v)}
        {sf && sf.qty > 0 && <p className="apart"><span>Vendu sans facture<small>{qty(sf.qty)} pièces, dates pas encore notées</small></span><b>{nombre(sf.xof)}</b></p>}
        {demo.length > 0 && <p className="demo"><b>Démo, pas compté.</b> {demo.map(([k, titre], i) => <span key={k}>{(i ? titre.toLowerCase() : titre).replace(' du mois', '')} {uni(c.demo![k as 'stock_xof']).replace('\u00a0FCFA', '')}{i < demo.length - 1 ? ', ' : '.'}</span>)}</p>}
      </section>;
    })}
    {vue.between.length > 0 && <section><h3>Entre tes sociétés</h3>{vue.between.map((b) => <p key={b.from + b.to} className="apart"><span>{b.from} doit à {b.to}</span><b>{nombre(b.balance_xof)}</b></p>)}</section>}
  </div>;
}

/** Sur l'accueil du patron : une ligne, la vue complète au toucher. */
export function LigneGroupe({ profile }: { profile: Profile }) {
  const liste = useSocietes(), [vue, setVue] = useState<VueGroupe | null>(null), [open, setOpen] = useState(false), [error, setError] = useState<string | null>(null);
  const montre = profile.role === 'admin' && liste.length > 1, tout = vue && ensemble(vue);
  useEffect(() => { if (montre) rpc<VueGroupe>('group_view', {}).then((x) => { setVue(x); setError(null); }, (e) => setError((e as Error).message)); }, [montre, open]);
  if (!montre) return null;
  return <>
    <button type="button" className="ligne-groupe" onClick={() => setOpen(true)}>
      <span><b>Vue groupe</b><small>{tout ? `${uni(tout.sales_xof)} facturés ce mois, ${uni(tout.due_xof)} à encaisser` : liste.map((s) => s.code).join(', ')}</small></span><ChevronRight size={18} aria-hidden="true" /></button>
    {createPortal(<Sheet full open={open} title="Vue groupe" onClose={() => setOpen(false)}><ErrorNote error={error} />{vue && <Groupe vue={vue} />}</Sheet>, document.querySelector('.hub-shell') ?? document.body)}
  </>;
}
