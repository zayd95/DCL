import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Plus, Trash2 } from 'lucide-react';
import { rpc, supabase } from '../supabase';
import { Button, ErrorNote, Field, Input } from '../ui';
import { cx } from '../cx';
import { oublier, preparerLogo, versEntreprise } from '../facture/entreprise';
import { dessiner, MODELES, type Facture } from '../facture/modeles';
import { Papier } from '../facture/Papier';
import { oublierSocietes } from '../facture/societes';
import '../facture/facture.css';

const CHAMPS: [string, string, string, string?][] = [
  ['company_name', 'Raison sociale', 'Nom complet de la société'], ['company_address', 'Adresse', 'Immeuble, rue, ville'],
  ['company_phone', 'Téléphone', '33 000 00 00', 'tel'], ['company_email', 'Email', 'contact@entreprise.sn', 'email'],
  ['company_rccm', 'RCCM', 'SN DKR …'], ['company_ninea', 'NINEA', ''], ['company_capital', 'Capital social (facultatif)', ''],
  ['company_payment', 'Comment vous payer (facultatif)', 'Wave, Orange Money ou compte bancaire'], ['invoice_footer', 'Mot de fin', 'Merci pour votre confiance.'],
];
const LONGS = ['company_address', 'company_payment'];
const COULEURS = ['#184572', '#1b6b45', '#8a2432', '#7a4a12', '#4b2e83', '#2b2f36'];
const CLES = [...CHAMPS.map((c) => c[0]), 'company_logo', 'invoice_template', 'invoice_color'];
const jours = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const EXEMPLE: Facture = {
  numero: '', date: jours(0), echeance: jours(30), client: { nom: 'Votre client', tel: '' },
  lignes: [{ nom: 'Premier produit', detail: 'Lot A-01', qte: '50 cartons', pu: 24000, total: 1200000 }, { nom: 'Deuxième produit', qte: '10 cartons', pu: 15000, total: 150000 }], paiements: [], total: 1350000, paye: 0,
};

interface Fiche { id: string; code: string; profile: Record<string, string>; is_default: boolean; active: boolean; ready: boolean }

/** Une société : le formulaire seul. Plusieurs : on touche celle à régler. */
export function Entreprise({ onSaved }: { onSaved: (msg: string) => void }) {
  const [liste, setListe] = useState<Fiche[] | null>(null);
  const [choix, setChoix] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { supabase.from('companies').select('id,code,profile,is_default,active,ready').order('is_default', { ascending: false }).order('code').then(({ data, error: e }) => {
    if (e) return setError(e.message);
    const l = (data ?? []) as Fiche[]; setListe(l);
    // Un profil à compléter s'ouvre en premier : c'est pour lui qu'on vient d'une vente
    setChoix((l.find((x) => x.active && !x.ready && !x.is_default) ?? l[0])?.id ?? 'nouvelle');
  }); }, []);
  if (!liste || !choix) return <><ErrorNote error={error} /><p className="text-caption text-text-muted">{error ? '' : 'Chargement…'}</p></>;
  const actives = liste.filter((x) => x.active), retirees = liste.filter((x) => !x.active);
  return (
    <div className="space-y-4">
      <div className="choix-societe"><p>Chaque société a son logo, ses coordonnées et ses numéros de facture.</p>
        <div role="group" aria-label="Société à régler">
          {actives.map((x) => <button type="button" key={x.id} aria-pressed={choix === x.id} onClick={() => setChoix(x.id)}>{x.code}{!x.ready && !x.is_default && <small style={choix === x.id ? { color: 'inherit' } : undefined}>À compléter</small>}</button>)}
          <button type="button" aria-pressed={choix === 'nouvelle'} onClick={() => setChoix('nouvelle')}><Plus size={16} className="inline -mt-0.5" aria-hidden="true" /> Ajouter</button>
        </div></div>
      <Profil key={choix} fiche={liste.find((x) => x.id === choix)} retirees={retirees} onSaved={onSaved} />
    </div>
  );
}

/** Tout ce qui figure sur une facture, réglé une fois : logo, coordonnées, modèle, couleur. */
function Profil({ fiche, retirees, onSaved }: { fiche?: Fiche; retirees: Fiche[]; onSaved: (msg: string) => void }) {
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
  const absent = [['company_name', 'la raison sociale'], ['company_address', 'l’adresse'], ['company_ninea', 'le NINEA'], ['company_rccm', 'le RCCM']].filter(([k]) => !(v[k] ?? '').trim()).map((x) => x[1]);
  const color = v.invoice_color || COULEURS[0], modele = v.invoice_template || 'classique';
  return (
    <div className="space-y-4">
      <Field label="Nom court, sur les boutons et les numéros de facture"><Input value={code} placeholder="BOXUS" maxLength={10} autoCapitalize="characters" onChange={(x) => setCode(x.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></Field>
      <p className="text-caption text-text-secondary">Un champ vide n’apparaît pas. Les factures déjà faites gardent leurs coordonnées : seul ce qui leur manquait s’y ajoute.</p>
      <div className="flex items-center gap-3 rounded-2xl bg-surface-subtle p-3">
        <button type="button" onClick={() => file.current?.click()} disabled={busy} aria-label={e.logo ? 'Changer le logo' : 'Ajouter le logo'} className="w-24 h-24 shrink-0 rounded-xl bg-white border border-border-default flex items-center justify-center overflow-hidden">
          {e.logo ? <img src={e.logo} alt="Logo" className="max-w-full max-h-full object-contain p-1" /> : <ImagePlus size={26} className="text-brand" />}
        </button>
        <div className="flex-1 min-w-0">
          <button type="button" onClick={() => file.current?.click()} disabled={busy} className="min-h-11 text-body font-semibold text-brand">{busy ? 'Préparation…' : e.logo ? 'Changer le logo' : 'Ajouter votre logo'}</button>
          <p className="text-caption text-text-muted">PNG, JPG ou SVG. Les couleurs de la facture suivent le logo.</p>
        </div>
        {e.logo && <button type="button" aria-label="Retirer le logo" onClick={() => { setDuLogo([]); setV({ ...v, company_logo: '' }); }} className="min-h-11 min-w-11 flex items-center justify-center text-text-muted"><Trash2 size={18} /></button>}
        <input ref={file} hidden type="file" accept="image/*" onChange={(x) => { const f = x.target.files?.[0]; x.target.value = ''; void logo(f); }} />
      </div>
      {CHAMPS.map(([k, label, ph, mode]) => <Field key={k} label={label}>{LONGS.includes(k)
        ? <textarea rows={2} value={v[k] ?? ''} placeholder={ph} onChange={(x) => set(k, x.target.value)} className="w-full rounded-xl border border-border-strong bg-surface-card px-3 py-3 text-body text-text-primary" />
        : <Input value={v[k] ?? ''} placeholder={ph} inputMode={mode as 'tel' | 'email' | undefined} autoCapitalize={mode === 'email' ? 'off' : undefined} onChange={(x) => set(k, x.target.value)} />}</Field>)}
      <div role="group" aria-label="Modèle de facture">
        <p className="text-caption font-semibold text-text-secondary mb-2">Modèle de facture</p>
        <div className="modeles-grille">{MODELES.map((m) => <button key={m.value} type="button" aria-pressed={modele === m.value} onClick={() => set('invoice_template', m.value)}>
          <span className="vue"><Papier page={dessiner(e, exemple, m.value)[0]} className={m.value === 'ticket' ? 'ticket' : undefined} /></span><b>{m.label}</b><small>{m.sub}</small></button>)}</div>
      </div>
      <div role="group" aria-label="Couleur">
        <p className="text-caption font-semibold text-text-secondary mb-2">Couleur</p>
        <div className="flex flex-wrap gap-2">{[...duLogo, ...COULEURS].map((c, i) => { const [a, b] = c.split(','); return <button key={c + i} type="button" aria-pressed={color === c} aria-label={i < duLogo.length ? 'Couleurs du logo' : `Couleur ${i - duLogo.length + 1}`} onClick={() => set('invoice_color', c)}
          className={cx('w-11 h-11 rounded-full border-4', color === c ? 'border-brand' : 'border-surface-subtle')} style={{ background: b ? `linear-gradient(135deg, ${a} 50%, ${b} 50%)` : a }} />; })}</div>
      </div>
      <ErrorNote error={error} />
      {!fiche?.is_default && absent.length > 0 && absent.length < 4 && <p className="text-caption text-text-secondary">Pour facturer au nom de {nom || 'cette société'}, il manque encore {absent.length > 1 ? absent.slice(0, -1).join(', ') + ' et ' + absent.at(-1) : absent[0]}. Tu peux déjà enregistrer.</p>}
      <Button className="w-full" disabled={busy || nom.length < 2 || !(v.company_name ?? '').trim()} onClick={() => void save()}>{busy ? 'Un instant…' : 'Enregistrer'}</Button>
      {fiche && !fiche.is_default && <button type="button" disabled={busy} onClick={() => void save(false)} className="w-full min-h-11 text-caption font-semibold text-status-danger">Retirer {fiche.code}</button>}
      {!fiche && retirees.map((r) => <button type="button" key={r.id} disabled={busy} onClick={() => void remettre(r)} className="w-full min-h-11 text-caption font-semibold text-brand">Remettre {r.code}</button>)}
    </div>
  );
}
