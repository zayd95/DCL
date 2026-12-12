import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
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
}: {
  finance: boolean;
  showPilot: () => void;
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
  return (
    <section className="today-summary">
      <div className="today-between">
        <span>
          {new Date(date + 'T12:00Z').toLocaleDateString('fr-FR', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            timeZone: 'Africa/Dakar',
          })}
        </span>
        {finance && (
          <button onClick={showPilot}>
            <ChartNoAxesCombined size={16} />
            Pilotage
            <ChevronRight size={15} />
          </button>
        )}
      </div>
      {failed ? (
        <button onClick={() => refresh(retry + 1)}>
          Chiffres indisponibles · Réessayer
        </button>
      ) : (
        <div className="today-values">
          <div>
            {finance ? 'Encaissé' : 'Réceptions'}
            <strong>
              {!day
                ? '—'
                : finance
                  ? format(day.payments_xof)
                  : day.receptions_count}
            </strong>
          </div>
          <div>
            {finance ? 'Ventes' : 'Factures de vente'}
            <strong>
              {!day ? '—' : finance ? format(day.sales_xof) : day.sales_count}
            </strong>
          </div>
        </div>
      )}
    </section>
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
        <header className="today-between">
          <h1>Aujourd’hui</h1>
          <button aria-label="Réglages" onClick={onOpenSettings}>
            <Settings size={21} />
          </button>
        </header>
        {active && home && (
          <Today finance={finance} showPilot={() => set('pilot')} />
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
