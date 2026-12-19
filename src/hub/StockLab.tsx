import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowRight,
  Check,
  ChevronRight,
  FileSpreadsheet,
  ArrowLeftRight,
  ChartNoAxesCombined,
  ScanSearch,
  Download,
  X,
} from 'lucide-react';
import { questions, type Topic } from './brain/stockQuestion';
import { execute, plan, type Source, type Study, type Row } from './brain/stockStudy';
import { downloadStudy } from './brain/studyFiles';
import './stockLab.css';

export type Job = { src: Source; topic: Topic; days: number };
const num = (n: number) => n.toLocaleString('fr-FR');
const count = (n: number) => num(n) + ' carton' + (n === 1 ? '' : 's');
const label = (r: Row) => r.name || r.sku;
const icons = {
  forecast: ChartNoAxesCombined,
  transfer: ArrowLeftRight,
  audit: ScanSearch,
  clean: FileSpreadsheet,
};
const topics: Topic[] = ['forecast', 'transfer', 'audit'];
export function Starters({ onPick, disabled }: { onPick: (t: Topic) => void; disabled: boolean }) {
  return (
    <div className="scenarios">
      {topics.map((t) => {
        const Icon = icons[t];
        return (
          <button key={t} disabled={disabled} onClick={() => onPick(t)}>
            <Icon />
            {questions[t]}
            <ChevronRight />
          </button>
        );
      })}
    </div>
  );
}
function Evidence({ src, s }: { src: Source; s: Study }) {
  return (
    <details className="proof">
      <summary>
        Lignes retenues · {s.accepted.length} sur {src.rows.length}
      </summary>
      <p>
        Normalisations : {s.tidy} · SKU retrouvés : {s.restored.length} · Exclusions : {s.issues.length}
      </p>
      {s.restored.map((r) => (
        <p key={r.line}>
          Ligne {r.line} · {r.name} → {r.sku} (libellé unique dans le fichier)
        </p>
      ))}
      {s.issues.slice(0, 12).map(({ row, reason }) => (
        <p key={row.line}>
          Ligne {row.line} · {label(row)} · {reason}
        </p>
      ))}
      {s.issues.length > 12 && <p>Toutes les exclusions figurent dans le fichier de contrôle.</p>}
      <p>Seule la copie téléchargée est normalisée. Les lignes sans comptage restent sans comptage.</p>
    </details>
  );
}
function Gaps({ src, s }: { src: Source; s: Study }) {
  const minus = s.gaps.reduce((n, r) => n + Math.max(0, -r.diff), 0),
    plus = s.gaps.reduce((n, r) => n + Math.max(0, r.diff), 0);
  return (
    <>
      <h2>
        {!s.compared.length
          ? 'Aucun comptage comparable'
          : s.gaps.length
            ? s.gaps.length + ' ligne' + (s.gaps.length === 1 ? ' à recompter' : 's à recompter')
            : 'Aucun écart sur les lignes comparées'}
      </h2>
      {s.compared.length > 0 && (
        <div className="stats">
          <div>
            <b>{num(minus)}</b>en moins
          </div>
          <div>
            <b>{num(plus)}</b>en plus
          </div>
          <div>
            <b>{s.compared.length}</b>comparaison{s.compared.length > 1 ? 's' : ''}
          </div>
        </div>
      )}
      {s.accepted.length > s.compared.length && (
        <p>
          {s.accepted.length - s.compared.length} lignes sans{' '}
          {src.supplier ? 'quantité reçue' : 'comptage physique'}. Ajoute une colonne «{' '}
          {src.supplier ? 'Reçus' : 'Compté'} ».
        </p>
      )}
      {!!s.gaps.length && (
        <table>
          <thead>
            <tr>
              <th>Référence</th>
              <th>{src.supplier ? 'Prévu' : 'Stock'}</th>
              <th>{src.supplier ? 'Reçu' : 'Compté'}</th>
              <th>Écart</th>
            </tr>
          </thead>
          <tbody>
            {s.gaps.slice(0, 30).map((r) => (
              <tr key={r.line}>
                <td>
                  {label(r)}
                  <small>
                    {r.depot} · L{r.line}
                  </small>
                </td>
                <td>{num(r.book!)}</td>
                <td>{num(r.count!)}</td>
                <td>
                  <b>
                    {r.diff > 0 ? '+' : ''}
                    {num(r.diff)}
                  </b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {s.gaps.length > 30 && <p>30 premiers écarts. La copie Excel contient toutes les lignes.</p>}
      {!!s.gaps.length && (
        <p>En cartons. Vérifie les bons de sortie et les transferts avant de corriger le stock.</p>
      )}
    </>
  );
}
function Forecast({ s }: { s: Study }) {
  const atRisk = s.estimates.filter((r) => r.need > 0);
  const [selected, choose] = useState(s.estimates[0]?.line);
  const chart = useRef<HTMLDivElement>(null);
  const pick = (line: number) => {
    choose(line);
    if (chart.current && chart.current.getBoundingClientRect().top < 0)
      chart.current.scrollIntoView({ block: 'start' });
  };
  const r = s.estimates.find((v) => v.line === selected);
  if (!r)
    return (
      <p>
        Prévision indisponible. Il faut un stock fiable et quatre semaines complètes de ventes en
        cartons, de S1 à S4.
      </p>
    );
  const max = Math.max(1, ...r.weeks);
  return (
    <>
      <h2>
        {s.estimates.every((v) => !v.total)
          ? 'Aucune vente observée'
          : atRisk.length
            ? atRisk.length +
              ' risque' +
              (atRisk.length > 1 ? 's' : '') +
              ' de rupture sous ' +
              s.horizon +
              ' jours'
            : 'Besoins couverts sur ' + s.horizon + ' jours au rythme moyen'}
      </h2>
      <p>
        {s.estimates.length} lignes exploitables sur {s.accepted.length}. Les écarts et historiques
        incomplets sont exclus.
      </p>
      {s.estimates.some((v) => !v.total) && (
        <p>Sans vente observée, la demande reste incertaine. Vérifie si le produit était disponible.</p>
      )}
      <div ref={chart} className="projection">
        <strong>
          {label(r)} · {r.depot}
        </strong>
        <div className="barrow">
          <div>
            <small>Ventes possibles · {s.month}</small>
            <b>{count(r.mid)}</b>
            <small>
              Scénarios de {num(r.low)} à {num(r.high)}
            </small>
          </div>
          <div className="miniBars" aria-label="Ventes des quatre semaines">
            {r.weeks.map((v, i) => (
              <span key={i} style={{ height: (v / max) * 100 + '%' }} />
            ))}
          </div>
        </div>
        <details>
          <summary>Voir le calcul · ligne {r.line}</summary>
          <p>
            {r.sku} · {num(r.book!)} en stock{r.count === null ? ' (sans comptage)' : ''}. S1 à S4 en
            cartons : {r.weeks.map(num).join(' / ')}.
          </p>
          <p>
            {num(r.total)} ÷ 28 × {s.days} jours ≈ {num(r.mid)}. Les bornes extrapolent la semaine la
            plus faible et la plus forte. Ce sont des scénarios, sans garantie statistique.
          </p>
          <p>
            Besoin brut sur {s.horizon} jours : demande moyenne arrondie au carton supérieur, moins le
            stock. Livraisons futures, saisonnalité et délais hors calcul.
          </p>
        </details>
      </div>
      <table>
        <thead>
          <tr>
            <th>Produit · dépôt</th>
            <th>Autonomie</th>
            <th>Besoin</th>
          </tr>
        </thead>
        <tbody>
          {s.estimates.slice(0, 30).map((v) => (
            <tr key={v.line} className={selected === v.line ? 'selected' : ''}>
              <td>
                <button onClick={() => pick(v.line)} aria-pressed={selected === v.line}>
                  {label(v)}
                  <small>
                    {v.depot} · L{v.line}
                  </small>
                </button>
              </td>
              <td>
                {v.total
                  ? (v.daysLeft < 1 && v.daysLeft > 0
                      ? '< 1'
                      : v.daysLeft.toLocaleString('fr-FR', { maximumFractionDigits: 1 })) + ' j'
                  : 'Sans ventes'}
              </td>
              <td>{count(v.need)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {s.estimates.length > 30 ? '30 premières lignes. ' : ''}Touche un produit pour voir sa
        projection.
      </p>
    </>
  );
}
function Transfer({ s }: { s: Study }) {
  const qty = s.moves.reduce((n, m) => n + m.qty, 0);
  return (
    <>
      <h2>{qty ? count(qty) + ' pour Foire · simulation' : 'Aucun transfert proposé'}</h2>
      <p>
        Objectif de {s.horizon} jours à Foire au rythme moyen. Almadies 2 conserve {s.horizon} jours au
        rythme de sa meilleure semaine de ventes.
      </p>
      {!s.moves.length && (
        <p>
          Pas de manque identifié sur les lignes exploitables de Foire. Vérifie les écarts et les ventes
          S1 à S4.
        </p>
      )}
      {s.moves.slice(0, 30).map((m) => (
        <details className="move" key={m.line}>
          <summary>
            {label(m)} · {count(m.qty)}
          </summary>
          <p>
            Foire · L{m.line} · {m.book} en stock, besoin de {m.need} supplémentaires.
          </p>
          <p>
            {m.from?.total
              ? 'Almadies 2 · L' +
                m.from.line +
                ' · ' +
                m.from.book +
                ' en stock, réserve de ' +
                m.from.reserve +
                ', surplus de ' +
                Math.max(0, m.from.book! - m.from.reserve) +
                '.'
              : 'Stock ou historique insuffisant à Almadies 2.'}
          </p>
          <p>Besoin restant à Foire après simulation : {count(m.need - m.qty)}.</p>
        </details>
      ))}
      {s.moves.length > 30 && <p>30 premières propositions affichées.</p>}
      {s.estimates.length < s.accepted.length && (
        <p>
          {s.accepted.length - s.estimates.length} lignes écartées pour comptage divergent ou historique
          incomplet.
        </p>
      )}
      <p>
        Simulation en cartons. Vérifie les quantités physiques, réservations, DLC et chaîne du froid
        avant toute sortie.
      </p>
    </>
  );
}
export function StockLab({
  job,
  update,
  close,
}: {
  job: Job;
  update: (j: Job) => void;
  close: () => void;
}) {
  const { src, topic, days: horizon } = job;
  const anchor = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = anchor.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
  }, [topic, job.src]);
  const setTopic = (topic: Topic) => update({ ...job, topic });
  const setHorizon = (days: number) => update({ ...job, days });
  const [result, setResult] = useState<Study>(),
    [running, busy] = useState(false);
  const [log, setLog] = useState<string[]>([]),
    [error, fail] = useState('');
  async function run() {
    if (running) return;
    setLog([]);
    busy(true);
    fail('');
    try {
      const output = await execute(src, horizon, async (step) => {
        setLog((lines) => [...lines, step]);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      });
      setResult(output);
    } catch {
      fail('Calcul interrompu. Relance le plan.');
    } finally {
      busy(false);
    }
  }
  return (
    <section ref={anchor} className="lab sheet" aria-label="Analyse de stock">
      <div className="source">
        <FileSpreadsheet size={17} />
        <span>{src.sheet.name}</span>
        <button disabled={running} onClick={close} aria-label="Fermer l’analyse">
          <X size={18} />
        </button>
      </div>
      {!running && !result && (
        <>
          <h2>{questions[topic]}</h2>
          {(topic === 'transfer' || topic === 'forecast') && (
            <div className="period">
              {[7, 14, 30].map((d) => (
                <button key={d} aria-pressed={horizon === d} onClick={() => setHorizon(d)}>
                  {d} jours
                </button>
              ))}
            </div>
          )}
          <ol>
            {plan(src, topic, horizon).map((step, i) => (
              <li key={i}>
                <i>{i + 1}</i>
                {step}
              </li>
            ))}
          </ol>
          <button className="run primary" onClick={run}>
            Lancer le plan <ArrowRight size={18} />
          </button>
          <small>Lecture seule · aucun mouvement de stock</small>
        </>
      )}
      {!!log.length && (
        <details className="trail" open={running}>
          <summary aria-live="polite">
            {running ? log[log.length - 1] : 'Contrôles terminés · ' + log.length + ' étapes'}
          </summary>
          {log.map((l) => (
            <div key={l}>
              <Check size={15} />
              {l}
            </div>
          ))}
        </details>
      )}
      {result && (
        <>
          {topic === 'forecast' ? (
            <Forecast s={result} />
          ) : topic === 'transfer' ? (
            <Transfer s={result} />
          ) : (
            <>
              {topic === 'clean' && (
                <p>
                  Lignes retenues : {result.accepted.length} · Normalisées : {result.tidy} · SKU
                  retrouvés : {result.restored.length} · À vérifier : {result.issues.length}
                </p>
              )}
              <Gaps s={result} src={src} />
            </>
          )}
          <Evidence src={src} s={result} />
          <div className="follow">
            {!src.supplier &&
              topics
                .filter((t) => t !== topic)
                .map((t) => (
                  <button key={t} onClick={() => setTopic(t)}>
                    {questions[t]}
                  </button>
                ))}
            <button onClick={() => downloadStudy(src, result).catch(() => fail('Export indisponible.'))}>
              <Download size={14} />
              Copie Excel
            </button>
            {!src.supplier && (
              <button
                onClick={() => {
                  setResult(undefined);
                  setLog([]);
                  setTopic(topic === 'clean' || topic === 'audit' ? 'forecast' : topic);
                }}
              >
                Modifier le plan
              </button>
            )}
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
