import React, { useEffect, useState } from 'react';
import { ChevronLeft, Search, X } from 'lucide-react';
import { Insights, Invoice, Receive, Cash, Sales } from '../icons';
import { Avatar } from '../ui';
import { Pilot } from '../pilot/Pilot';
import { canSeeFinance, rpc, type Profile } from '../supabase';
import { flushSync } from 'react-dom';
import { Inbox } from './Inbox';
import { Assistant } from './Assistant';
import './today.css';

type Day = {
  sales_xof: number | null;
  payments_xof: number | null;
  receptions_count: number;
  sales_count: number;
};
const dateKey = () => new Date().toISOString().slice(0, 10);
const format = (x: number | null) =>
  x == null ? '—' : x.toLocaleString('fr-FR') + ' F';

function Today({
  finance,
  openJournal,
  desktop,
}: {
  finance: boolean;
  openJournal: () => void;
  desktop: boolean;
}) {
  const track = React.useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const [day, setDay] = useState<Day | null>(null);
  const [failed, fail] = useState(false);
  const [date, setDate] = useState(dateKey);
  const [retry, refresh] = useState(0);
  useEffect(() => {
    let sequence = 0;
    async function update() {
      if (document.hidden) return;
      const current = ++sequence;
      const key = dateKey();
      if (key !== date) {
        setDay(null);
        setDate(key);
        return;
      }
      try {
        const result = await rpc<Day>('operations_day', {
          p_date: key,
          p_limit: 0,
        });
        if (sequence === current) {
          setDay(result);
          fail(false);
        }
      } catch {
        if (sequence === current) {
          setPage(0);
          fail(true);
          setDay(null);
        }
      }
    }
    update();
    const timer = window.setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    return () => {
      sequence++;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [date, retry]);
  const metrics = [
    ...(finance
      ? [
          {
            label: 'Encaissé',
            value: format(day?.payments_xof ?? null),
            icon: Cash,
          },
          {
            label: 'Ventes',
            value: format(day?.sales_xof ?? null),
            icon: Sales,
          },
        ]
      : []),
    {
      label: 'Réceptions',
      value: String(day?.receptions_count ?? '—'),
      icon: Receive,
    },
    {
      label: 'Factures de vente',
      value: String(day?.sales_count ?? '—'),
      icon: Invoice,
    },
  ];
  function go(index: number) {
    const el = track.current;
    if (!el) return;
    el.scrollTo({
      left: index * el.clientWidth,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }
  if (desktop) return (
    <section aria-label="Activité du jour" className="office-day">
      <div><h2>Activité du jour</h2><button onClick={openJournal}>Ouvrir le journal</button></div>
      {failed ? <button onClick={() => refresh(retry + 1)}>Chiffres indisponibles · Réessayer</button>
        : <dl>{metrics.map(({ label, value, icon: Icon }) => <div key={label}><dt><Icon size={16} />{label === 'Encaissé' ? 'Versements saisis' : label}</dt><dd>{value}</dd></div>)}</dl>}
      <p>Tous dépôts · montants saisis dans DCL</p>
    </section>
  );
  return (
    <section
      className="today-summary"
      aria-label="Activité du jour"
      aria-roledescription="carrousel"
    >
      {failed ? (
        <button className="journal-shortcut" onClick={() => refresh(retry + 1)}>
          Chiffres indisponibles · Réessayer
        </button>
      ) : (
        <>
          <div
            className="metrics-track"
            ref={track}
            onScroll={(e) => {
              const el = e.currentTarget;
              if (el.clientWidth)
                setPage(
                  Math.max(
                    0,
                    Math.min(
                      metrics.length - 1,
                      Math.round(el.scrollLeft / el.clientWidth),
                    ),
                  ),
                );
            }}
          >
            {metrics.map(({ label, value, icon: Icon }, index) => (
              <div
                className="today-values"
                key={label}
                aria-hidden={index !== page}
              >
                <div>
                  <span>
                    <Icon size={15} />
                  </span>
                  {label} · <time dateTime={date}>Aujourd’hui</time>
                </div>
                <strong className={value.length > 13 ? 'long-amount' : ''}>
                  {value}
                </strong>
              </div>
            ))}
          </div>
          <button className="journal-shortcut" onClick={openJournal}>
            Journal du jour
          </button>
          <div
            className="metric-pager"
            role="group"
            aria-label="Indicateurs du jour"
          >
            {metrics.map(({ label }, index) => (
              <button
                key={label}
                aria-label={label}
                aria-pressed={index === page}
                onClick={() => go(index)}
              >
                <span />
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function Home({
  profile,
  desktop = false,
  onCount,
  count,
  onOpenSettings,
  active,
  homeTap,
  openJournal,
}: {
  profile: Profile;
  desktop?: boolean;
  onCount: (n: number) => void;
  count: number;
  onOpenSettings: () => void;
  active: boolean;
  homeTap: number;
  openJournal: () => void;
}) {
  const direct = new URLSearchParams(window.location.search).has('oury');
  const startVoice = React.useRef<(() => void) | null>(null);
  const [view, set] = useState<'today' | 'chat' | 'pilot'>('chat');
  const [directOpen, setDirectOpen] = useState(direct);
  const [search, setSearch] = useState('');
  const scroll = React.useRef<HTMLDivElement>(null);
  const finance = canSeeFinance(profile.role) && profile.active !== false;
  const home = view === 'today' || (!finance && view === 'pilot');
  useEffect(() => {
    if (!homeTap) return;
    setDirectOpen(false);
    set('chat');
    setSearch('');
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [homeTap]);
  return (
    <div className="h-full flex flex-col">
      <div ref={scroll} hidden={!home} className="today h-full overflow-y-auto">
        {desktop && <div className="office-home-title"><span className="office-eyebrow">OPÉRATIONS</span><h1>Préparer la journée</h1><p>Vérifier les alertes, puis ouvrir le journal pour contrôler les mouvements.</p></div>}
        <button className="back-oury" onClick={()=>set('chat')}><ChevronLeft size={18}/>OURY</button>
        <header className="today-between office-home-tools">
          <button
            aria-label="Réglages"
            className="today-profile"
            onClick={onOpenSettings}
          >
            <Avatar
              url={profile.avatar_url}
              name={profile.full_name}
              size={44}
            />
          </button>
          <div className="today-search">
            <Search size={21} strokeWidth={2.3} />
            <input
              type="search"
              placeholder="Rechercher"
              aria-label="Rechercher dans les alertes"
              maxLength={80}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') setSearch('');
              }}
            />
            {search && (
              <button
                aria-label="Effacer la recherche"
                onClick={() => setSearch('')}
              >
                <X size={17} />
              </button>
            )}
          </div>
          {finance && (
            <button
              aria-label="Pilotage"
              className="today-pilot"
              onClick={() => set('pilot')}
            >
              <Insights size={23} />
            </button>
          )}
        </header>
        <div className={desktop && !search.trim() ? "office-home-columns" : "contents"}>
        {active && home && !search.trim() && (
          <Today
            key={profile.role}
            finance={finance}
            desktop={desktop}
            openJournal={openJournal}
          />
        )}
        <Inbox
          search={search.trim()}
          profile={profile}
          onCount={onCount}
          assistant={() => {
            flushSync(() => { setDirectOpen(false); set('chat'); });
            startVoice.current?.();
          }}
        />
        </div>
      </div>
      <div className={view==='chat'?'oury-home flex flex-col h-full min-h-0':'hidden'}>
        <header className="oury-bar">
          <button onClick={onOpenSettings} aria-label="Réglages du compte"><Avatar name={profile.full_name} url={profile.avatar_url} size={38}/></button>
          <b><i aria-hidden="true"/>OURY</b>
          <button className="oury-tasks" onClick={()=>set('today')}>À traiter{count>0&&<span>{count>99?'99+':count}</span>}</button>
        </header>
        <div className="flex-1 min-h-0">
          <Assistant key={profile.id} profile={profile} startVoice={startVoice}
            active={active&&view==='chat'} direct={directOpen} onExit={()=>setDirectOpen(false)} />
        </div>
      </div>
      {view==='pilot'&&finance&&<>
        <div className="today-back"><button onClick={()=>set('today')}><ChevronLeft size={21}/>Suivi</button><b>Pilotage</b></div>
        <div className="flex-1 overflow-y-auto px-4 pt-2 pb-28">
          <Pilot key={profile.id} profile={profile} />
        </div>
      </>}
    </div>
  );
}
