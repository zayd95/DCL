import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { Avatar, Screen } from '../ui';
import { canSeeFinance, type Profile } from '../supabase';
import { Pilot } from '../pilot/Pilot';
import { Assistant } from './Assistant';
import { Inbox } from './Inbox';
import { useFullView } from '../prefs';
import './today.css';

export type Layer = 'main' | 'inbox' | 'pilot';

export function Home({
  profile,
  layer,
  show,
  active,
  chat,
  count,
  onCount,
  onOpenSettings,
  focus,
  children,
}: {
  profile: Profile;
  layer: Layer;
  show: (v: Layer) => void;
  active: boolean;
  chat: boolean;
  count: number;
  onCount: (n: number) => void;
  onOpenSettings: () => void;
  focus?: { id?: string; n: number };
  children: React.ReactNode;
}) {
  const finance = canSeeFinance(profile.role);
  const full = useFullView();
  const main = layer === 'main';
  const [direct, setDirect] = React.useState(() => new URLSearchParams(location.search).has('oury'));
  const tasks = layer === 'inbox' || (layer === 'pilot' && !finance);
  return (
    <div className="oury-workspace">
      <header className="oury-bar">
        {main ? (
          <button onClick={onOpenSettings} aria-label="Réglages du compte">
            <Avatar name={profile.full_name} url={profile.avatar_url} size={38} />
          </button>
        ) : (
          <button className="oury-back" onClick={() => show(tasks ? 'main' : 'inbox')}>
            <ChevronLeft size={19} />
            {tasks ? 'Retour' : 'À traiter'}
          </button>
        )}
        <b>
          <i aria-hidden="true" />
          OURY
        </b>
        {main ? (
          <button className="oury-tasks" onClick={() => show('inbox')}>
            À traiter{count > 0 && <span>{count > 99 ? '99+' : count}</span>}
          </button>
        ) : tasks && finance && full ? (
          <button className="oury-tasks" onClick={() => show('pilot')}>
            Pilotage
          </button>
        ) : null}
      </header>
      <div hidden={!main || !chat} className="oury-home workspace-pane">
        <Assistant
          profile={profile}
          active={active && main && chat}
          direct={direct}
          onExit={() => setDirect(false)}
        />
      </div>
      <div hidden={!main || chat} className="workspace-pane">
        {children}
      </div>
      <div hidden={!tasks} className="workspace-pane">
        <Inbox focus={focus} visible={tasks} closed={main} profile={profile} onCount={onCount} />
      </div>
      {layer === 'pilot' && finance && (
        <div className="workspace-pane">
          <Screen title="Pilotage">
            <Pilot profile={profile} />
          </Screen>
        </div>
      )}
    </div>
  );
}
