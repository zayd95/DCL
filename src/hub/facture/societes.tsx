import { useEffect, useState } from 'react';
import { supabase, type Profile } from '../supabase';
import { useNav } from '../nav';
import { fcfa, qty } from '../ui';
import './facture.css';
import type { Societe } from '../../../backend/vente';

let cache: { at: number; value: Promise<Societe[]> } | null = null;
export const oublierSocietes = () => { cache = null; };
/** Sociétés où la personne travaille. */
export async function societes(): Promise<Societe[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.value;
  const value = (async () => {
    const { data, error } = await supabase.from('companies').select('id,code,name,is_default,ready').eq('active', true).order('is_default', { ascending: false }).order('code');
    if (error) throw new Error(error.message);
    return (data ?? []) as Societe[];
  })();
  cache = { at: Date.now(), value }; value.catch(oublierSocietes); return value;
}
export function useSocietes(): Societe[] {
  const [liste, setListe] = useState<Societe[]>([]);
  useEffect(() => { let on = true; societes().then((x) => { if (on) setListe(x); }).catch(() => undefined); return () => { on = false; }; }, []);
  return liste;
}

/** À quelle société appartient ce qui entre, ou qui a reçu l'argent : une touche, jamais un choix fait d'avance. */
export function ChoixSociete({ titre, value, dit, onChange, disabled, profile, facture, parmi }: {
  titre: string; value?: string; /** société nommée mais inconnue */ dit?: string; onChange: (code: string) => void; disabled?: boolean; profile: Profile;
  /** seule une société au profil complet peut facturer */ facture?: boolean; /** seulement celles-ci */ parmi?: string[];
}) {
  const { openSettings } = useNav(), liste = useSocietes().filter((s) => !parmi || parmi.includes(s.code));
  if (liste.length < 2) return null;
  return (
    <div className="choix-societe">
      <p id="quelle-societe">{dit ? <>« {dit} » n’est pas dans tes sociétés. Laquelle ?</> : titre}</p>
      <div role="group" aria-labelledby="quelle-societe">{liste.map((s) => {
        const pret = !facture || s.is_default || s.ready;
        return <button type="button" key={s.code} aria-pressed={!dit && value === s.code} disabled={disabled || (!pret && profile.role !== 'admin')}
          onClick={() => (pret ? onChange(s.code) : openSettings('company'))}>{s.code}{!pret && <small>À compléter</small>}</button>;
      })}</div>
    </div>
  );
}
/** Le nom affiché à côté de DEPOTEK, sur ordinateur. */
export function Enseigne() { const l = useSocietes(); return <>{l.length === 1 ? l[0].name : l.map((s) => s.code).join(' · ')}</>; }
/** Tout, ou une seule société : filtre d'un écran. */
export function FiltreSociete({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const liste = useSocietes();
  if (liste.length < 2) return null;
  return <div className="filtre-societe" role="group" aria-label="Société">{['', ...liste.map((s) => s.code)].map((c) => <button type="button" key={c} aria-pressed={value === c} onClick={() => onChange(c)}>{c || 'Toutes'}</button>)}</div>;
}
/** Chaque société a sa caisse : on en compte une à la fois. */
export function FiltreCaisse({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const liste = useSocietes();
  if (liste.length < 2) return null;
  return <div className="filtre-societe" role="group" aria-label="Caisse de quelle société">{liste.map((s) => <button type="button" key={s.code} aria-pressed={value === s.code} onClick={() => onChange(s.code)}>{s.code}</button>)}</div>;
}
/** Une ou plusieurs sociétés à cocher : où travaille une personne, qui vend un produit ou connaît un client. */
export function CocherSocietes({ titre, value, onChange, disabled }: { titre: string; value: string[]; onChange: (codes: string[]) => void; disabled?: boolean }) {
  const liste = useSocietes();
  if (liste.length < 2) return null;
  return <div className="coches" role="group" aria-label={titre}><p>{titre}</p>{liste.map((s) => { const on = value.includes(s.code);
    return <button type="button" key={s.code} aria-pressed={on} disabled={disabled} onClick={() => onChange(on ? value.filter((x) => x !== s.code) : [...value, s.code])}>{on ? '✓ ' : ''}{s.code}</button>; })}</div>;
}
/** Le nom court de la société, à côté de ce qui est à elle. Rien tant qu'il n'y en a qu'une. */
export function Pastille({ code }: { code?: string | null }) {
  const liste = useSocietes();
  return code && liste.length > 1 ? <span className="pastille">{code}</span> : null;
}

export type LigneDe = { company?: string | null; choices?: { company: string; available: number }[] | null; note?: string };
export type PartDe = { code: string; name: string; ready: boolean; total: number; over_limit: boolean; ok: boolean; balance?: number; overdue?: number };
/** Une ligne de vente : la marchandise désigne sa société ; la personne ne choisit que si plusieurs l'ont. */
export function DeQuelleSociete({ ligne, onPick, disabled }: { ligne?: LigneDe; onPick: (code: string) => void; disabled?: boolean }) {
  if (!ligne?.choices?.length) return null;
  return <div className="valeurs"><p>{ligne.note ? `${ligne.note.replace(/ :.*$/, '')}. Prendre chez :` : 'De quelle société ?'}</p>
    {ligne.choices.map((c) => <button type="button" key={c.company} disabled={disabled} onClick={() => onPick(c.company)}>{c.company}<small>{qty(c.available)} en stock</small></button>)}</div>;
}
/** Avant de confirmer : qui facture, et combien. Une facture par société. */
export function QuiFacture({ parts, vers, profile }: { parts?: PartDe[]; vers?: string | null; profile: Profile }) {
  const liste = useSocietes(), { openSettings } = useNav();
  if (liste.length < 2 || !parts?.length) return null;
  const incomplet = parts.find((p) => !p.ready);
  return <div className="qui-facture">
    <p>{parts.length > 1 ? `${parts.length} factures, une par société` : 'Facturé par'}</p>
    {parts.map((p) => <div key={p.code}><span><b>{p.code}</b>{parts.length === 1 && <small>{p.name}</small>}</span>{parts.length > 1 && <b className="montant">{fcfa(p.total)}</b>}</div>)}
    {vers && <p className="passage">La marchandise passera dans le stock de {vers}, qui devra ce montant.</p>}
    {incomplet && <p className="alerte">Le profil de {incomplet.code} est à compléter avant de facturer.{profile.role === 'admin' && <> <button type="button" onClick={() => openSettings('company')}>Compléter</button></>}</p>}
  </div>;
}
