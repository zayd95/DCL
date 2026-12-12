import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  Package,
  Settings,
  ChartNoAxesCombined,
} from 'lucide-react';
import { Pilot } from '../pilot/Pilot';
import { canSeeFinance, rpc, type Profile } from '../supabase';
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
  showPilot,
  settings,
}: {
  finance: boolean;
  showPilot: () => void;
  settings: () => void;
}) {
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
  const primary = !day
    ? '—'
    : finance
      ? format(day.payments_xof)
      : String(day.receptions_count);
  const secondary = !day
    ? '—'
    : finance
      ? format(day.sales_xof)
      : day.sales_count;
  return (
    <>
      <header className="today-between">
        <div className="today-brand">
          <Package size={29} strokeWidth={1.9} aria-hidden="true" />
          <div>
            <h1>Depotek</h1>
            <time dateTime={date}>
              {new Date(date + 'T12:00Z').toLocaleDateString('fr-FR', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                timeZone: 'Africa/Dakar',
              })}
            </time>
          </div>
        </div>
        {finance && (
          <button className="today-pilot" onClick={showPilot}>
            <ChartNoAxesCombined size={17} />
            Pilotage
          </button>
        )}
        <button aria-label="Réglages" onClick={settings}>
          <Settings size={22} strokeWidth={1.8} />
        </button>
      </header>
      <section className="today-summary">
        {failed ? (
          <button onClick={() => refresh(retry + 1)}>
            Chiffres indisponibles · Réessayer
          </button>
        ) : (
          <div className="today-values">
            <span>
              {finance ? 'Encaissé aujourd’hui' : 'Réceptions du jour'}
            </span>
            <strong className={primary.length > 13 ? 'long-amount' : ''}>
              {primary}
            </strong>
            <div>
              {finance ? 'Ventes' : 'Factures de vente'} <b>{secondary}</b>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

export function Home({
  profile,
  onCount,
  count,
  onOpenSettings,
  active,
  homeTap,
}: {
  profile: Profile;
  onCount: (n: number) => void;
  count: number;
  onOpenSettings: () => void;
  active: boolean;
  homeTap: number;
}) {
  const [view, set] = useState<'today' | 'chat' | 'pilot'>('today');
  const finance = canSeeFinance(profile.role) && profile.active !== false;
  const home = view === 'today' || (!finance && view === 'pilot');
  useEffect(() => {
    set('today');
  }, [homeTap]);
  return (
    <div className="h-full flex flex-col">
      <div hidden={!home} className="today h-full overflow-y-auto">
        {active && home && (
          <Today
            finance={finance}
            showPilot={() => set('pilot')}
            settings={onOpenSettings}
          />
        )}
        <Inbox
          profile={profile}
          onCount={onCount}
          assistant={() => set('chat')}
        />
      </div>
      {!home && (
        <>
          <div className="today-back">
            <button onClick={() => set('today')}>
              <ChevronLeft size={21} />
              Accueil
            </button>
            <b>{view === 'chat' ? 'Assistant' : 'Pilotage'}</b>
          </div>
          {view === 'chat' ? (
            <div className="flex-1 min-h-0">
              <Assistant profile={profile} openTasks={count} />
            </div>
          ) : (
            finance && (
              <div className="flex-1 overflow-y-auto px-4 pt-2 pb-28">
                <Pilot key={profile.id} profile={profile} />
              </div>
            )
          )}
        </>
      )}
    </div>
  );
}
