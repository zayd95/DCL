import { analyse, type Lot } from '../pilot/model';
import { checkBooks } from '../pilot/agents';
import { channels, type Receipt } from '../pilot/control';
import { fmt } from '../pilot/decisions';
import type { Snapshot } from '../screens/repLedger';
import type { Facts } from './brief';

// Dakar is UTC year-round. Friday covers Saturday through the time of reading.
export function edition(now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const weekly = now.getUTCDay() === 5 && now.getUTCHours() >= 16;
  const start = new Date(+now - (weekly ? 6 : 0) * 86400000).toISOString().slice(0, 10);
  return {
    today,
    start,
    weekly,
    title: weekly ? 'Bilan du vendredi' : 'Point du jour',
    time: now.toISOString().slice(11, 16),
    id: today + (weekly ? '.week' : '.day'),
  };
}

export function receipts(rows: Receipt[], start: string, today: string, book?: Snapshot) {
  let cash = 0,
    other = 0,
    checks = 0;
  for (const row of rows) {
    if (
      !Number.isSafeInteger(row.amount) ||
      row.amount <= 0 ||
      !Object.hasOwn(channels, row.method) ||
      !/^\d{4}-\d\d-\d\d$/.test(row.day) ||
      row.day < start ||
      row.day > today ||
      new Date(row.day).toISOString().slice(0, 10) !== row.day
    )
      throw Error('Journal incohérent');
    if (row.method === 'especes') cash += row.amount;
    else if (row.method === 'cheque') checks += row.amount;
    else other += row.amount;
  }
  if (!Number.isSafeInteger(cash + other + checks)) throw Error('Montant hors limites');
  const period = start === today ? today : start + ' au ' + today;
  const payments =
    period +
    ' · espèces ' +
    fmt(cash) +
    ' · autres hors chèques ' +
    fmt(other) +
    ' · chèques à confirmer ' +
    fmt(checks) +
    '. Hors rapprochement bancaire et solde de caisse.';
  // Never copy payment references or document numbers into the model context.
  const result = checkBooks(rows, book ?? { accounts: [], events: [], stock: [] }, today);
  const audit = result.audit.length
    ? result.audit.length +
      ' point(s) à vérifier. Contrôle les références et ventilations avant toute correction.'
    : 'Aucune anomalie détectée sur les contrôles effectués.';
  return {
    payments,
    audit:
      period +
      ' · ' +
      audit +
      (book ? ' Comptes commerciaux contrôlés à date.' : ' Hors comptes commerciaux.'),
  };
}

export function supply(lots: Lot[], today: string) {
  const urgent = lots
    .map((l) => analyse(l, today))
    .filter((l) => l.stock > 0 && l.days !== null && l.days <= 7)
    .sort((a, b) => a.days! - b.days!);
  const lines = urgent.slice(0, 3).map((l) => {
    const lot = [l.owner, l.product, l.lot, 'DLC ' + l.expiry].join(' · ');
    if (l.days! <= 0) return lot + ' · isole le lot et vérifie sa conformité avant toute sortie.';
    if (l.variance || !l.review || l.received !== l.review.expected)
      return lot + ' · rapproche le stock du comptage avant tout achat.';
    const pace = l.unit === 'carton' && Number.isSafeInteger(l.stock)
      ? ' · ' + l.stock + ' cartons à écouler en ' + l.days + ' j · cible ' + Math.ceil(l.stock/l.days!) + '/jour'
      : '';
    return lot + pace + '. Confirme la demande avant tout réachat.';
  });
  if (urgent.length > 3) lines.push('Autres lots à contrôler · ' + (urgent.length - 3));
  if (lots.some((l) => l.stock > 0 && !l.expiry)) lines.push('DLC manquantes à vérifier.');
  return (
    lines.join('\n') ||
    'Aucune DLC connue à moins de huit jours. Délai fournisseur et demande à confirmer avant achat.'
  );
}

export function reviewText(slot: ReturnType<typeof edition>, facts: Facts) {
  const sections = [
    ['Lots · achats', facts.supply],
    ['Ventes · marge estimée', facts.margin],
    ['Achats clients · prévision', facts.rotation],
    ['Versements enregistrés', facts.payments],
    ['Contrôle du journal', facts.audit],
    ['Créances directes', facts.clients],
    ['Commerciaux', facts.commercial],
    ['', facts.stock],
  ];
  return [
    '**' + slot.title + ' · ' + slot.today + ' · ' + slot.time + ' Dakar**',
    ...sections.map(
      ([label, value]) =>
        (label ? '**Depotek · ' + label + '**\n' : '') +
        (value || (label ? 'Lecture indisponible.' : 'Stock non vérifié.')),
    ),
  ].join('\n\n');
}
