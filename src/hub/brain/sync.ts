import type { SupabaseClient } from '@supabase/supabase-js';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const keys = { rep: 'oury.rep.', work: 'oury.work.1.', offer: 'oury.offer.', scenario: 'oury.scenario.' };
type Slot = keyof typeof keys;
export type Row = { slot: Slot; revision: string; payload: null | { scope: string; data: string } };
type Base = { revision: string; data: string | null };
type Remote = { read: () => Promise<Row[]>; write: (row: Row, previous?: string) => Promise<void> };

export function remoteStore(client: SupabaseClient, id: string): Remote {
  return {
    async read() {
      const { data, error } = await client
        .from('oury_memory')
        .select('slot,revision,payload')
        .eq('owner_id', id);
      if (error) throw error;
      return data as Row[];
    },
    async write(row, previous) {
      const table = client.from('oury_memory');
      const query = previous
        ? table
            .update({ revision: row.revision, payload: row.payload })
            .eq('owner_id', id)
            .eq('slot', row.slot)
            .eq('revision', previous)
        : table.insert({ ...row, owner_id: id });
      const { data, error } = await query.select('revision').single();
      if (error || !data || data.revision !== row.revision) throw Error('Synchronisation à reprendre.');
    },
  };
}
const ttl = 7 * 86400000;
function usable(slot: Slot, raw: string | null) {
  if (raw == null) return null;
  const obj = JSON.parse(raw);
  const now = Date.now();
  if (slot === 'work') {
    if (!Array.isArray(obj)) throw Error('Format de brouillon inconnu.');
    const current = obj.filter((v) => v?.at > now - ttl && v.at <= now + 60000);
    return current.length ? JSON.stringify(current) : null;
  }
  if (!Number.isSafeInteger(obj?.until) || obj.until > now + ttl + 60000)
    throw Error('Durée de conservation invalide.');
  return obj.until > now ? raw : null;
}

// Only typed drafts and the current commercial dossier. No transcript, files,
// cash count, personal notes or balances. A null payload prevents resurrection.
export function synchronizer(scope: string, db: StorageLike, remote: Remote) {
  let last = '';
  const slots = Object.keys(keys) as Slot[];
  const signature = () => JSON.stringify(slots.map((k) => db.getItem(keys[k] + scope)));
  async function sync(force = false, choice?: 'local' | 'remote') {
    if (!force && signature() === last) return [];
    const rows = await remote.read();
    const conflicts: Slot[] = [];
    for (const slot of slots) {
      const k = keys[slot] + scope;
      const raw = db.getItem(k);
      const local = usable(slot, raw);
      if (local !== raw) {
        if (local) db.setItem(k, local);
        else db.removeItem(k);
      }
      const base = JSON.parse(db.getItem(k + '.base') || 'null') as Base | null;
      const row = rows.find((r) => r.slot === slot);
      if (row?.payload && row.payload.scope !== scope) continue;
      const cloud = usable(slot, row?.payload?.data ?? null);
      const concurrent =
        !!row && row.revision !== base?.revision && local !== (base?.data ?? null) && local !== cloud;
      if (concurrent && !choice) {
        conflicts.push(slot);
        continue;
      }
      const useLocal = concurrent ? choice === 'local' : !row || row.revision === base?.revision;
      const wanted = useLocal ? local : cloud;
      let revision = row?.revision;
      if (wanted !== (row?.payload?.data ?? null)) {
        const next = crypto.randomUUID();
        await remote.write(
          { slot, revision: next, payload: wanted ? { scope, data: wanted } : null },
          revision,
        );
        revision = next;
      }
      if (revision) db.setItem(k + '.base', JSON.stringify({ revision, data: wanted }));
      // A turn received while the network was busy must be sent on the next pass.
      if (db.getItem(k) !== local) {
        last = '';
        continue;
      }
      if (wanted !== local) {
        if (wanted) db.setItem(k, wanted);
        else db.removeItem(k);
      }
    }
    last =
      conflicts.length ||
      slots.some((slot) => {
        const k = keys[slot] + scope;
        return (JSON.parse(db.getItem(k + '.base') || 'null')?.data ?? null) !== db.getItem(k);
      })
        ? ''
        : signature();
    return conflicts;
  }
  return sync;
}
