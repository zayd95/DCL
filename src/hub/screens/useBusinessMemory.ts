import { useEffect, useRef, useState } from 'react';
import { createStore, get, update } from 'idb-keyval';
import { applyMemory, day, upcoming, type Journal, type Command, type Memo } from '../brain/businessMemory';

let store: ReturnType<typeof createStore> | undefined;
const db = () => (store ??= createStore('depotek-oury-notes-v1', 'journal'));
const unavailable = 'Mémoire de ce navigateur indisponible. Modification non confirmée.';
export function useBusinessMemory(scope: string, enabled: boolean, active: boolean) {
  const key = enabled
    ? JSON.stringify([
        scope,
        new URLSearchParams(location.search).has('simulation') ? 'simulation' : 'fixture',
      ])
    : '';
  const [snapshot, set] = useState<{ key: string; items: Memo[] }>({ key: '', items: [] });
  const [today, tick] = useState(day());
  const bus = useRef<BroadcastChannel | undefined>(undefined);
  const refresh = useRef(() => {});
  useEffect(() => {
    if (!key || !active) return;
    let version = 0;
    const load = () => {
      const v = ++version;
      tick(day());
      void get<Journal>(key, db())
        .then((data) => {
          if (version === v) set({ key, items: data?.items ?? [] });
        })
        .catch(() => {
          if (version === v) set({ key, items: [] });
        });
    };
    refresh.current = load;
    load();
    try {
      const channel = new BroadcastChannel('oury-notes-refresh');
      bus.current = channel;
      channel.onmessage = load;
    } catch {
      /* Visibility and timer also refresh the tab. */
    }
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, 30000);
    document.addEventListener('visibilitychange', load);
    return () => {
      version++;
      refresh.current = () => {};
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
      bus.current?.close();
      bus.current = undefined;
    };
  }, [key, active]);

  async function run(cmd: Command) {
    if (!key || !active) return 'Mémoire de direction indisponible pour ce rôle.';
    try {
      let answer = '';
      if (cmd.kind === 'list' || cmd.kind === 'help') {
        const state = await get<Journal>(key, db());
        return applyMemory(state ?? { next: 1, items: [] }, cmd);
      }
      // One IndexedDB read/write transaction serializes simultaneous tab updates.
      await update<Journal>(
        key,
        (state) => {
          const journal = state ?? { next: 1, items: [] };
          answer = applyMemory(journal, cmd);
          return journal;
        },
        db(),
      );
      refresh.current();
      bus.current?.postMessage('refresh');
      return answer;
    } catch {
      return unavailable;
    }
  }
  const items = key && key === snapshot.key ? snapshot.items : [];
  const pending = upcoming(items);
  return { run, items, pending, due: pending.filter((m) => m.due! <= today) };
}
