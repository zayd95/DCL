import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { supabase, rpc, type Profile, canSeeFinance } from '../supabase';
import { fcfa } from '../ui';
import { cx } from '../cx';
import { useNav } from '../nav';
import { LigneGroupe } from './Groupe';
import { canOpenOp } from './Operations';
import { headline, today, type Alert, type TodayItem } from '../brain/today';

interface Day { sales_count: number; sales_xof: number | null; payments_xof: number | null }

/** Accueil : ce qui compte aujourd'hui, chaque ligne avec le geste qui la règle. */
export function Today({ profile }: { profile: Profile }) {
  const { openOp, openSettings, openInbox } = useNav();
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [total, setTotal] = useState(0);
  const [day, setDay] = useState<Day | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const alive = useRef(true);
  const finance = canSeeFinance(profile.role);

  const load = useCallback(async () => {
    const [t, d] = await Promise.all([
      supabase.from('tasks').select('id,kind,severity,title,body,action,link,dedupe_key', { count: 'exact' }).eq('status', 'ouverte')
        .order('severity', { ascending: false }).order('created_at', { ascending: false }).limit(60),
      rpc<Day>('operations_day', {}).catch(() => null),
    ]);
    if (!alive.current) return;
    if (!t.error) { setAlerts((t.data ?? []) as Alert[]); setTotal(t.count ?? t.data?.length ?? 0); }
    if (d) setDay(d);
  }, []);
  // L'alerte tombe dès que le travail est fait : l'accueil fait repasser le moteur chaque fois qu'on y revient
  const scanned = useRef(0);
  const refresh = useCallback(async () => {
    if (Date.now() - scanned.current > 5000) { scanned.current = Date.now(); await rpc('refresh_alerts', {}).catch(() => null); window.dispatchEvent(new Event('depotek:tasks')); }
    await load();
  }, [load]);
  const watcher = useRef<IntersectionObserver | null>(null);
  const seen = useCallback((el: HTMLElement | null) => {
    watcher.current?.disconnect();
    if (!el || !('IntersectionObserver' in window)) return;
    watcher.current = new IntersectionObserver(([e]) => { if (e.isIntersecting) void refresh(); });
    watcher.current.observe(el);
  }, [refresh]);
  useEffect(() => {
    alive.current = true;
    load();
    let timer: number | undefined;
    const ping = () => { window.clearTimeout(timer); timer = window.setTimeout(load, 500); };
    const ch = supabase.channel('today').on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, ping).subscribe();
    const back = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', back);
    return () => { alive.current = false; window.clearTimeout(timer); document.removeEventListener('visibilitychange', back); supabase.removeChannel(ch); };
  }, [load, refresh]);

  const act = async (item: TodayItem) => {
    const a = item.act;
    if (a.type === 'form') { if (a.form === 'team') openSettings('team'); else openOp(a.form, a.preset); return; }
    if (a.type === 'open') { openInbox?.(); return; }
    if (a.type !== 'approve') return;
    setBusy(item.id); setNote(null);
    try {
      const r = await rpc<{ status: string; error?: string; result?: { number?: string } }>('decide_task', { p_task: item.id, p_decision: 'valider' });
      setNote(r.status === 'echec' ? `${item.title} : ${r.error}` : `${item.title} : bon de commande préparé.`);
      await load();
    } catch (e) { setNote((e as Error).message); } finally { setBusy(null); }
  };

  if (!alerts) return <p className="today-lead" role="status">Je regarde ta journée…</p>;
  const items = today(alerts, (f) => canOpenOp(profile.role, f));
  const first = (profile.full_name || '').split(' ')[0];
  const sold = day && (day.sales_count > 0 || Number(day.payments_xof ?? 0) > 0);
  return (
    <section ref={seen} aria-label="Ce qui compte aujourd’hui">
      <h1>{first ? `Bonjour ${first}` : 'Bonjour'}</h1>
      <p className="today-lead">{headline(total, alerts.filter((t) => t.severity === 'critical').length)}
        {sold && <> {day!.sales_count} vente{day!.sales_count > 1 ? 's' : ''} aujourd’hui{finance ? `, ${fcfa(day!.payments_xof).replace(/ /g, '\u00a0')} encaissés` : ''}.</>}</p>
      {note && <p className="today-note" role="status">{note}</p>}
      <LigneGroupe profile={profile} />
      {items.length > 0 && <div className="today-list">
        {items.map((i) => (
          <div key={i.id} className="today-row">
            <button className="today-what" onClick={() => openInbox?.(i.id)}>
              <b>{i.title}</b>
              <span className={cx(i.urgent && 'urgent')}>{[i.detail, i.value].filter(Boolean).join(' · ')}</span>
            </button>
            {i.act.type === 'link'
              ? <a className="today-act" href={i.act.href} target="_blank" rel="noreferrer">{i.act.label}</a>
              : <button className="today-act" disabled={busy !== null} onClick={() => void act(i)}>{busy === i.id ? '…' : i.act.label}</button>}
          </div>
        ))}
        {total > items.length && <button className="today-more" onClick={() => openInbox?.()}>Tout voir ({total})<ChevronRight size={16} /></button>}
      </div>}
    </section>
  );
}
