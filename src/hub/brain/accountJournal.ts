import { applyMemory, type Command, type Journal } from './businessMemory';
type Read = <T>(name: string, args: Record<string, unknown>) => Promise<T>;
type Snapshot = { revision: number; journal: Journal };
export function accountJournal(read: Read, owner: string) {
  const load = () => read<Snapshot>('oury_journal_read', { p_owner: owner });
  async function run(cmd: Command) {
    const { journal, revision } = await load();
    const before = JSON.stringify(journal);
    const answer = applyMemory(journal, cmd, true);
    if (JSON.stringify(journal) !== before) {
      const saved = await read<boolean>('oury_journal_save', {
        p_owner: owner,
        p_revision: revision,
        p_journal: journal,
      });
      if (!saved) return 'La mémoire a changé sur un autre appareil. Relis tes notes avant de réessayer.';
    }
    return answer;
  }
  return { load, run };
}
