import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChoixSociete, Pastille, useSocietes } from '../facture/societes';
import { CircleAlert, ChevronDown, Search, X, CheckCheck, Clock3 } from 'lucide-react';
import { Cash, Expiry, Document } from '../icons';
import { supabase, rpc, type Profile } from '../supabase';
import { Badge, ErrorNote, Screen } from '../ui';
import { cx } from '../cx';
import { taskSummary } from './taskSummary';
import { shortcut } from '../brain/today';
import { canOpenOp } from './Operations';
import { useNav } from '../nav';

export interface Task {
  id: string;
  kind: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  body: string;
  action: { tool: string } | null; company_id?: string | null;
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
  conteneur: 'Conteneur',
  frais: 'Frais',
  caisse: 'Caisse',
  technique: 'Suivi',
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

type Filter = 'open' | 'urgent' | 'history';
const PAGE = 20;
export function Inbox({
  profile,
  onCount,
  visible,
  closed,
  focus,
}: {
  profile: Profile;
  onCount: (n: number) => void;
  visible: boolean;
  closed: boolean;
  focus?: { id?: string; n: number };
}) {
  const [filter, choose] = useState<Filter>('open');
  const [input, change] = useState('');
  const search = input.trim();
  const history = filter === 'history';
  const [expanded, expand] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [total, setTotal] = useState(0);
  const sequence = useRef(0);
  const [failed, fail] = useState(false);
  const [rows, setRows] = useState<Task[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { openOp, openSettings } = useNav();
  const key = JSON.stringify([filter, search]);
  const [loaded, setLoaded] = useState('');
  const current = visible && loaded === key;
  useEffect(() => {
    setLimit(PAGE);
    expand(null);
    fail(false);
    setError(null);
  }, [key]);
  // Ouvert depuis l'accueil : la bonne alerte est déjà dépliée
  useEffect(() => {
    if (focus?.id) expand(focus.id);
  }, [focus?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (closed) {
      choose('open');
      change('');
      expand(null);
      setLimit(PAGE);
      setLoaded('');
      fail(false);
      setError(null);
    }
  }, [closed]);
  const load = useCallback(async () => {
    const request = ++sequence.current;
    // The badge always counts the full open queue, even when viewing a subset.
    if (!visible || filter !== 'open' || search) {
      const head = await supabase
        .from('tasks')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'ouverte');
      if (request !== sequence.current) return;
      if (!head.error && head.count != null) onCount(head.count);
      if (!visible) return;
    }
    let pending = supabase.from('tasks').select('*', { count: 'exact' });
    pending = history ? pending.neq('status', 'ouverte') : pending.eq('status', 'ouverte');
    if (filter === 'urgent') pending = pending.eq('severity', 'critical');
    // Keep user punctuation out of the PostgREST filter expression.
    const words = search.normalize('NFC').match(/[\p{L}\p{N}]+/gu) ?? [];
    if (search && !words.length) {
      setRows([]);
      fail(false);
      setTotal(0);
      setLoaded(key);
      return;
    }
    if (words.length) {
      const pattern = '%' + words.join('%') + '%';
      const kinds = Object.keys(KIND_LABEL).filter((key) =>
        KIND_LABEL[key].toLowerCase().includes(search.toLowerCase()),
      );
      pending = pending.or(
        [
          'title.ilike.' + pattern,
          'body.ilike.' + pattern,
          'kind.ilike.' + pattern,
          ...kinds.map((key) => 'kind.eq.' + key),
        ].join(','),
      );
    }
    const query = history
      ? pending.order('decided_at', { ascending: false })
      : pending.order('severity', { ascending: false }).order('created_at', { ascending: false });
    const result = await query.order('id').limit(limit);
    if (request !== sequence.current) return;
    fail(!!result.error);
    if (result.error) return;
    const count = result.count ?? result.data?.length ?? 0;
    setRows((result.data ?? []) as Task[]);
    setLoaded(key);
    setTotal(count);
    if (filter === 'open' && !search) onCount(count);
  }, [search, limit, onCount, history, filter, key, visible]);

  const reload = useRef(load);
  useEffect(() => {
    reload.current = load;
    const timer = search ? window.setTimeout(load, 220) : undefined;
    if (!search) load();
    return () => {
      clearTimeout(timer);
      sequence.current++;
    };
  }, [load]);

  useEffect(() => {
    const ch = supabase
      .channel('tasks')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => reload.current())
      .subscribe();
    const again = () => reload.current();
    window.addEventListener('depotek:tasks', again);
    return () => {
      window.removeEventListener('depotek:tasks', again);
      supabase.removeChannel(ch);
    };
  }, []);

  const societes = useSocietes(), [chez, setChez] = useState<Record<string, string>>({});
  // Un document lu ne dit pas à qui est la marchandise : la personne le dit avant de valider
  const aDire = (t: Task) => societes.length > 1 && t.kind === 'document' && !t.company_id && (t.action?.tool === 'reception' || t.action?.tool === 'encaissement');
  const decide = async (t: Task, decision: 'valider' | 'refuser') => {
    setBusy(t.id);
    setError(null);
    try {
      const r = await rpc<{ status: string; error?: string }>('decide_task', {
        p_task: t.id,
        p_decision: decision,
        ...(decision === 'valider' && chez[t.id] ? { p_args: { societe: chez[t.id] } } : {}),
      });
      if (r.status === 'echec') setError(`${t.title} : ${r.error}`);
      await reload.current();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen
      title="À traiter"
      right={current && total > 0 ? <span className="queue-total">{total}</span> : undefined}
    >
      <div className="hub-segments" role="group" aria-label="Filtrer les alertes">
        {(['open', 'urgent', 'history'] as Filter[]).map((f, i) => (
          <button key={f} aria-pressed={filter === f} onClick={() => choose(f)}>
            {['En cours', 'Urgences', 'Historique'][i]}
          </button>
        ))}
      </div>
      <div className="queue-search">
        <Search size={19} />
        <input
          type="search"
          placeholder={history ? 'Rechercher dans l’historique' : 'Rechercher une alerte'}
          aria-label="Rechercher dans les alertes"
          value={input}
          maxLength={80}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') change('');
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        {input && (
          <button aria-label="Effacer la recherche" onClick={() => change('')}>
            <X size={17} />
          </button>
        )}
      </div>
      <ErrorNote error={error} />
      <section className="queue-list bg-surface-card" aria-label="Liste des alertes">
        {failed ? (
          <button className="more-tasks" onClick={load}>
            Actualisation impossible · Réessayer
          </button>
        ) : !current ? (
          <p className="queue-blank" role="status">
            Chargement…
          </p>
        ) : !rows.length ? (
          <p className="queue-blank" role="status">
            {search ? <Search /> : history ? <Clock3 /> : <CheckCheck />}
            {search
              ? 'Aucun résultat.'
              : history
                ? 'Aucune alerte traitée.'
                : filter === 'urgent'
                  ? 'Aucune urgence.'
                  : 'Tout est à jour.'}
          </p>
        ) : (
          <>
            {rows.map((t) => {
              const active = expanded === t.id;
              const summary = taskSummary(t);
              const sc = !history && !t.action && shortcut(t);
              const Icon =
                t.kind === 'creance'
                  ? Cash
                  : t.kind === 'fefo'
                    ? Expiry
                    : t.kind === 'document'
                      ? Document
                      : CircleAlert;
              const quick = sc && (sc.form === 'team' || canOpenOp(profile.role, sc.form));
              return (
                <div key={t.id} className="queue-row">
                  <button
                    className="task-open"
                    aria-expanded={active}
                    onClick={() => expand(active ? null : t.id)}
                  >
                    <span className={cx('task-icon', !history && t.severity === 'critical' && 'urgent')}>
                      <Icon size={22} />
                    </span>
                    <span className="task-body">
                      <b>{summary?.title || t.title}</b>
                      <span
                        className={cx('task-caption', !history && t.severity === 'critical' && 'urgent')}
                      >
                        {!history && t.severity === 'critical' && 'Urgent · '}
                        {summary ? summary.detail : (KIND_LABEL[t.kind] ?? t.kind)}
                      </span>
                    </span>
                    {history ? (
                      <Badge
                        tone={
                          t.status === 'echec'
                            ? 'danger'
                            : t.status === 'validee' || t.status === 'resolue'
                              ? 'ok'
                              : 'muted'
                        }
                      >
                        {STATUS_LABEL[t.status] ?? t.status}
                      </Badge>
                    ) : (
                      (summary?.value || t.company_id) && <span className="task-value">{summary?.value} <Pastille code={societes.find((s) => s.id === t.company_id)?.code} /></span>
                    )}
                    <ChevronDown size={16} className={cx('task-toggle', active && 'rotate-180')} />
                  </button>
                  {active && (
                    <div className="task-details">
                      <span>
                        {KIND_LABEL[t.kind] ?? t.kind} ·{' '}
                        {ago(history && t.decided_at ? t.decided_at : t.created_at)}
                      </span>
                      {summary && summary.title !== t.title && <b>{t.title}</b>}
                      <p>{t.body}</p>
                      {history && t.result?.error && <p role="alert">{t.result.error}</p>}
                    </div>
                  )}
                  {active && !history && aDire(t) && (
                    <ChoixSociete titre={t.action!.tool === 'reception' ? 'Cette marchandise est à quelle société ?' : 'Quelle société a reçu cet argent ?'} value={chez[t.id]} onChange={(c) => setChez({ ...chez, [t.id]: c })} profile={profile} disabled={busy !== null} />
                  )}
                  {active && !history && (
                    <div className="task-buttons">
                      {quick && (
                        <button
                          onClick={() =>
                            sc.form === 'team' ? openSettings('team') : openOp(sc.form, sc.preset)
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
                      <button disabled={busy !== null || (aDire(t) && !chez[t.id])} onClick={() => decide(t, 'valider')}>
                        {t.action ? 'Valider' : 'Noté'}
                      </button>
                      <button disabled={busy !== null} onClick={() => decide(t, 'refuser')}>
                        {t.action ? 'Refuser' : 'Écarter'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {rows.length < total && (
              <button className="more-tasks" onClick={() => setLimit(limit + PAGE)}>
                Afficher la suite ({total - rows.length})
              </button>
            )}
          </>
        )}
      </section>
    </Screen>
  );
}
