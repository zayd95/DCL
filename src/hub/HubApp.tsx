import type {RepPlan} from './brain/repDesk';
import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ChevronLeft, X, Play, Settings2, Wallet, Monitor } from 'lucide-react';
import { HomeMark, Parcel, Ledger, Transfer } from './icons';
import { DEMO_STEPS } from './demo';
import { NavContext, type OpForm, type PendingOp, type SettingsPanel } from './nav';
import { Avatar } from './ui';
import { supabase, rpc, type Profile, canSeeFinance } from './supabase';
import { cx as cn } from './cx';
import { Login } from './screens/Login';
import { Home, type Layer } from './screens/Home';
import { Stock } from './screens/Stock';
import { Receivables } from './screens/Receivables';
import { Operations } from './screens/Operations';
import { Settings } from './screens/Settings';
import './theme.css';
import './office/office.css';
import { CashDesk } from './office/CashDesk';
import { Enseigne } from './facture/societes';
import { Guard, reportError, watchErrors } from './report';

type Tab = 'accueil' | 'stock' | 'operations' | 'creances' | 'caisse';
const OFFICE_QUERY = '(min-width: 1024px)';

export default function HubApp() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [tab, setTab] = useState<Tab>('accueil');
  const [desktop, setDesktop] = useState(() => window.matchMedia(OFFICE_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(OFFICE_QUERY);
    const update = () => { setDesktop(query.matches); if (!query.matches) setTab(t => t === 'caisse' ? 'accueil' : t); };
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const [layer, showLayer] = useState<Layer>('main');
  const [openTasks, setOpenTasks] = useState(0);
  const [focus, setFocus] = useState<{ id?: string; n: number }>({ n: 0 });
  const openInbox = (id?: string) => { setSettingsOpen(false); setFocus({ id, n: Date.now() }); showLayer('inbox'); };
  useEffect(watchErrors, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPanel, setSettingsPanel] = useState<{ p?: SettingsPanel; n: number }>({ n: 0 });
  const openSettings = (p?: SettingsPanel) => { setSettingsPanel({ p, n: Date.now() }); setSettingsOpen(true); };
  const [commercial,selectCommercial]=useState<RepPlan>();
  const openCommercial=(plan:RepPlan)=>{
    showLayer('main');setSettingsOpen(false);setTab('creances');selectCommercial(plan);
  };
  const [pendingOp, setPendingOp] = useState<PendingOp | null>(null);
  const openOp = (form: OpForm, preset: Record<string, string> = {}) => {
    showLayer('main'); setSettingsOpen(false); setTab('operations'); setPendingOp({ form, preset, n: Date.now() });
  };
  const [demo, setDemo] = useState<{ step: number; text: string; ok: boolean; done: boolean } | null>(null);
  const demoStop = React.useRef(false);

  const runDemo = async () => {
    showLayer('main');
    demoStop.current = false;
    setSettingsOpen(false);
    for (let i = 0; i < DEMO_STEPS.length; i++) {
      if (demoStop.current) break;
      const st = DEMO_STEPS[i];
      setTab(st.tab);
      setDemo({ step: i, text: 'En cours…', ok: true, done: false });
      let text: string; let ok = true;
      try { text = await st.run(); } catch (e) { text = (e as Error).message; ok = false; }
      if (demoStop.current) break;
      setDemo({ step: i, text, ok, done: i === DEMO_STEPS.length - 1 });
      if (!ok && i === 0) return;
      if (i < DEMO_STEPS.length - 1) await new Promise((r) => setTimeout(r, 5500));
    }
  };

  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setTab('accueil');selectCommercial(undefined);setPendingOp(null);setSettingsOpen(false);setOpenTasks(0);showLayer('main');
  }, [session?.user.id]);

  useEffect(() => {
    if (!session) { setProfile(null); return; }
    setLoadError(null);
    let cancelled=false;
    supabase.from('profiles').select('*').eq('id', session.user.id).single()
      .then(async ({ data, error }) => {
        const direction = data?.active ? await rpc<Profile['direction']>('direction_mode', {}).catch(()=>null) : null;
        if(cancelled) return;
        if (error || !data) { setLoadError(error?.message || 'Profil introuvable'); reportError('profil', error); }
        else { setProfile({...data, direction} as Profile); if ((data as Profile).active) rpc('touch_last_seen', {}).catch(() => undefined); }
      });
    return ()=>{cancelled=true};
  }, [session, retry]);

  const reloadProfile = () => setRetry((n) => n + 1);

  const signOut = async () => {
    try { localStorage.removeItem('depotek.assistant.history'); if (profile) localStorage.removeItem('depotek.assistant.history.' + profile.id); } catch { /* ignore */ }
    await supabase.auth.signOut();
  };

  if (session && !profile && loadError) {
    return (
      <div className="hub-shell hub-gate min-h-screen flex flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-body text-text-secondary">Connexion au serveur impossible. Vérifiez votre réseau.</p>
        <p className="text-caption text-text-muted">{loadError}</p>
        <button onClick={() => setRetry((n) => n + 1)} className="bg-brand text-white rounded-xl px-6 py-3 font-bold">Réessayer</button>
        <button onClick={signOut} className="text-caption text-text-muted underline">Se déconnecter</button>
      </div>
    );
  }
  if (session === undefined || (session && profile?.id !== session.user.id)) {
    return <div className="hub-shell hub-gate min-h-screen flex items-center justify-center text-text-muted text-body">Chargement…</div>;
  }
  if (!session || !profile) return <Login />;

  // Compte créé (email ou Google) mais pas encore validé par un administrateur
  if (!profile.active) {
    return (
      <div className="hub-shell hub-gate min-h-screen flex flex-col items-center justify-center gap-4 p-8 text-center bg-surface-page">
        <Avatar name={profile.full_name} url={profile.avatar_url} size={72} />
        <div>
          <p className="text-title font-bold text-text-primary">{profile.full_name || profile.email}</p>
          <p className="text-caption text-text-secondary">{profile.email}</p>
        </div>
        <p className="text-body text-text-secondary max-w-xs">
          Votre compte est en attente de validation. Un administrateur a été prévenu : il choisira votre rôle et vous donnera accès.
        </p>
        <button onClick={reloadProfile} className="bg-brand text-white rounded-xl px-6 py-3 font-bold">Vérifier à nouveau</button>
        <button onClick={signOut} className="text-caption text-text-muted underline">Se déconnecter</button>
      </div>
    );
  }

  const finance = canSeeFinance(profile.role);
  const tabs: { id: Tab; label: string; icon: React.ReactNode; show: boolean }[] = [
    { id: 'accueil', label: 'OURY', icon: <HomeMark size={23} />, show: true },
    { id: 'stock', label: 'Stock', icon: <Parcel size={23} />, show: true },
    { id: 'operations', label: 'Opérations', icon: <Transfer size={23} />, show: true },
    { id: 'creances', label: 'Créances', icon: <Ledger size={23} />, show: finance },
  ];

  const navigate = (next: Tab) => {
    showLayer('main');
    selectCommercial(undefined); setPendingOp(null); setTab(next); setSettingsOpen(false);
  };

  return (
    <NavContext.Provider value={{ openOp, openSettings, openInbox, openCommercial }}>
    <div className={cn('hub-shell hub-stage fixed inset-0 flex justify-center', desktop && 'office-shell')}>
      {desktop && <aside className="office-rail">
        <div className="office-brand"><span><Parcel size={20} /></span><div><b>Depotek</b><small><Enseigne /></small></div></div>
        <span className="office-eyebrow"><Monitor size={14} /> ESPACE DE TRAVAIL</span>
        <nav aria-label="Navigation bureau">
          {tabs.filter(t => t.show).map(t => <button key={t.id} aria-current={layer === 'main' && tab === t.id ? 'page' : undefined} onClick={() => navigate(t.id)}>
            {t.icon}<span>{t.label}</span>
          </button>)}
          {finance && <button aria-current={layer === 'main' && tab === 'caisse' ? 'page' : undefined} onClick={() => navigate('caisse')}><Wallet size={22} /><span>Contrôle de caisse</span></button>}
        </nav>
        <button className="office-settings-link" onClick={() => openSettings()}><Settings2 size={19} /><span>Réglages</span></button>
      </aside>}
      <div className={cn('relative w-full h-full overflow-hidden', desktop ? 'office-content' : 'max-w-[480px]')}>
        <Home key={profile.id} profile={profile} count={openTasks} onCount={setOpenTasks}
          focus={focus} layer={layer} show={showLayer} chat={tab === 'accueil'} active={!settingsOpen} onOpenSettings={() => openSettings()}>
          {tab === 'stock' && <Guard place="Stock"><Stock profile={profile} /></Guard>}
          {tab === 'creances' && finance && <Guard place="Créances"><Receivables profile={profile} initial={commercial} consume={()=>selectCommercial(undefined)} /></Guard>}
          {tab === 'operations' && <Guard place="Opérations"><Operations profile={profile} pending={pendingOp} /></Guard>}
          {desktop && tab === 'caisse' && finance && <CashDesk key={profile.id} />}
        </Home>
        {settingsOpen && (
          <div className="hub-settings absolute inset-0 z-[300] flex flex-col">
            <button onClick={() => setSettingsOpen(false)}
              className="hub-return flex items-center gap-0.5 text-body px-3 self-start">
              <ChevronLeft size={23} /> Retour
            </button>
            <div className="flex-1 min-h-0"><Guard place="Réglages"><Settings profile={profile} onSignOut={signOut} onProfileChange={reloadProfile} onStartDemo={runDemo} initialPanel={settingsPanel} /></Guard></div>
          </div>
        )}

        {demo && (
          <div className="absolute inset-x-3 bottom-24 z-[400] rounded-2xl bg-surface-card shadow-xl border border-border-default p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-micro font-semibold text-brand uppercase tracking-wide flex items-center gap-1">
                <Play size={12} /> Démo · étape {demo.step + 1}/{DEMO_STEPS.length}
              </p>
              <button aria-label="Fermer la démo" onClick={() => { demoStop.current = true; setDemo(null); }} className="text-text-muted"><X size={18} /></button>
            </div>
            <p className="text-body font-semibold text-text-primary mt-1">{DEMO_STEPS[demo.step].title}</p>
            <p className={cn('text-caption mt-0.5', demo.ok ? 'text-text-secondary' : 'text-status-danger')}>{demo.text}</p>
            <div className="flex gap-1 mt-3">
              {DEMO_STEPS.map((_, i) => (
                <span key={i} className={cn('h-1 flex-1 rounded-full', i <= demo.step ? 'bg-brand' : 'bg-surface-subtle')} />
              ))}
            </div>
            {demo.done && <p className="text-caption text-text-muted mt-2">Données de démo supprimables dans Réglages, Plus de réglages.</p>}
          </div>
        )}

        {!desktop && <nav aria-label="Navigation principale" className="hub-dock absolute flex items-center z-[180]">
          {tabs.filter((t) => t.show).map((t) => (
            <button key={t.id} aria-current={layer === 'main' && tab===t.id ? 'page' : undefined} onClick={() => navigate(t.id)}
              className={cn('relative flex flex-col items-center gap-1 px-1 min-w-0 flex-1', layer === 'main' && tab === t.id ? 'text-brand' : 'text-text-secondary')}>
              <span className="dock-mark">
                {t.icon}
              </span>
              <span className="text-caption font-semibold">{t.label}</span>
            </button>
          ))}
        </nav>}
      </div>
    </div>
    </NavContext.Provider>
  );
}
