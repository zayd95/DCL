import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, ImagePlus } from 'lucide-react';
import { rpc, supabase } from '../supabase';
import { Button, ErrorNote } from '../ui';
import { cx } from '../cx';
import { oublier, preparerLogo, versEntreprise } from '../facture/entreprise';
import { dessiner, MODELES, type Facture } from '../facture/modeles';
import { Papier } from '../facture/Papier';
import { oublierSocietes } from '../facture/societes';
import '../facture/facture.css';
import './reglages.css';

type Champ = [cle: string, nom: string, exemple: string, clavier?: 'tel' | 'email'];
const COORDONNEES: Champ[] = [['company_name', 'Raison sociale', 'Nom complet de la société'], ['company_address', 'Adresse', 'Immeuble, rue, ville'],
  ['company_phone', 'Téléphone', '33 000 00 00', 'tel'], ['company_email', 'Email', 'Facultatif', 'email']];
const LEGAL: Champ[] = [['company_ninea', 'NINEA', 'À remplir'], ['company_rccm', 'RCCM', 'SN DKR …'], ['company_capital', 'Capital social', 'Facultatif']];
const BAS: Champ[] = [['company_payment', 'Comment te payer', 'Facultatif : Wave, Orange Money, banque'], ['invoice_footer', 'Mot de fin', 'Merci pour votre confiance.']];
const CHAMPS = [...COORDONNEES, ...LEGAL, ...BAS];
const LONGS = ['company_name', 'company_address', 'company_payment', 'invoice_footer'];
const COULEURS = ['#184572', '#1b6b45', '#8a2432', '#7a4a12', '#4b2e83', '#2b2f36'];
const CLES = [...CHAMPS.map((c) => c[0]), 'company_logo', 'invoice_template', 'invoice_color'];
const jours = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const EXEMPLE: Facture = {
  numero: '', date: jours(0), echeance: jours(30), client: { nom: 'Votre client', tel: '' },
  lignes: [{ nom: 'Premier produit', detail: 'Lot A-01', qte: '50 cartons', pu: 24000, total: 1200000 }, { nom: 'Deuxième produit', qte: '10 cartons', pu: 15000, total: 150000 }], paiements: [], total: 1350000, paye: 0,
};

export interface Fiche { id: string; code: string; profile: Record<string, string>; is_default: boolean; active: boolean; ready: boolean }

/** Les fiches des sociétés, avec logo et coordonnées. Réservé à la direction. */
export function useFiches(on: boolean) {
  const [fiches, setFiches] = useState<Fiche[]>([]);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const { data, error: e } = await supabase.from('companies').select('id,code,profile,is_default,active,ready').order('is_default', { ascending: false }).order('code');
    setError(e?.message ?? null); if (!e) setFiches((data ?? []) as Fiche[]);
  }, []);
  useEffect(() => { if (on) void reload(); }, [on, reload]);
  return { fiches, error, reload };
}
const MANQUE: [string, string][] = [['company_name', 'la raison sociale'], ['company_address', 'l’adresse'], ['company_ninea', 'le NINEA'], ['company_rccm', 'le RCCM']];
const liste = (x: string[]) => (x.length > 1 ? `${x.slice(0, -1).join(', ')} et ${x.at(-1)}` : x[0] ?? '');
/** Ce qui empêche une société de facturer, en clair. Rien pour celle par défaut. */
export const manqueA = (f: { is_default?: boolean; ready?: boolean } | undefined, v: Record<string, string>) =>
  f?.is_default ? '' : liste(MANQUE.filter(([k]) => !(v[k] ?? '').trim()).map((x) => x[1]));
export const Logo = ({ profile, code }: { profile: Record<string, string>; code: string }) => {
  const src = versEntreprise(profile).logo;
  return <span className="rg-logo">{src ? <img src={src} alt="" /> : <b className="text-caption">{code.slice(0, 2)}</b>}</span>;
};

/** Un texte long se lit en entier : la case grandit avec lui. */
function Long({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (x: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const t = ref.current; if (t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; } }, [value]);
  return <textarea ref={ref} rows={1} value={value} placeholder={placeholder} onChange={(x) => onChange(x.target.value)} />;
}

/** La page d'une société : son logo, ses coordonnées, sa facture. Le bouton n'arrive que si quelque chose a changé. */
export function PageSociete({ fiche, retirees, onSaved }: { fiche?: Fiche; retirees: Fiche[]; onSaved: (msg: string) => void }) {
  const [code, setCode] = useState(fiche?.code ?? '');
  const [v, setV] = useState<Record<string, string>>(() => ({ ...(fiche ? {} : { invoice_footer: 'Merci pour votre confiance.' }), ...fiche?.profile }));
  const first = fiche?.profile ?? {};
  const [duLogo, setDuLogo] = useState<string[]>(first.company_logo && first.invoice_color?.includes(',') ? [first.invoice_color] : []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const e = useMemo(() => versEntreprise(v), [v]);
  const set = (k: string, x: string) => setV({ ...v, [k]: x });
  const logo = async (f?: File) => {
    if (!f) return; setBusy(true); setError(null);
    try { const r = await preparerLogo(f), c = r.couleurs.join(','); setDuLogo(c ? [c] : []); setV({ ...v, company_logo: r.valeur, ...(c ? { invoice_color: c, invoice_template: v.invoice_template || 'moderne' } : {}) }); }
    catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  const nom = code.trim().toUpperCase();
  const save = async (active = true) => {
    setBusy(true); setError(null);
    try {
      const change = active ? Object.fromEntries(CLES.map((k) => [k, (v[k] ?? '').trim()]).filter(([k, x]) => x !== (first[k] ?? ''))) : {};
      await rpc('save_company', { p_id: fiche?.id ?? null, p_code: nom, p_profile: change, p_active: active });
      oublier(); oublierSocietes(); onSaved(active ? `${nom} enregistrée. Les factures déjà faites gardent leurs coordonnées.` : `${nom} retirée. Ses factures restent dans l’historique.`);
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  const remettre = async (r: Fiche) => {
    setBusy(true); setError(null);
    try { await rpc('save_company', { p_id: r.id, p_code: null, p_profile: {}, p_active: true }); oublierSocietes(); onSaved(`${r.code} est de retour.`); }
    catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  const exemple = { ...EXEMPLE, numero: `${!fiche || fiche.is_default ? (fiche ? 'FAC' : nom || 'BOXUS') : nom}-${new Date().getFullYear()}-00001` };
  const absent = manqueA(fiche, v), color = v.invoice_color || COULEURS[0], modele = v.invoice_template || 'classique';
  const change = !fiche || nom !== fiche.code || CLES.some((k) => (v[k] ?? '').trim() !== (first[k] ?? ''));
  const champs = (l: Champ[]) => <div className="rg-carte">{l.map(([k, label, ph, clavier]) => <label key={k} className="rg-champ"><span>{label}</span>{LONGS.includes(k)
    ? <Long value={v[k] ?? ''} placeholder={ph} onChange={(x) => set(k, k === 'company_name' ? x.replace(/\n/g, ' ') : x)} />
    : <input value={v[k] ?? ''} placeholder={ph} inputMode={clavier} autoCapitalize={clavier === 'email' ? 'off' : undefined} onChange={(x) => set(k, x.target.value)} />}</label>)}</div>;
  const court = <label className="rg-champ"><span>Nom court, sur les boutons et les numéros de facture</span><input value={code} placeholder="Par exemple BOXUS" maxLength={10} autoCapitalize="characters" onChange={(x) => setCode(x.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></label>;
  return (
    <>
      <div className="rg-carte"><div className="rg-tete">
        <button type="button" className="image" onClick={() => file.current?.click()} disabled={busy} aria-label={e.logo ? 'Changer le logo' : 'Ajouter le logo'}>{e.logo ? <img src={e.logo} alt="Logo" /> : <ImagePlus size={28} />}</button>
        <div className="min-w-0 flex-1"><h3>{nom || 'Nouvelle'}</h3>
          <p className={absent && fiche ? 'alerte' : undefined}>{!fiche ? 'Remplis ce que tu as, le reste peut attendre.' : absent ? `Pour facturer, il manque ${absent}.` : 'Prête à facturer'}</p>
          <button type="button" className="lien" onClick={() => file.current?.click()} disabled={busy}>{busy ? 'Un instant…' : e.logo ? 'Changer le logo' : 'Ajouter le logo'}</button>
          {e.logo && <button type="button" className="lien" onClick={() => { setDuLogo([]); setV({ ...v, company_logo: '' }); }}>Retirer</button>}</div>
        <input ref={file} hidden type="file" accept="image/*" onChange={(x) => { const f = x.target.files?.[0]; x.target.value = ''; void logo(f); }} /></div>
        {!fiche && court}</div>
      <h3 className="rg-titre">Coordonnées</h3>{champs(COORDONNEES)}
      <h3 className="rg-titre">Numéros officiels</h3>{champs(LEGAL)}
      <h3 className="rg-titre">Factures</h3>
      {champs(BAS)}
      <div className="rg-carte">
        <details className="rg-plie"><summary><span>Modèle et couleur<small>{MODELES.find((m) => m.value === modele)?.label}</small></span><ChevronRight size={19} aria-hidden="true" /></summary>
          <div className="space-y-4">
            <div role="group" aria-label="Modèle de facture" className="modeles-grille">{MODELES.map((m) => <button key={m.value} type="button" aria-pressed={modele === m.value} onClick={() => set('invoice_template', m.value)}>
              <span className="vue"><Papier page={dessiner(e, exemple, m.value)[0]} className={m.value === 'ticket' ? 'ticket' : undefined} /></span><b>{m.label}</b><small>{m.sub}</small></button>)}</div>
            <div role="group" aria-label="Couleur" className="flex flex-wrap gap-2">{[...duLogo, ...COULEURS].map((c, i) => { const [a, b] = c.split(','); return <button key={c + i} type="button" aria-pressed={color === c} aria-label={i < duLogo.length ? 'Couleurs du logo' : `Couleur ${i - duLogo.length + 1}`} onClick={() => set('invoice_color', c)}
              className={cx('w-11 h-11 rounded-full border-4', color === c ? 'border-brand' : 'border-surface-subtle')} style={{ background: b ? `linear-gradient(135deg, ${a} 50%, ${b} 50%)` : a }} />; })}</div>
          </div></details>
        {fiche && <details className="rg-plie"><summary><span>Nom court{fiche.is_default ? '' : ' et retrait'}<small>{fiche.code}</small></span><ChevronRight size={19} aria-hidden="true" /></summary>
          <div className="bord">{court}{!fiche.is_default && <button type="button" disabled={busy} onClick={() => void save(false)} className="rg-danger">Retirer {fiche.code} de l’app</button>}</div></details>}
      </div>
      <p className="rg-aide">Un champ vide n’apparaît pas sur la facture. Les factures déjà faites gardent leurs coordonnées : seul ce qui leur manquait s’y ajoute.</p>
      {!fiche && retirees.map((r) => <Button type="button" variant="ghost" key={r.id} disabled={busy} onClick={() => void remettre(r)} className="w-full">Remettre {r.code}</Button>)}
      <ErrorNote error={error} />
      {change && <div className="rg-barre"><Button className="w-full" disabled={busy || nom.length < 2 || !(v.company_name ?? '').trim()} onClick={() => void save()}>{busy ? 'Un instant…' : 'Enregistrer'}</Button></div>}
    </>
  );
}
