import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ScanLine,
  Banknote,
  ReceiptText,
  AudioLines,
  ArrowDownToLine,
  Clock3,
  FileText,
  CircleAlert,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import {
  supabase,
  rpc,
  canSeeFinance,
  type Profile,
  uploadDocument,
} from '../supabase';
import { Badge, Empty, ErrorNote, useDocPicker } from '../ui';
import { cx } from '../cx';
import { taskSummary, showPrioritySale } from './taskSummary';
import { canOpenOp } from './Operations';
import { useNav, type OpForm } from '../nav';

export interface Task {
  id: string;
  kind: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  body: string;
  action: { tool: string } | null;
  link: string | null;
  status: string;
  result: { error?: string } | null;
  created_at: string;
  decided_at: string | null;
  dedupe_key?: string | null;
}

const KIND_LABEL: Record<string, string> = {
  rupture: 'Rupture',
  reappro: 'Réappro',
  fefo: 'FEFO',
  creance: 'Impayé',
  credit: 'Crédit',
  anomalie: 'Contrôle',
  document: 'Document',
  chambre: 'Chambre',
  location: 'Location',
  donnees: 'Données',
  equipe: 'Équipe',
};
const STATUS_LABEL: Record<string, string> = {
  validee: 'Validé',
  refusee: 'Refusé',
  resolue: 'Résolu',
  echec: 'Échec',
};

const ago = (d: string) => {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  return m < 1
    ? "à l'instant"
    : m < 60
      ? `il y a ${m} min`
      : m < 1440
        ? `il y a ${Math.round(m / 60)} h`
        : `il y a ${Math.round(m / 1440)} j`;
};

/** Raccourci vers l'opération qui règle la tâche (au lieu d'un simple « Noté »). */
function shortcut(t: Task): {
  label: string;
  form: OpForm | 'team';
  preset: Record<string, string>;
} | null {
  const k = t.dedupe_key ?? '';
  if (k.startsWith('compte:'))
    return { label: 'Valider le compte', form: 'team', preset: {} };
  const part = (i: number) => k.split(':')[i] ?? '';
  if (k.startsWith('sanschambre:'))
    return {
      label: 'Ranger le lot',
      form: 'deplacer',
      preset: { lot_id: part(1) },
    };
  if (k.startsWith('cout:'))
    return {
      label: 'Saisir le coût',
      form: 'completer',
      preset: { lot_id: part(1) },
    };
  if (k.startsWith('dlc:'))
    return {
      label: 'Saisir la DLC',
      form: 'completer',
      preset: { lot_id: part(1) },
    };
  if (k.startsWith('chambre:'))
    return { label: 'Transférer du stock', form: 'transfert', preset: {} };
  if (k.startsWith('location:'))
    return {
      label: 'Gérer la location',
      form: 'fin_location',
      preset: { contract: part(1) },
    };
  if (t.kind === 'creance') {
    const client = t.title
      .replace(/^(Relancer|Promesse non tenue :)\s+/, '')
      .trim();
    return { label: 'Encaisser', form: 'encaissement', preset: { client } };
  }
  if (showPrioritySale(t))
    return { label: 'Vendre en priorité', form: 'vente', preset: {} };
  return null;
}

/** Fil « À traiter » : tout ce que le moteur a détecté ou préparé, avec validation en un clic. */
export function Inbox({
  profile,
  onCount,
  assistant,
}: {
  assistant: () => void;
  profile: Profile;
  onCount: (n: number) => void;
}) {
  const [expanded, expand] = useState<string | null>(null);
  const [limit, setLimit] = useState(4);
  const [total, setTotal] = useState(0);
  const sequence = useRef(0);
  const [ready, setReady] = useState(false);
  const [failed, fail] = useState(false);
  const [open, setOpen] = useState<Task[]>([]);
  const [done, setDone] = useState<Task[]>([]);
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scanMsg, setScanMsg] = useState<string | null>(null);
  const { openOp, openSettings } = useNav();

  const load = useCallback(async () => {
    const request = ++sequence.current;
    const [o, d] = await Promise.all([
      supabase
        .from('tasks')
        .select('*', { count: 'exact' })
        .eq('status', 'ouverte')
        .order('severity', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id')
        .limit(limit),
      supabase
        .from('tasks')
        .select('*')
        .neq('status', 'ouverte')
        .order('decided_at', { ascending: false })
        .limit(15),
    ]);
    if (request !== sequence.current) return;
    fail(!!o.error || !!d.error);
    if (o.error || d.error) return;
    setReady(true);
    const count = o.count ?? o.data?.length ?? 0;
    setOpen((o.data ?? []) as Task[]);
    setTotal(count);
    setDone((d.data ?? []) as Task[]);
    onCount(count);
  }, [onCount, limit]);

  const reload = useRef(load);
  useEffect(() => {
    reload.current = load;
    load();
    return () => {
      sequence.current++;
    };
  }, [load]);

  useEffect(() => {
    const ch = supabase
      .channel('tasks')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks' },
        () => reload.current(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, []);

  const decide = async (t: Task, decision: 'valider' | 'refuser') => {
    setBusy(t.id);
    setError(null);
    try {
      const r = await rpc<{ status: string; error?: string }>('decide_task', {
        p_task: t.id,
        p_decision: decision,
      });
      if (r.status === 'echec') setError(`${t.title} : ${r.error}`);
      await reload.current();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const scan = async (file: File) => {
    setScanMsg('Envoi du document…');
    setError(null);
    try {
      await uploadDocument(profile.id, file);
    } catch (e) {
      setScanMsg(null);
      setError((e as Error).message);
      return;
    }
    setScanMsg('Document reçu. La saisie sera proposée ici.');
    setTimeout(() => setScanMsg(null), 8000);
  };
  const picker = useDocPicker(scan);
  const finance = canSeeFinance(profile.role);
  const actions = [
    { icon: ScanLine, label: 'Scanner', run: picker.open },
    { icon: ReceiptText, label: 'Facturer', run: () => openOp('vente') },
    finance
      ? {
          icon: Banknote,
          label: 'Encaisser',
          run: () => openOp('encaissement'),
        }
      : {
          icon: ArrowDownToLine,
          label: 'Recevoir',
          run: () => openOp('reception'),
        },
    { icon: AudioLines, label: 'Assistant', run: assistant },
  ];

  return (
    <div className="space-y-3">
      {picker.element}

      <div className="today-fast">
        {actions.map(({ icon: Icon, label, run }) => (
          <button key={label} onClick={run}>
            <span>
              <Icon size={23} strokeWidth={1.8} />
            </span>
            {label}
          </button>
        ))}
      </div>
      {scanMsg && (
        <p role="status" className="text-body">
          {scanMsg}
        </p>
      )}
      <ErrorNote error={error} />
      <div className="today-between queue-title">
        <h2>À traiter {ready && open.length > 0 && <span>{total}</span>}</h2>
        {done.length > 0 && (
          <button
            aria-expanded={showDone}
            onClick={() => setShowDone(!showDone)}
          >
            Historique{' '}
            <ChevronDown size={14} className={cx(showDone && 'rotate-180')} />
          </button>
        )}
      </div>
      {showDone &&
        done.map((t) => (
          <div
            key={t.id}
            className="flex items-start justify-between gap-3 px-1 py-2 border-b border-border-default"
          >
            <div className="min-w-0">
              <p className="text-body text-text-secondary truncate">
                {t.title}
              </p>
              {t.status === 'echec' && (
                <p className="text-caption text-status-danger">
                  {t.result?.error}
                </p>
              )}
            </div>
            <Badge
              tone={
                t.status === 'validee' || t.status === 'resolue'
                  ? 'ok'
                  : t.status === 'echec'
                    ? 'danger'
                    : 'muted'
              }
            >
              {STATUS_LABEL[t.status] ?? t.status}
            </Badge>
          </div>
        ))}
      {failed && (
        <button onClick={load}>Actualisation impossible · Réessayer</button>
      )}
      {!ready && !failed && <p role="status">Chargement…</p>}
      {ready && !failed && !open.length && <Empty>Tout est à jour.</Empty>}
      <div className="today-list">
        {open.map((t) => {
          const active = expanded === t.id;
          const summary = taskSummary(t);
          const sc = !t.action && shortcut(t);
          const Icon =
            t.kind === 'creance'
              ? Banknote
              : t.kind === 'fefo'
                ? Clock3
                : t.kind === 'document'
                  ? FileText
                  : CircleAlert;
          const quick =
            sc && (sc.form === 'team' || canOpenOp(profile.role, sc.form));
          return (
            <div key={t.id} className="today-row">
              <button
                className="task-open"
                aria-expanded={active}
                onClick={() => expand(active ? null : t.id)}
              >
                <span className="task-icon">
                  <Icon size={20} strokeWidth={1.8} />
                </span>
                <span className="task-body">
                  <b>{summary?.title || t.title}</b>
                  <span
                    className={cx(
                      'task-caption',
                      t.severity === 'critical' && 'urgent',
                    )}
                  >
                    {t.severity === 'critical' && 'Urgent · '}
                    {summary ? summary.detail : (KIND_LABEL[t.kind] ?? t.kind)}
                  </span>
                </span>
                {summary?.value && (
                  <span className="task-value">{summary.value}</span>
                )}
                {active ? (
                  <ChevronDown size={16} />
                ) : (
                  <ChevronRight size={16} />
                )}
              </button>
              {active && (
                <div className="task-details">
                  <span>
                    {KIND_LABEL[t.kind] ?? t.kind} · {ago(t.created_at)}
                  </span>
                  {summary && summary.title !== t.title && <b>{t.title}</b>}
                  <p>{t.body}</p>
                </div>
              )}
              {active && (
                <div className="task-buttons">
                  {quick && (
                    <button
                      onClick={() =>
                        sc.form === 'team'
                          ? openSettings('team')
                          : openOp(sc.form, sc.preset)
                      }
                    >
                      {sc.label}
                    </button>
                  )}
                  {t.link && (
                    <a href={t.link} target="_blank" rel="noreferrer">
                      WhatsApp
                    </a>
                  )}
                  <button
                    disabled={busy !== null}
                    onClick={() => decide(t, 'valider')}
                  >
                    {t.action ? 'Valider' : 'Noté'}
                  </button>
                  <button
                    disabled={busy !== null}
                    onClick={() => decide(t, 'refuser')}
                  >
                    {t.action ? 'Refuser' : 'Écarter'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {open.length < total && (
          <button
            className="more-tasks"
            onClick={() => setLimit(open.length + 20)}
          >
            {total - open.length > 20
              ? 'Afficher 20 de plus'
              : total - open.length === 1
                ? 'Voir la dernière'
                : 'Voir les ' + (total - open.length) + ' autres'}
          </button>
        )}
        {open.length > 4 && (
          <button className="more-tasks" onClick={() => setLimit(4)}>
            Réduire
          </button>
        )}
      </div>
    </div>
  );
}
