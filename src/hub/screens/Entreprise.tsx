import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { rpc, supabase } from '../supabase';
import { Button, ErrorNote, Field, Input } from '../ui';
import { cx } from '../cx';
import { oublier, preparerLogo, versEntreprise } from '../facture/entreprise';
import { dessiner, MODELES, type Facture } from '../facture/modeles';
import { Papier } from '../facture/Papier';
import '../facture/facture.css';

const CHAMPS: [string, string, string, string?][] = [
  ['company_name', 'Raison sociale', 'OURY DIALLO SARL'], ['company_address', 'Adresse', 'Immeuble, rue, ville'],
  ['company_phone', 'Téléphone', '33 000 00 00', 'tel'], ['company_email', 'Email', 'contact@entreprise.sn', 'email'],
  ['company_rccm', 'RCCM', 'SN DKR …'], ['company_ninea', 'NINEA', ''], ['company_capital', 'Capital social (facultatif)', ''],
  ['company_payment', 'Comment vous payer (facultatif)', 'Wave, Orange Money ou compte bancaire'], ['invoice_footer', 'Mot de fin', 'Merci pour votre confiance.'],
];
const LONGS = ['company_address', 'company_payment'];
const COULEURS = ['#184572', '#1b6b45', '#8a2432', '#7a4a12', '#4b2e83', '#2b2f36'];
const CLES = [...CHAMPS.map((c) => c[0]), 'company_logo', 'invoice_template', 'invoice_color'];
const jours = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const EXEMPLE: Facture = {
  numero: 'FAC-0000-00001', date: jours(0), echeance: jours(30), client: { nom: 'Votre client', tel: '' },
  lignes: [{ nom: 'Premier produit', detail: 'Lot A-01', qte: '50 cartons', pu: 24000, total: 1200000 }, { nom: 'Deuxième produit', qte: '10 cartons', pu: 15000, total: 150000 }], paiements: [], total: 1350000, paye: 0,
};

/** Tout ce qui figure sur une facture, réglé une fois : logo, coordonnées, modèle, couleur. */
export function Entreprise({ onSaved }: { onSaved: () => void }) {
  const [v, setV] = useState<Record<string, string> | null>(null);
  const [first, setFirst] = useState<Record<string, string>>({});
  const [duLogo, setDuLogo] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { supabase.from('app_settings').select('key,value').in('key', CLES).then(({ data, error: e }) => {
    if (e) { setError(e.message); return; } const r = Object.fromEntries((data ?? []).map((x: { key: string; value: string }) => [x.key, x.value])); setV(r); setFirst(r);
    if (r.company_logo && r.invoice_color?.includes(',')) setDuLogo([r.invoice_color]);
  }); }, []);
  const e = useMemo(() => versEntreprise(v ?? {}), [v]);
  if (!v) return <><ErrorNote error={error} /><p className="text-caption text-text-muted">{error ? '' : 'Chargement…'}</p></>;
  const set = (k: string, x: string) => setV({ ...v, [k]: x });
  const logo = async (f?: File) => {
    if (!f) return; setBusy(true); setError(null);
    try { const r = await preparerLogo(f), c = r.couleurs.join(','); setDuLogo(c ? [c] : []); setV({ ...v, company_logo: r.valeur, ...(c ? { invoice_color: c, invoice_template: v.invoice_template || 'moderne' } : {}) }); }
    catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true); setError(null);
    try { for (const k of CLES) if ((v[k] ?? '').trim() !== (first[k] ?? '')) await rpc('set_setting', { p_key: k, p_value: (v[k] ?? '').trim() }); oublier(); onSaved(); }
    catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  const color = v.invoice_color || COULEURS[0], modele = v.invoice_template || 'classique';
  return (
    <div className="space-y-4">
      <p className="text-caption text-text-secondary">Réglé une fois, repris sur chaque facture. Un champ vide n’apparaît pas.</p>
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
          <span className="vue"><Papier page={dessiner(e, EXEMPLE, m.value)[0]} className={m.value === 'ticket' ? 'ticket' : undefined} /></span><b>{m.label}</b><small>{m.sub}</small></button>)}</div>
      </div>
      <div role="group" aria-label="Couleur">
        <p className="text-caption font-semibold text-text-secondary mb-2">Couleur</p>
        <div className="flex flex-wrap gap-2">{[...duLogo, ...COULEURS].map((c, i) => { const [a, b] = c.split(','); return <button key={c + i} type="button" aria-pressed={color === c} aria-label={i < duLogo.length ? 'Couleurs du logo' : `Couleur ${i - duLogo.length + 1}`} onClick={() => set('invoice_color', c)}
          className={cx('w-11 h-11 rounded-full border-4', color === c ? 'border-brand' : 'border-surface-subtle')} style={{ background: b ? `linear-gradient(135deg, ${a} 50%, ${b} 50%)` : a }} />; })}</div>
      </div>
      <ErrorNote error={error} />
      <Button className="w-full" disabled={busy || !(v.company_name ?? '').trim()} onClick={save}>{busy ? 'Un instant…' : 'Enregistrer'}</Button>
    </div>
  );
}
