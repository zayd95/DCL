import { useSocietes } from '../facture/societes';
import { DecisionPlan } from "./DecisionPlan";
import { priorities } from './model';
import React, { useMemo, useState } from 'react';
import { ChevronRight, ArrowLeft, Copy, RefreshCw, Search, Download, Check, ChevronDown } from 'lucide-react';
import { Invoice } from '../icons';
import {
  analyse,
  projection,
  sum,
  type Review,
  type Lot,
  type Result,
} from './model';
import './pilot.css';
const number = (n: number) =>
  n.toLocaleString('fr-FR', { maximumFractionDigits: 3 });
const money = (n: number | null) =>
  n === null ? 'À vérifier' : number(Math.round(n)) + ' F';
type Props = {
  lots: Lot[];
  reload?: () => void;
  save?: (lot: Lot, data: Review) => Promise<void>;
  collect?: (client: string) => void;
};
const fr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
function csv(rows: Result[]) {
  const values = [
    [
      'Société',
      'Lot',
      'Conteneur',
      'Produit',
      'Fournisseur',
      'Reçu',
      'Vendu',
      'Stock',
      'Confié',
      'Unité',
      'Ventes XOF',
      'Encaissé estimé XOF',
      'Échu estimé XOF',
      'Marge brute estimée XOF',
      'Contrôles',
    ],
    ...rows.map((l) => [
      l.owner,
      l.lot,
      l.container,
      l.product,
      l.supplier,
      l.received,
      l.sold,
      l.stock,
      l.held ?? 0,
      l.unit,
      l.revenue,
      l.paid,
      l.late,
      l.margin,
      l.flags.join(' / '),
    ]),
  ];
  const data = values
    .map((r) =>
      r
        .map(
          (x) =>
            '"' +
            (typeof x === 'string'
              ? x.replace(/^\s*[=+@-]/, "'$&")
              : String(x ?? '')
            ).replaceAll('"', '""') +
            '"',
        )
        .join(';'),
    )
    .join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob(['\ufeff' + data], { type: 'text/csv;charset=utf-8' }),
  );
  a.download = 'DEPOTEK-lots.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function Board(props: Props) {
  const { lots, reload } = props;
  const [selected, choose] = useState(''),
    [org, setOrg] = useState(''),
    [mode, filter] = useState('Tous'),
    [query, search] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  const all = useMemo(
    () =>
      lots
        .map((l) => analyse(l, today))
        .sort(
          (a, b) =>
            (b.late || 0) - (a.late || 0) || b.flags.length - a.flags.length,
        ),
    [lots, today],
  );
  const companies = [...new Set(all.map((l) => l.owner))];
  const base = all.filter((l) => !org || org === l.owner);
  const rows = base.filter(
    (l) =>
      (mode === 'Tous' ||
        (mode === 'Contrôles'
          ? l.flags.length
          : mode === 'Impayés'
            ? l.due
            : l.stock > 0)) &&
      [
        l.product,
        l.container,
        l.lot,
        l.supplier,
        l.invoice,
        ...l.sales.flatMap((s) => [s.client, s.ref]),
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const selectedLot = all.find((l) => l.id === selected);
  const revenue = sum(rows, (l) => l.revenue),
    paid = sum(rows, (l) => l.paid || 0),
    late = sum(rows, (l) => l.late || 0),
    valid = rows.every((l) => l.paid !== null);
  const open = (id: string) => {
    choose(id);
    document.querySelector('.dp')?.scrollIntoView({ block: 'start' });
  };
  if (selectedLot)
    return (
      <div className="dp">
        <Detail
          key={selected}
          {...props}
          l={selectedLot}
          back={() => {
            if (!companies.includes(org)) setOrg('');
            open('');
          }}
        />
      </div>
    );
  return (
    <div className="dp">
      <div className="pbar">
        <label className="company">
          <select
            aria-label="Société"
            value={org}
            onChange={(e) => setOrg(e.target.value)}
          >
            {['', ...companies].map((x) => (
              <option key={x} value={x}>
                {x || 'Tout le groupe'}
              </option>
            ))}
          </select>
          <ChevronDown size={17} />
        </label>
        <div className="pbar">
          {reload && (
            <button aria-label="Actualiser" onClick={reload}>
              <RefreshCw size={18} />
            </button>
          )}
          <button
            aria-label="Exporter la sélection"
            disabled={!rows.length}
            onClick={() => csv(rows)}
          >
            <Download size={18} />
          </button>
        </div>
      </div>
      <div className="ledger">
        <div className="pbar">
          <span>Encaissé sur les lots sélectionnés</span>
        </div>
        <strong>{valid ? money(paid) : 'À rapprocher'}</strong>
        <div className="meter">
          <i
            style={{
              width: (valid && revenue ? (paid * 100) / revenue : 0) + '%',
            }}
          />
        </div>
        <div className="pbar">
          <span>
            {valid && revenue
              ? Math.round((100 * paid) / revenue) + ' % réglés'
              : '—'}
          </span>
          <span>{money(revenue)} facturés</span>
        </div>
        <div className="twins">
          <div>
            Reste à recevoir<b>{valid ? money(revenue - paid) : '—'}</b>
          </div>
          <div>
            Dont échu
            <b>{valid ? money(late) : '—'}</b>
          </div>
        </div>
      </div>
      <DecisionPlan rows={rows} history={all} today={today} open={open} />
      <details className="note">
        <summary>Comment lire ces chiffres ?</summary>
        Ventes enregistrées sur les lots propres, toutes dates confondues.
        Les sorties à crédit et reventes commerciales sont incluses. Les avances sont imputées aux dettes les plus anciennes. Paiements clients répartis au prorata sur les factures mixtes. La recherche
        retient les lots entiers.
      </details>
      <Brief rows={rows} today={today} open={open} />
      <label className="look">
        <Search size={18} />
        <input
          placeholder="Client, lot, conteneur, facture…"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="pills">
        {['Tous', 'Contrôles', 'Impayés', 'En stock'].map((x) => (
          <button key={x} aria-pressed={mode === x} onClick={() => filter(x)}>
            {x}
          </button>
        ))}
      </div>
      <div className="pbar">
        <h3>
          {rows.length} lot{rows.length !== 1 ? 's' : ''}
        </h3>
        <span className="note">Tri par montant échu</span>
      </div>
      {rows.map((l) => (
        <button className="pcard entry" key={l.id} onClick={() => open(l.id)}>
          <div className="pbar">
            <small>
              {l.owner} · {l.lot}
            </small>
            <ChevronRight size={17} />
          </div>
          <h3>{l.product}</h3>
          <p className="note">
            {l.container || 'Sans conteneur'} · {number(l.stock)} {l.unit} en
            stock{l.held ? ` · ${l.held} confiés` : null}
          </p>
          <div className="pbar lot-summary">
            <span>
              {l.flags.length ? l.flags.length + ' à vérifier' : 'Contrôlé'}
            </span>
            <b>
              {l.due === null
                ? 'À rapprocher'
                : l.due
                  ? money(l.due) + ' à recevoir'
                  : l.sold
                    ? 'Soldé'
                    : 'Sans vente'}
            </b>
          </div>
        </button>
      ))}
      {!rows.length && (
        <p className="pcard">
          {lots.length
            ? 'Aucun lot pour cette sélection.'
            : 'Enregistrez une réception pour commencer.'}
        </p>
      )}
    </div>
  );
}
function Detail({
  l,
  back,
  save,
  collect,
}: Props & { l: Result; back: () => void }) {
  const [price, setPrice] = useState(
    String(Math.ceil(l.sold ? l.revenue / l.sold : l.landed || 0)),
  );
  const scenario = price ? projection(l, +price) : null;
  const [draft, setDraft] = useState(''),
    [copied, copy] = useState(false);
  return (
    <>
      <button className="pbar" onClick={back}>
        <ArrowLeft size={18} /> Tous les lots
      </button>
      <div className="ledger">
        <small>
          {l.owner} · {l.lot}
        </small>
        <h2>{l.product}</h2>
        <p>
          {l.container} · {l.supplier || 'Fournisseur à préciser'}
        </p>
        <div className="twins">
          <div>
            Ventes<b>{money(l.revenue)}</b>
          </div>
          <div>
            Encaissé estimé<b>{money(l.paid)}</b>
          </div>
        </div>
      </div>
      <div className="pcard">
        <h3>Contrôle du lot</h3>
        <div className="twins">
          {['Reçu', 'Vendu', 'En stock'].map((t, i) => (
            <div key={t}>
              {t}
              <b>{number([l.received, l.sold, l.stock][i])}</b>
            </div>
          ))}
        </div>
        <p className="note">
          {l.held ? `Chez les commerciaux · ${l.held} en dépôt-vente · ` : null}Unité · {l.unit} {l.expiry && ' · DLC ' + fr(l.expiry)}
        </p>
        {l.flags.map((f) => (
          <p className="warn" key={f}>
            {f}
            {f === 'Stock à expliquer'
              ? ' · ' +
                number(l.variance) +
                ' hors ventes, vérifier pertes et ajustements'
              : f === 'Écart de réception'
                ? ' · ' + number(l.review.expected) + ' attendus'
                : f === 'Paiement intersociétés'
                  ? ' · ' +
                    l.review.payer +
                    ' pour ' +
                    l.owner +
                    ' · vérifier la contrepartie'
                  : f === 'Retard client'
                    ? ' · ' + money(l.late)
                    : ''}
          </p>
        ))}
        {!l.flags.length && (
          <p className="ok">Aucun écart détecté sur ces contrôles.</p>
        )}
      </div>
      <div className="pcard">
        <h3>Décision de vente</h3>
        {[
          ['Achat par unité', money(l.cost)],
          [
            'Frais affectés au lot',
            l.review ? money(l.review.fees) : 'À préciser',
          ],
          ['Coût rendu par unité', money(l.landed)],
          ['Marge brute sur ventes', money(l.margin)],
        ].map(([t, v]) => (
          <div key={t} className="line">
            {t}
            <b>{v}</b>
          </div>
        ))}
        {l.landed &&
        l.stock > 0 &&
        !l.held && !l.variance &&
        (l.days === null || l.days > 0) ? (
          <>
            <label>
              Prix proposé par {l.unit} (FCFA)
              <input
                type="number"
                inputMode="numeric"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
            {scenario && (
              <div className={scenario.profit < 0 ? 'warn' : 'ok'}>
                Marge si tout le solde est vendu<b>{money(scenario.profit)}</b>
                Seuil pour équilibrer le lot · {money(scenario.floor)} /{' '}
                {l.unit}
              </div>
            )}
          </>
        ) : (
          <p className="note">
            Simulation disponible sur stock positif, DLC future si renseignée, coût
            renseigné, dossier complet, quantités rapprochées et aucun dépôt-vente en cours.
          </p>
        )}
        <details className="note">
          <summary>Calcul de la marge</summary>Coût actuel du lot + frais
          répartis sur la quantité reçue. Estimation hors charges non saisies.
          Les encaissements ne modifient pas la marge brute.
        </details>
      </div>
      <div className="pcard">
        <h3>Ventes et règlements</h3>
        {!l.sales.length && <p>Aucune vente liée.</p>}
        {l.sales.map((s) => (
          <div className="sale" key={JSON.stringify([s.clientId,s.ref])}>
            <small>
              {s.ref} · ÉCHÉANCE {fr(s.due)}
            </small>
            <b>{s.client}</b>
            <p>
              {money(s.paid)} sur {money(s.amount)}{' '}
              {s.shared ? '· part estimée' : ''}
            </p>
            {!!s.receipts?.length && (
              <details>
                <summary>Voir les paiements de la facture</summary>
                {s.receipts.map((r, i) => (
                  <p className="note" key={i}>
                    {fr(r.date)} · {r.method} · {money(r.amount)} ·{' '}
                    {r.ref || 'Référence absente'}
                  </p>
                ))}
                {s.shared && (
                  <p className="note">
                    Montants de la facture entière, tous lots confondus.
                  </p>
                )}
              </details>
            )}
            {s.uniqueClient && l.paid !== null && s.paid !== null && s.paid < s.amount && (
              <div className="pbar">
                <button
                  onClick={() => {
                    copy(false);
                    setDraft(
                      'Bonjour, pouvez-vous confirmer la date de règlement de la facture ' +
                        s.ref +
                        ' dont l’échéance est le ' +
                        fr(s.due) +
                        (s.shared
                          ? ''
                          : ' (solde enregistré de ' +
                            money(s.amount - s.paid!) +
                            ')') +
                        ' ? Si le règlement a déjà eu lieu, merci de nous transmettre le justificatif.',
                    );
                  }}
                >
                  Préparer la relance
                </button>
                {collect && (
                  <button onClick={() => collect(s.client)}>Encaisser</button>
                )}
              </div>
            )}
          </div>
        ))}
        {draft && (
          <>
            <textarea
              rows={5}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                copy(false);
              }}
            />
            <button
              className="primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(draft);
                  copy(true);
                } catch {
                  document
                    .querySelector<HTMLTextAreaElement>('.dp textarea')
                    ?.select();
                }
              }}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}{' '}
              {copied ? 'Copié' : 'Copier le texte'}
            </button>
          </>
        )}
      </div>
      <div className="pcard">
        <h3>
          <Invoice size={18} /> Justificatifs et historique
        </h3>
        <p className="note">
          Référence fournisseur · {l.invoice || 'Non renseignée'}
        </p>
        {save && (
          <ReviewForm key={l.review?.revision || 0} l={l} submit={save} />
        )}
        {l.reviews.map((r) => (
          <div className="sale" key={r.revision}>
            <small>
              {r.date.slice(0, 10)} · {r.by}
            </small>
            <b>{r.evidence}</b>
            <p>
              {r.owner} · réglé par {r.payer} · {money(r.fees)} de frais ·{' '}
              {r.expected} attendus
            </p>
          </div>
        ))}
      </div>
    </>
  );
}
function ReviewForm({
  l,
  submit,
}: {
  l: Result;
  submit: NonNullable<Props['save']>;
}) {
  const [busy, set] = useState(false),
    [error, fail] = useState('');
  const societes = useSocietes();
  return (
    <details open={!l.review}>
      <summary>
        {l.review ? 'Réviser le dossier' : 'Compléter le dossier'}
      </summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const field = (k: string) =>
            String(f.get(k) || '')
              .trim()
              .toUpperCase();
          if (!field('owner') || !field('payer') || !field('evidence'))
            return fail('Renseignez chaque référence.');
          set(true);
          fail('');
          try {
            await submit(l, {
              owner: field('owner'),
              payer: field('payer'),
              expected: +field('expected'),
              fees: +field('fees'),
              evidence: String(f.get('evidence')).trim(),
            });
          } catch (e) {
            fail(e instanceof Error ? e.message : 'Échec de sauvegarde');
          } finally {
            set(false);
          }
        }}
      >
        <datalist id="dp-orgs">
          {(societes.length ? societes.map((s) => s.code) : [l.owner]).map((v) => (
            <option key={v}>{v}</option>
          ))}
        </datalist>
        <label>
          Société propriétaire
          <input
            list="dp-orgs"
            name="owner"
            required
            maxLength={60}
            defaultValue={l.review?.owner ?? (societes.some((s) => s.code === l.owner) ? l.owner : undefined)}
          />
        </label>
        <label>
          Société ayant payé l’achat
          <input
            list="dp-orgs"
            name="payer"
            required
            maxLength={60}
            defaultValue={l.review?.payer}
          />
        </label>
        <label>
          Quantité attendue
          <input
            name="expected"
            type="number"
            min=".001"
            step=".001"
            required
            defaultValue={l.review?.expected}
          />
        </label>
        <label>
          Total des frais du lot (FCFA)
          <input
            name="fees"
            type="number"
            min="0"
            max="999999999999"
            required
            defaultValue={l.review?.fees}
          />
        </label>
        <label>
          Référence de pièce et motif
          <input name="evidence" required maxLength={180} />
        </label>
        <p className="note">
          Total cumulé, hors frais déjà inclus dans le prix d’achat. Chaque
          révision conserve la précédente. Aucune écriture bancaire.
        </p>
        {error && (
          <p role="alert" className="warn">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? 'Enregistrement…' : 'Enregistrer la révision'}
        </button>
      </form>
    </details>
  );
}
function Brief({
  rows,
  today,
  open,
}: {
  rows: Result[];
  today: string;
  open: (id: string) => void;
}) {
  const [tab, choose] = useState(0);
  const customers = priorities(rows, today);
  const related = rows.filter((l) => l.review && l.owner !== l.review.payer);
  const risks = rows
    .filter((l) => l.stock > 0 && l.days !== null && l.days <= 15)
    .sort((a, b) => a.days! - b.days!);
  const margins = rows
    .filter((l) => l.margin !== null && l.sold > 0)
    .sort((a, b) => a.margin! - b.margin!);
  const counts = [
    customers.length,
    related.length,
    risks.length,
    margins.length,
  ];
  const count = counts[tab];
  const titles = ['Relances', 'Payeurs', 'DLC', 'Marges'];
  return (
    <div className="pcard daily">
      <div className="pills">
        {titles.map((s, i) => (
          <button key={s} onClick={() => choose(i)} aria-pressed={i === tab}>
            {s}
          </button>
        ))}
      </div>
      {!count ? (
        <p className="note">
          {
            [
              'Aucune échéance dépassée identifiée.',
              'Aucun payeur distinct déclaré.',
              'Aucun stock avec DLC à 15 jours ou moins identifié.',
              'Aucune vente avec coût et frais renseignés.',
            ][tab]
          }
        </p>
      ) : (
        <>
          <p className="note">
            {
              [
                'Retards par client · touchez pour ouvrir le lot le plus ancien.',
                'Payeur déclaré → propriétaire. Vérifier la contrepartie comptable.',
                'Stock avec DLC dépassée ou dans les 15 jours.',
                'Marge brute estimée sur ' +
                  count +
                  ' lot(s) vendus avec coût et frais · ' +
                  money(sum(margins, (l) => l.margin!)),
              ][tab]
            }
          </p>
          <div className="actions">
            {tab === 0
              ? customers.map((c) => (
                  <button key={c.key} onClick={() => open(c.id)}>
                    <span>
                      <b>{c.client}</b>
                      {c.refs.size} fact. · depuis le {fr(c.oldest)}
                    </span>
                    <b>{money(c.amount)}</b>
                    <ChevronRight size={16} />
                  </button>
                ))
              : [[], related, risks, margins][tab].map((l) => (
                  <button key={l.id} onClick={() => open(l.id)}>
                    <span>
                      <b>
                        {tab === 1
                          ? l.review.payer + ' → ' + l.owner
                          : l.product}
                      </b>
                      {l.lot} · {tab === 1 ? l.review.evidence : l.owner}
                    </span>
                    <b>
                      {tab === 1
                        ? 'Vérifier'
                        : tab === 2
                          ? l.days! < 0
                            ? 'Dépassée'
                            : 'J−' + l.days
                          : money(l.margin)}
                    </b>
                    <ChevronRight size={16} />
                  </button>
                ))}
          </div>
        </>
      )}
      {tab === 1 && (
        <p className="note">
          {rows.filter((l) => !l.review).length} dossier(s) sans société
          renseignée.
        </p>
      )}
    </div>
  );
}
