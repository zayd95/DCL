import { useEffect, useState } from 'react';
import { supabase, type Profile } from '../supabase';
import { useNav } from '../nav';
import type { Societe } from '../../../backend/vente';

let cache: { at: number; value: Promise<Societe[]> } | null = null;
export const oublierSocietes = () => { cache = null; };
/** Sociétés qui facturent, celle par défaut d'abord. */
export async function societes(): Promise<Societe[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.value;
  const value = (async () => {
    const { data, error } = await supabase.from('companies').select('code,name,is_default,ready').eq('active', true).order('is_default', { ascending: false }).order('code');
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

/** Au nom de qui part la facture : une touche. Rien ne s'affiche tant qu'il n'y a qu'une société. */
export function ChoixSociete({ value, dit, onChange, disabled, profile }: {
  /** nom court ; vide : la société par défaut */ value?: string; /** société nommée mais inconnue */ dit?: string; onChange: (code: string | undefined) => void; disabled?: boolean; profile: Profile;
}) {
  const liste = useSocietes(), { openSettings } = useNav();
  if (liste.length < 2) return null;
  return (
    <div className="choix-societe">
      <p id="au-nom-de">{dit ? <>« {dit} » n’est pas dans tes sociétés. Au nom de qui ?</> : 'Facturé par'}</p>
      <div role="group" aria-labelledby="au-nom-de">{liste.map((s) => {
        const pret = s.is_default || s.ready, choisi = !dit && (value ? value === s.code : s.is_default);
        return <button type="button" key={s.code} aria-pressed={choisi} disabled={disabled || (!pret && profile.role !== 'admin')}
          onClick={() => (pret ? onChange(s.is_default ? undefined : s.code) : openSettings('company'))}>{s.code}{!pret && <small>À compléter</small>}</button>;
      })}</div>
    </div>
  );
}
