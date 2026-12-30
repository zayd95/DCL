import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Building2, ChevronDown, ChevronRight, Plus, Settings2 } from 'lucide-react';
import { Alerts, Depot, Cold, Parcel, Clients, Access, type HubIcon } from '../icons';
import { supabase, rpc, type Profile, type Role, canManage, canSeeFinance } from '../supabase';
import { Screen, Sheet, Button, ErrorNote, Avatar, fcfa, shortDate } from '../ui';
import type { SettingsPanel } from '../nav';
import { cx } from '../cx';
import { NotificationSettings } from './Notifications';
import { Logo, manqueA, PageSociete, useFiches } from './Entreprise';
import { Champ, Choix } from './champs';
import { CocherSocietes, useSocietes } from '../facture/societes';
import { CATEGORIES, RoomFiche, RoomForm, useRooms, type Room } from './Rooms';
import { setFullView, useFullView } from '../prefs';

type Panel = SettingsPanel | null;
type Edit = { kind: 'depot' | 'product' | 'client'; id?: string } | null;

interface Depot { id: string; code: string; name: string; type: string; address: string | null; active: boolean }
interface Product {
  id: string; sku: string; name: string; category: string; unit_type: string; unit_weight_kg: number | null;
  default_price_xof: number | null; min_stock: number; lead_time_days: number; active: boolean; company_ids?: string[];
}
interface Client {
  id: string; name: string; phone: string | null; type: string; credit_limit_xof: number; payment_terms_days: number; active: boolean; companies?: string[];
}

const ROLE_LABEL: Record<string, string> = { magasinier: 'Magasinier', manager: 'Manager', cfo: 'Finance', admin: 'Admin' };
const ROLE_HELP: Record<string, string> = {
  magasinier: 'Réceptions, ventes, transferts, rangement. Pas de montants.',
  manager: 'Tout le stock, ventes, inventaires, dérogations, prix.',
  cfo: 'Factures, créances, encaissements, clients.',
  admin: 'Tout, plus l’équipe et les réglages.',
};
interface Member {
  id: string; full_name: string; role: Role; active: boolean; avatar_url: string | null; depot: string | null;
  email: string | null; last_sign_in_at: string | null; last_seen_at: string | null; created_at: string; provider: string | null; companies?: string[] | null;
}
const ago = (d?: string | null) => {
  if (!d) return 'jamais';
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  return m < 2 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `le ${shortDate(d)}`;
};
const CLIENT_TYPES = [['grossiste', 'Grossiste'], ['detaillant', 'Détaillant'], ['restaurant', 'Restaurant'], ['supermarche', 'Supermarché'],
  ['locataire_froid', 'Locataire de chambre'], ['autre', 'Autre']].map(([value, label]) => ({ value, label }));
const UNITES = [['carton', 'Carton'], ['kg', 'Kilo'], ['sac', 'Sac'], ['piece', 'Pièce'], ['tonne', 'Tonne']].map(([value, label]) => ({ value, label }));
const DEPOT_TYPES = [{ value: 'frozen', label: 'Congelé' }, { value: 'chilled', label: 'Frais' }, { value: 'dry', label: 'Sec' }, { value: 'mixed', label: 'Mixte' }];

interface Ligne { icon?: HubIcon; avant?: React.ReactNode; title: React.ReactNode; sub?: React.ReactNode; alerte?: boolean; muted?: boolean; className?: string }
const Mots = ({ icon: Icon, avant, title, sub, alerte }: Ligne) => <>{avant ?? (Icon && <span className="rg-icone"><Icon size={20} /></span>)}
  <span className="mots"><b>{title}</b>{sub && <small className={alerte ? 'alerte' : undefined}>{sub}</small>}</span></>;
/** Une ligne qui mène à une longue liste. */
const Row = ({ onClick, ...l }: Ligne & { onClick: () => void }) => (
  <button type="button" onClick={onClick} className={cx('rg-ligne', l.muted && 'eteint', l.className)}><Mots {...l} /><ChevronRight size={19} aria-hidden="true" /></button>
);
/**
 * Une ligne qui s'ouvre sur place, sous elle. `garde` : ce qui a été écrit reste si on referme sans enregistrer.
 * `liste` : elle s'ouvre sur d'autres lignes et non sur un formulaire.
 */
function Pli({ ouvert, onToggle, garde, liste, children, ...l }: Ligne & { ouvert: boolean; onToggle: () => void; garde?: boolean; liste?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [vu, setVu] = useState(ouvert);
  useEffect(() => {
    if (!ouvert) return;
    setVu(true);
    // La liste ne saute pas : on ne remonte que ce qui s'ouvre trop bas, ou déjà passé au-dessus
    const t = window.setTimeout(() => {
      const e = ref.current, b = e?.getBoundingClientRect();
      if (e && b && (b.top < 50 || (b.top > window.innerHeight * 0.52 && b.bottom > window.innerHeight))) e.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 30);
    return () => window.clearTimeout(t);
  }, [ouvert]);
  return (
    <div ref={ref} className={cx('rg-pli', ouvert && 'ouvert')}>
      <button type="button" aria-expanded={ouvert} onClick={onToggle} className={cx('rg-ligne', l.muted && 'eteint', l.className)}><Mots {...l} /><ChevronDown size={19} aria-hidden="true" /></button>
      {(ouvert || (garde && vu)) && <div hidden={!ouvert} className={liste ? 'rg-sous' : 'rg-dedans'}>{children}</div>}
    </div>
  );
}
const PLUS = <span className="rg-icone"><Plus size={20} /></span>;

export function Settings({ profile, onSignOut, onProfileChange, onStartDemo, initialPanel }: {
  profile: Profile; onSignOut: () => void; onProfileChange: () => void; onStartDemo?: () => void;
  initialPanel?: { p?: SettingsPanel; n: number };
}) {
  const manage = canManage(profile.role);
  const finance = canSeeFinance(profile.role);
  const label = (role: string) => profile.direction && role === 'admin' ? 'Super Admin' : profile.direction && role === 'manager' ? 'CEO' : ROLE_LABEL[role];
  const admin = profile.role === 'admin';
  const [panel, setPanel] = useState<Panel>(null);
  const [edit, setEdit] = useState<Edit>(null);
  const [v, setV] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const { rooms, reload: reloadRooms } = useRooms();
  const [depots, setDepots] = useState<Depot[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [team, setTeam] = useState<Member[]>([]);
  const firmes = useSocietes();
  const { fiches, error: ficheError, reload: reloadFiches } = useFiches(admin);
  // La ligne ouverte dans une liste : une seule à la fois
  const [ligne, setLigne] = useState<string | null>(null);
  const [sur, setSur] = useState(false);
  const [me, setMe] = useState({ name: profile.full_name ?? '', phone: profile.phone ?? '' });
  useEffect(() => { if (!done) return; const t = window.setTimeout(() => setDone(null), 5000); return () => window.clearTimeout(t); }, [done]);
  const [demoInstalled, setDemoInstalled] = useState(false);
  const full = useFullView();
  const [errors, setErrors] = useState<{ id: number; at: string; place: string; message: string }[] | null>(null);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  useEffect(() => {
    if (panel !== 'suivi') return;
    supabase.from('app_errors').select('id,at,place,message').order('at', { ascending: false }).limit(10).then(({ data }) => setErrors(data ?? []));
    supabase.from('app_settings').select('value').eq('key', 'last_backup_at').maybeSingle().then(({ data }) => setLastBackup(data?.value ?? null));
  }, [panel]);
  const downloadBackup = async () => {
    setBusy(true); setError(null);
    try {
      const file = new File([JSON.stringify(await rpc('backup_snapshot', {}))], `depotek-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
      // Sur iPhone : feuille de partage (Fichiers, iCloud, WhatsApp…) ; ailleurs : téléchargement
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else {
        const url = URL.createObjectURL(file);
        Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
        window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      }
    } catch (e) { if ((e as Error).name !== 'AbortError') setError((e as Error).message); } finally { setBusy(false); }
  };

  const refresh = async () => {
    const [d, p, c] = await Promise.all([
      supabase.from('depots').select('id,code,name,type,address,active').order('active', { ascending: false }).order('code'),
      supabase.from('products').select('id,sku,name,category,unit_type,unit_weight_kg,default_price_xof,min_stock,lead_time_days,active,company_ids')
        .order('active', { ascending: false }).order('name'),
      supabase.from('v_clients').select('id,name,phone,type,credit_limit_xof,payment_terms_days,active,companies').order('active', { ascending: false }).order('name'),
    ]);
    setDepots((d.data ?? []) as Depot[]);
    setProducts((p.data ?? []) as Product[]);
    setClients((c.data ?? []) as Client[]);
    rpc<Member[]>('team', {}).then(setTeam).catch(() => undefined);
    if (admin) rpc<{ installed: boolean }>('demo_status', {}).then((r) => setDemoInstalled(r.installed)).catch(() => undefined);
    reloadRooms(); if (admin) void reloadFiches();
  };
  useEffect(() => { refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (initialPanel?.p) setPanel(initialPanel.p === 'rooms' ? 'depots' : initialPanel.p === 'demo' ? 'suivi' : initialPanel.p); }, [initialPanel?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const num = (s?: string) => (s === undefined || s === '' ? null : Number(String(s).replace(',', '.').replace(/\s/g, '')));
  const str = (x: unknown) => (x == null ? '' : String(x));
  const activeDepots = depots.filter((d) => d.active);

  // Ce qui était écrit à l'ouverture : « Enregistrer » n'apparaît que si quelque chose a changé
  const [avant, setAvant] = useState('');
  const openEdit = (e: Edit) => {
    const pose = (w: Record<string, string>, codes: string[] = []) => { setV(w); setSiennes(codes); setAvant(JSON.stringify([w, codes])); };
    setError(null); setEdit(e); pose({});
    if (!e?.id) return;
    if (e.kind === 'depot') { const d = depots.find((x) => x.id === e.id)!; pose({ code: d.code, name: d.name, type: d.type, address: str(d.address) }); }
    if (e.kind === 'product') {
      const p = products.find((x) => x.id === e.id)!;
      pose({ sku: p.sku, name: p.name, category: p.category, unit: p.unit_type, weight: str(p.unit_weight_kg), price: str(p.default_price_xof),
        min: str(p.min_stock), lead: str(p.lead_time_days) }, firmes.filter((f) => p.company_ids?.includes(f.id!)).map((f) => f.code));
    }
    if (e.kind === 'client') {
      const c = clients.find((x) => x.id === e.id)!;
      pose({ name: c.name, phone: str(c.phone), type: c.type, limit: str(c.credit_limit_xof), terms: str(c.payment_terms_days) }, c.companies ?? []);
    }
  };

  const save = async () => {
    if (!edit) return;
    setBusy(true); setError(null);
    try {
      if (edit.kind === 'depot') {
        const row = { code: v.code.trim().toUpperCase(), name: v.name.trim(), type: v.type || 'frozen', address: v.address || null };
        const { error } = edit.id ? await supabase.from('depots').update(row).eq('id', edit.id) : await supabase.from('depots').insert(row);
        if (error) throw error;
        setDone(edit.id ? `Entrepôt ${row.name} modifié.` : `Entrepôt ${row.name} ajouté.`);
      } else if (edit.kind === 'product') {
        const row = {
          sku: v.sku.trim().toUpperCase(), name: v.name.trim(), category: v.category || 'viande', unit_type: v.unit || 'carton',
          unit_weight_kg: num(v.weight), default_price_xof: num(v.price), min_stock: num(v.min) ?? 0, lead_time_days: num(v.lead) ?? 45, ...liens,
        };
        const { error } = edit.id ? await supabase.from('products').update(row).eq('id', edit.id) : await supabase.from('products').insert(row);
        if (error) throw error;
        setDone(edit.id ? `Produit ${row.name} modifié.` : `Produit ${row.name} ajouté.`);
      } else if (edit.kind === 'client') {
        if (edit.id) {
          const { error } = await supabase.from('clients').update({
            name: v.name.trim(), phone: v.phone || null, type: v.type || 'grossiste',
            credit_limit_xof: num(v.limit) ?? 0, payment_terms_days: num(v.terms) ?? 0, ...liens,
          }).eq('id', edit.id);
          if (error) throw error;
        } else {
          const r = await rpc<{ client_id: string }>('create_client', { p_name: v.name, p_phone: v.phone, p_type: v.type || 'grossiste',
            p_credit_limit_xof: num(v.limit) ?? 0, p_payment_terms_days: num(v.terms) ?? 0 });
          if (siennes.length) { const { error } = await supabase.from('clients').update(liens).eq('id', r.client_id); if (error) throw error; }
        }
        setDone(edit.id ? `Client ${v.name} modifié.` : `Client ${v.name} ajouté.`);
      }
      setEdit(null);
      refresh();
    } catch (e) {
      const m = (e as Error).message;
      setError(m.includes('duplicate') ? 'Ce code ou ce nom existe déjà.' : m);
    } finally {
      setBusy(false);
    }
  };

  // Archiver = masquer des listes de saisie ; l'historique (factures, mouvements) reste intact
  const toggleActive = async (table: 'depots' | 'products' | 'clients', id: string, active: boolean) => {
    setBusy(true); setError(null);
    const { error } = await supabase.from(table).update({ active }).eq('id', id);
    setBusy(false);
    if (error) { setError(error.message); return; }
    setEdit(null); setDone(active ? 'Réactivé.' : 'Archivé : il n’apparaît plus dans les listes de saisie.'); refresh();
  };

  const setMember = async (id: string, patch: { role?: string; active?: boolean; depot?: string }) => {
    setBusy(true); setError(null);
    try {
      await rpc('admin_set_user', { p_user: id, p_role: patch.role ?? null, p_active: patch.active ?? null, p_depot: patch.depot ?? null });
      refresh();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  const setSocietes = async (id: string, codes: string[]) => {
    setBusy(true); setError(null);
    try { await rpc('set_member_companies', { p_user: id, p_codes: codes }); refresh(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  // Sociétés d'un produit ou d'un client : cochées par la direction, complétées par chaque réception et chaque vente
  const [siennes, setSiennes] = useState<string[]>([]);
  const liens: Record<string, unknown> = admin && firmes.length > 1 ? { company_ids: firmes.filter((f) => siennes.includes(f.code)).map((f) => f.id) } : {};

  const saveMe = async () => {
    setBusy(true); setError(null);
    const { error } = await supabase.from('profiles').update({ full_name: me.name.trim(), phone: me.phone || null }).eq('id', profile.id);
    setBusy(false);
    if (error) { setError(error.message); return; }
    setPanel(null); setDone('Profil mis à jour.'); onProfileChange();
  };

  const change = !edit?.id || JSON.stringify([v, siennes]) !== avant;
  const pied = (table: 'depots' | 'products' | 'clients', quoi: string, pret: boolean) => <>
    <ErrorNote error={error} />
    {edit?.id && current && <Button variant="ghost" className="w-full" disabled={busy} onClick={() => toggleActive(table, edit.id!, !current.active)}>
      {current.active ? `Archiver ${quoi}` : `Réactiver ${quoi}`}</Button>}
    {change && <div className="rg-barre"><Button className="w-full" disabled={busy || !pret} onClick={save}>{edit?.id ? 'Enregistrer' : 'Ajouter'}</Button></div>}
  </>;

  const pending = team.filter((t) => !t.active);
  const mine = team.find((t) => t.id === profile.id);
  const current = edit?.id ? (edit.kind === 'depot' ? depots : edit.kind === 'product' ? products : clients).find((x) => x.id === edit.id) : undefined;
  const activeMembers = team.filter((t) => t.active).length;
  const actives = fiches.filter((f) => f.active);
  const n = (x: number, mot: string) => `${x} ${mot}${x > 1 ? 's' : ''}`;
  const bascule = (p: Panel) => { setError(null); setEdit(null); setLigne(null); setSur(false); setPanel(panel === p ? null : p); };
  const pli = (cle: string) => ({ ouvert: ligne === cle, onToggle: () => { openEdit(null); setSur(false); setLigne(ligne === cle ? null : cle); } });
  /** Une ligne qui s'ouvre sur son formulaire. */
  const fiche = (kind: 'depot' | 'product' | 'client', id?: string) => ({ ouvert: edit?.kind === kind && edit.id === id,
    onToggle: () => { setLigne(null); openEdit(edit?.kind === kind && edit.id === id ? null : { kind, id }); } });
  // On vient d'une vente bloquée : la société qui reste à compléter s'ouvre
  useEffect(() => {
    if (initialPanel?.p !== 'company' || !fiches.length) return;
    const f = actives.find((x) => !x.ready && !x.is_default) ?? actives[0];
    if (f) setLigne(`s${f.id}`);
  }, [initialPanel?.n, fiches.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const societesDe = (titre: string) => admin && firmes.length > 1 && <div className="rg-carte rg-coches"><CocherSocietes titre={titre} value={siennes} onChange={setSiennes} disabled={busy} /></div>;
  const formDepot = <>
    <div className="rg-carte">
      <Champ nom="Nom" value={v.name ?? ''} onChange={set('name')} placeholder="Entrepôt Almadies" />
      <Champ nom="Adresse ou quartier" value={v.address ?? ''} onChange={set('address')} placeholder="Almadies, Sodida…" />
      <Choix nom="Type" options={DEPOT_TYPES} value={v.type || 'frozen'} onChange={set('type')} />
      <Champ nom="Code court" value={v.code ?? ''} onChange={set('code')} placeholder="ALM" />
    </div>
    {pied('depots', 'l’entrepôt', !!v.code && !!v.name)}
  </>;
  const formProduit = <>
    <div className="rg-carte">
      <Champ nom="Nom" value={v.name ?? ''} onChange={set('name')} placeholder="Foie de bœuf 20 kg" />
      <Champ nom="Prix de vente (FCFA)" inputMode="numeric" value={v.price ?? ''} onChange={set('price')} placeholder="À définir" />
      <Choix nom="Se vend par" options={UNITES} value={v.unit || 'carton'} onChange={set('unit')} />
      {!edit?.id && <Champ nom="Référence" value={v.sku ?? ''} onChange={set('sku')} placeholder="BOE-FOI-20" />}
    </div>
    {societesDe('Qui vend ce produit ? Son équipe le verra.')}
    <div className="rg-carte"><details className="rg-plie"><summary><span>Plus de détails<small>{edit?.id && 'Référence, '}{edit?.id ? 'catégorie' : 'Catégorie'}, poids, alerte de stock, délai</small></span><ChevronDown size={19} aria-hidden="true" /></summary>
      <div className="bord">
        {edit?.id && <Champ nom="Référence" value={v.sku ?? ''} onChange={set('sku')} placeholder="BOE-FOI-20" />}
        <Choix nom="Catégorie" options={CATEGORIES.map((x) => ({ value: x, label: x.charAt(0).toUpperCase() + x.slice(1) }))} value={v.category || 'viande'} onChange={set('category')} />
        <Champ nom="Poids d’une unité (kg)" inputMode="decimal" value={v.weight ?? ''} onChange={set('weight')} placeholder="Facultatif" />
        <Champ nom="M’alerter quand il en reste moins de" inputMode="decimal" value={v.min ?? ''} onChange={set('min')} placeholder="0" />
        <Champ nom="Délai de livraison (jours)" inputMode="numeric" value={v.lead ?? ''} onChange={set('lead')} placeholder="45" />
      </div>
    </details></div>
    {pied('products', 'le produit', !!v.sku && !!v.name)}
  </>;
  const formClient = <>
    <div className="rg-carte">
      <Champ nom="Nom" value={v.name ?? ''} onChange={set('name')} placeholder="Nom du client" />
      <Champ nom="Téléphone" inputMode="tel" value={v.phone ?? ''} onChange={set('phone')} placeholder="77 000 00 00" />
      <Choix nom="Type" options={CLIENT_TYPES} value={v.type || 'grossiste'} onChange={set('type')} />
      <Champ nom="Limite de crédit (FCFA)" inputMode="numeric" value={v.limit ?? ''} onChange={set('limit')} placeholder="0 : pas de crédit" />
      <Champ nom="Délai pour payer (jours)" inputMode="numeric" value={v.terms ?? ''} onChange={set('terms')} placeholder="0" />
    </div>
    {societesDe('Client de quelle société ? Son équipe le verra.')}
    {pied('clients', 'le client', !!v.name)}
  </>;
  const personne = (u: Member) => <>
    <div className="rg-carte">
      {!profile.direction && <Choix nom="Rôle" options={Object.entries(ROLE_LABEL).map(([value, l]) => ({ value, label: l }))} value={u.role} disabled={busy} onChange={(e) => setMember(u.id, { role: e.target.value })} />}
      <Choix nom="Entrepôt" options={[{ value: '', label: u.depot ?? 'Choisir…' }, ...activeDepots.filter((d) => d.name !== u.depot).map((d) => ({ value: d.id, label: d.name }))]}
        value="" disabled={busy} onChange={(e) => e.target.value && setMember(u.id, { depot: e.target.value })} />
      {firmes.length > 1 && u.role !== 'admin' && <div className="rg-coches"><CocherSocietes titre={u.companies?.length ? 'Travaille chez' : 'Ne voit rien tant qu’aucune société n’est cochée'} value={u.companies ?? []} onChange={(c) => void setSocietes(u.id, c)} disabled={busy} /></div>}
      <dl className="rg-faits">
        {u.email && <div><dt>Email</dt><dd>{u.email}</dd></div>}
        <div><dt>Connexion</dt><dd>{u.provider === 'google' ? 'Avec Google' : 'Par email'}</dd></div>
        <div><dt>Dernière visite</dt><dd>{ago(u.last_seen_at ?? u.last_sign_in_at)}</dd></div>
      </dl>
      {!sur && <button type="button" className="rg-danger" disabled={busy} onClick={() => setSur(true)}>Retirer l’accès</button>}
    </div>
    <ErrorNote error={error} />
    {sur && <><p className="rg-aide">{u.full_name || 'Cette personne'} ne pourra plus ouvrir l’app. Tu pourras valider son compte à nouveau.</p>
      <Button variant="danger" className="w-full" disabled={busy} onClick={() => { void setMember(u.id, { active: false }); setLigne(null); setSur(false); }}>Oui, retirer l’accès</Button></>}
  </>;
  const attente = (u: Member) => (
    <div key={u.id} className="rg-dedans">
      <div className="flex items-center gap-3">
        <Avatar name={u.full_name} url={u.avatar_url} size={44} />
        <div className="min-w-0"><p className="text-body font-semibold break-words">{u.full_name || 'Sans nom'}</p>
          <p className="rg-aide !p-0 break-words">{u.email}, demandé {ago(u.created_at)}</p></div>
      </div>
      <p className="rg-aide !p-0">À valider. Son rôle :</p>
      <div className="flex gap-2">
        {(profile.direction ? ['magasinier', 'cfo', ...(u.role === 'manager' ? ['manager'] : [])] : ['magasinier', 'manager', 'cfo']).map((r) => (
          <Button key={r} type="button" disabled={busy} onClick={() => setMember(u.id, { role: r, active: true })} className="flex-1 !px-2">{profile.direction && r === 'manager' ? 'CEO' : ROLE_LABEL[r]}</Button>
        ))}
      </div>
      <p className="rg-aide !p-0">Un magasinier reçoit, range et vend sans voir les coûts. Finance s’occupe des factures, des créances et de la caisse.</p>
    </div>
  );
  return (
    <Screen title="Réglages">
      {done && <button type="button" role="status" className="rg-fait" onClick={() => setDone(null)}>{done}</button>}
      {activeDepots.length === 0 && manage && <p className="rg-aide">Pour démarrer : tes entrepôts, leurs chambres, tes produits, puis tes clients.</p>}

      {/* ── Mon profil ── */}
      <div className="rg-carte">
        <Pli ouvert={panel === 'profile'} onToggle={() => { setMe({ name: profile.full_name ?? '', phone: profile.phone ?? '' }); bascule('profile'); }} className="rg-moi"
          avant={<span><Avatar name={profile.full_name} url={profile.avatar_url} size={48} /></span>}
          title={profile.full_name || profile.email} sub={`${label(profile.role)}${mine?.depot ? `, ${mine.depot}` : ''}`}>
          <div className="rg-carte">
            <Champ nom="Nom" value={me.name} onChange={(e) => setMe({ ...me, name: e.target.value })} />
            <Champ nom="Téléphone" inputMode="tel" value={me.phone} placeholder="77 000 00 00" onChange={(e) => setMe({ ...me, phone: e.target.value })} />
            <dl className="rg-faits">
              <div><dt>Email</dt><dd>{profile.email}</dd></div>
              <div><dt>Connexion</dt><dd>{mine?.provider === 'google' ? 'Avec Google' : 'Par email'}</dd></div>
              {mine?.last_sign_in_at && <div><dt>Dernière connexion</dt><dd>{ago(mine.last_sign_in_at)}</dd></div>}
              {mine?.depot && <div><dt>Entrepôt</dt><dd>{mine.depot}</dd></div>}
            </dl>
          </div>
          <p className="rg-aide">{label(profile.role)} : {ROLE_HELP[profile.role].charAt(0).toLowerCase() + ROLE_HELP[profile.role].slice(1)}{profile.role !== 'admin' && ' C’est la direction qui choisit ton rôle.'}</p>
          <ErrorNote error={error} />
          {(me.name.trim() !== (profile.full_name ?? '') || me.phone !== (profile.phone ?? '')) &&
            <div className="rg-barre"><Button className="w-full" disabled={busy || !me.name.trim()} onClick={saveMe}>Enregistrer</Button></div>}
        </Pli>
      </div>

      <div className="rg-carte rg-liste">
        {/* ── Sociétés ── */}
        {admin && <Pli liste garde avant={<span className="rg-icone"><Building2 size={20} /></span>} title="Sociétés" sub={actives.map((f) => f.code).join(', ') || 'Aucune'} ouvert={panel === 'company'} onToggle={() => bascule('company')}>
          {ficheError && <div className="rg-dedans"><ErrorNote error={ficheError} /></div>}
          {actives.map((f) => { const m = manqueA(f, f.profile); return (
            <Pli key={f.id} garde {...pli(`s${f.id}`)} avant={<Logo profile={f.profile} code={f.code} />} title={f.code} alerte={!!m} sub={m ? 'Fiche à compléter' : f.profile.company_name}>
              <PageSociete key={JSON.stringify(f.profile)} fiche={f} retirees={[]} onSaved={(msg) => { setLigne(null); setDone(msg); refresh(); }} />
            </Pli>); })}
          <Pli {...pli('s+')} avant={PLUS} title="Ajouter une société">
            <PageSociete retirees={fiches.filter((f) => !f.active)} onSaved={(msg) => { setLigne(null); setDone(msg); refresh(); }} />
          </Pli>
        </Pli>}
        {/* ── Longues listes : une page ── */}
        {manage && <Row icon={Parcel} title="Produits" sub={n(products.filter((p) => p.active).length, 'produit')} onClick={() => bascule('products')} />}
        {finance && <Row icon={Clients} title="Clients" sub={n(clients.filter((c) => c.active).length, 'client')} onClick={() => bascule('clients')} />}
        {/* ── Équipe ── */}
        <Pli liste icon={Access} title="Équipe" alerte={pending.length > 0} sub={pending.length ? `${n(pending.length, 'compte')} à valider` : n(activeMembers, 'personne')} ouvert={panel === 'team'} onToggle={() => bascule('team')}>
          {admin && pending.map(attente)}
          {team.filter((u) => u.active).map((u) => {
            const l = { avant: <span><Avatar name={u.full_name} url={u.avatar_url} size={38} /></span>, title: `${u.full_name || 'Sans nom'}${u.id === profile.id ? ' (toi)' : ''}`,
              sub: `${label(u.role)}${firmes.length > 1 && admin ? (u.role === 'admin' ? ', toutes les sociétés' : u.companies?.length ? ` chez ${u.companies.join(', ').replace(/, ([^,]*)$/, ' et $1')}` : ', aucune société') : ''}` };
            return admin && u.id !== profile.id ? <Pli key={u.id} {...l} {...pli(`m${u.id}`)}>{personne(u)}</Pli> : <div key={u.id} className="rg-ligne"><Mots {...l} /></div>;
          })}
          <p className="rg-aide rg-note">{admin ? 'Pour ajouter quelqu’un, demande-lui de créer son compte sur l’app. Sa demande arrive ici et personne n’entre sans ton accord.' : 'Les nouveaux comptes sont validés par la direction.'}</p>
        </Pli>
        {/* ── Entrepôts et chambres ── */}
        {manage && <Pli liste icon={Depot} title="Entrepôts et chambres" sub={`${n(activeDepots.length, 'entrepôt')}, ${n(rooms.length, 'chambre')}`} ouvert={panel === 'depots'} onToggle={() => bascule('depots')}>
          {depots.map((d) => (
            <React.Fragment key={d.id}>
              <Pli {...fiche('depot', d.id)} muted={!d.active} icon={Depot} title={`${d.name}${d.active ? '' : ' (archivé)'}`} sub={d.address}>{formDepot}</Pli>
              {rooms.filter((r) => r.depot_id === d.id).map((r) => (
                <Pli key={r.room_id} {...pli(`r${r.room_id}`)} className="rg-retrait" icon={r.kind === 'dry' ? Parcel : Cold} title={r.room_name}
                  sub={`${r.status === 'louee' ? `Louée à ${r.tenant}` : r.status === 'libre' ? 'Vide' : `Remplie à ${Math.round(Number(r.fill_pct ?? 0))} %`}, ${r.capacity_tonnes != null ? `${r.capacity_tonnes} tonnes` : `${r.capacity_cartons} cartons`}`}>
                  <Chambre room={r} finance={finance} manage={manage} onChanged={() => { setLigne(null); setDone('Chambre mise à jour.'); refresh(); }} />
                </Pli>
              ))}
            </React.Fragment>
          ))}
          {activeDepots.length > 0 && <Pli {...pli('r+')} avant={PLUS} title="Ajouter une chambre"><RoomForm depots={activeDepots} onDone={(m) => { setLigne(null); setDone(m); refresh(); }} /></Pli>}
          <Pli {...fiche('depot')} avant={PLUS} title="Ajouter un entrepôt">{formDepot}</Pli>
        </Pli>}
        <Pli icon={Alerts} title="Notifications" sub={`Sur ton téléphone${profile.telegram_chat_id ? ' et Telegram' : ''}`} ouvert={panel === 'notifications'} onToggle={() => bascule('notifications')}>
          <NotificationSettings profile={profile} onChange={onProfileChange} />
        </Pli>
        {/* Only show the shortcut to the ODS owner. ODS authorizes every inbox request independently. */}
        {full && profile.active && profile.role === 'admin' && profile.id === '9a781a1e-c5cc-43ed-bbaa-a09e5bdc6628' && (
          <a href="https://oury-diallo-sarl.habzayy.chatgpt.site/inbox" target="_blank" rel="noopener noreferrer"
            aria-label="Espace client ODS, ouvrir les demandes dans un nouvel onglet" className="rg-ligne">
            <span className="rg-icone"><Clients size={20} /></span>
            <span className="mots"><b>Espace client</b><small>Les demandes du site ODS</small></span>
            <ArrowUpRight size={19} aria-hidden="true" />
          </a>
        )}
        {/* ── Ce qu'on touche rarement ── */}
        {admin && <Pli avant={<span className="rg-icone"><Settings2 size={20} /></span>} title="Plus de réglages" sub="Copie des données, affichage" ouvert={panel === 'suivi'} onToggle={() => bascule('suivi')}>
          <div className="rg-carte">
            <div className="p-4 space-y-3"><p className="font-semibold">Copie de tes données</p>
              <p className="rg-aide !p-0">{lastBackup ? <>Dernière copie automatique {ago(lastBackup)}. </> : 'La première copie automatique se fait demain à 7 h. '}Tout est copié chaque matin et gardé 14 jours. Garde aussi une copie chez toi, une fois par semaine.</p>
              <Button className="w-full" disabled={busy} onClick={downloadBackup}>{busy ? 'Préparation…' : 'Garder une copie maintenant'}</Button></div>
            <label className="rg-interrupteur">
              <span><b>Tout afficher</b><small>Montre aussi Pilotage, commerciaux, locations, études Excel et démo.</small></span>
              <input type="checkbox" checked={full} onChange={(e) => setFullView(e.target.checked)} />
            </label>
            {!!onStartDemo && (full || demoInstalled) && <details className="rg-plie"><summary><span>Démo en direct<small>{demoInstalled ? 'Installée : relancer ou supprimer' : 'Une journée type jouée en direct'}</small></span><ChevronDown size={19} aria-hidden="true" /></summary>
              <div className="space-y-3">
                <p className="rg-aide !p-0">DEPOTEK joue une journée type avec ses vraies règles : conteneur reçu, vente FEFO, vente à perte et dépassement de crédit bloqués, encaissement Wave, perte, chambre qui se remplit, location d’une chambre entière.</p>
                <p className="rg-aide !p-0">Tout est marqué « démo » et se supprime en un geste, sans toucher à tes vraies données ni à la numérotation des factures.</p>
                <Button className="w-full" onClick={() => { setPanel(null); onStartDemo?.(); }}>Lancer la démo en direct</Button>
                {demoInstalled && (
                  <Button variant="ghost" className="w-full" disabled={busy} onClick={async () => {
                    setBusy(true); setError(null);
                    try { await rpc('demo_purge', {}); setDemoInstalled(false); setPanel(null); setDone('Données de démo supprimées.'); refresh(); }
                    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
                  }}>Supprimer les données de démo</Button>
                )}
              </div></details>}
            <details className="rg-plie"><summary><span>Erreurs récentes<small>{!errors ? '…' : errors.length ? n(errors.length, 'erreur') : 'Aucune'}</small></span><ChevronDown size={19} aria-hidden="true" /></summary>
              {!!errors?.length && <div className="bord">{errors.map((e) => <div key={e.id} className="px-4 py-3"><p className="text-caption break-words">{e.message}</p><p className="rg-aide !p-0">{e.place}, {ago(e.at)}</p></div>)}</div>}
            </details>
          </div>
          <ErrorNote error={error} />
        </Pli>}
      </div>
      <button type="button" className="rg-sortie" onClick={onSignOut}>Se déconnecter</button>

      {/* ── Produits ── */}
      <Sheet full open={panel === 'products'} title="Produits" onClose={() => bascule(null)}>
        <div className="rg-carte rg-liste">
          <Pli {...fiche('product')} avant={PLUS} title="Ajouter un produit">{formProduit}</Pli>
          {products.map((p) => (
            <Pli key={p.id} {...fiche('product', p.id)} muted={!p.active} title={`${p.name}${p.active ? '' : ' (archivé)'}`} sub={p.default_price_xof ? fcfa(p.default_price_xof) : 'Prix à définir'}>{formProduit}</Pli>
          ))}
        </div>
      </Sheet>

      {/* ── Clients ── */}
      <Sheet full open={panel === 'clients'} title="Clients" onClose={() => bascule(null)}>
        <div className="rg-carte rg-liste">
          <Pli {...fiche('client')} avant={PLUS} title="Ajouter un client">{formClient}</Pli>
          {clients.map((c) => (
            <Pli key={c.id} {...fiche('client', c.id)} muted={!c.active} title={`${c.name}${c.active ? '' : ' (archivé)'}`}
              sub={`${CLIENT_TYPES.find((t) => t.value === c.type)?.label ?? c.type}, ${c.credit_limit_xof ? `crédit ${fcfa(c.credit_limit_xof)}` : 'sans crédit'}`}>{formClient}</Pli>
          ))}
        </div>
      </Sheet>
    </Screen>
  );
}

/** Une chambre sous sa ligne : son contenu et ses actions, puis sa modification à la même place. */
function Chambre(p: { room: Room; finance: boolean; manage: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  return <RoomFiche {...p} editing={editing} setEditing={setEditing} />;
}
