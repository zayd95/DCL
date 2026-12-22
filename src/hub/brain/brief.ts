import type { Lot } from '../pilot/model';
import type { Snapshot } from '../screens/repLedger';
import { capital, margins, reorder } from './agents';
import { fmt } from '../pilot/decisions';
import { stockReport, type Position } from './inventory';

import { briefKeys as keys } from './contract';
export type Key = (typeof keys)[number];
export type Facts = Partial<Record<Key, string>>;
export type Step = { advice: string; sources: Key[] };
export type Brief = { question: string; answer: string };
type Debt = { client_name: string; balance_xof: string | number; overdue_xof: string | number };
type Readers = {
  lots: () => Promise<Lot[]>;
  stock: () => Promise<Position[]>;
  book: () => Promise<Snapshot>;
  debts: () => Promise<Debt[]>;
};

function debtSummary(rows: Debt[]) {
  const valid = (n: unknown) => n != null && Number.isSafeInteger(Number(n)) && Number(n) >= 0;
  if (
    rows.some(
      (r) => !valid(r.balance_xof) || !valid(r.overdue_xof) || Number(r.overdue_xof) > Number(r.balance_xof),
    )
  )
    throw Error('Créance incohérente');
  const ranked = rows
    .filter((r) => Number(r.balance_xof) > 0)
    .sort(
      (a, b) =>
        Number(b.overdue_xof) - Number(a.overdue_xof) || Number(b.balance_xof) - Number(a.balance_xof),
    );
  if (!ranked.length) return 'Aucune créance client directe ouverte.';
  return (
    ranked
      .slice(0, 3)
      .map(
        (r) =>
          r.client_name +
          ' · ' +
          fmt(Number(r.balance_xof)) +
          ' dus · ' +
          fmt(Number(r.overdue_xof)) +
          ' échus',
      )
      .join('\n') + (ranked.length > 3 ? '\nTrois premières créances seulement.' : '')
  );
}

// One fresh read per register. No raw invoice, payment or draft leaves the browser.
export async function collectBrief(read: Readers, today = new Date().toISOString().slice(0, 10)) {
  const [lots, stock, book, debts] = await Promise.allSettled([
    read.lots(),
    read.stock(),
    read.book(),
    read.debts(),
  ]);
  const facts: Facts = {};
  const add = (key: Key, make: () => string) => {
    try {
      const evidence = make();
      if (evidence && evidence.length <= 2200) facts[key] = evidence;
    } catch {
      /* An unavailable register never becomes a zero. */
    }
  };
  if (lots.status === 'fulfilled') {
    add('rotation', () => reorder(lots.value, today, true));
    add('margin', () => margins(lots.value, today, true));
    if (stock.status === 'fulfilled') add('stock', () => stockReport(stock.value, lots.value));
  }
  if (book.status === 'fulfilled') add('commercial', () => capital(book.value, today, true));
  if (debts.status === 'fulfilled') add('clients', () => debtSummary(debts.value));
  return facts;
}
const labels: Record<Key, string> = {
  stock: 'Stock',
  rotation: 'Ventes directes',
  margin: 'Lots et ventes',
  commercial: 'Journal commercial',
  clients: 'Créances clients',
};
export function renderBrief(facts: Facts, steps: Step[]) {
  const used = new Set<Key>();
  const sections: string[] = [];
  for (const step of steps.slice(0, 3)) {
    // Prose is the model's. Figures, units, dates and source labels are local.
    if (
      !step.advice.trim() ||
      /\p{N}/u.test(step.advice) ||
      !step.sources.length ||
      step.sources.some((key) => !keys.includes(key) || !facts[key])
    )
      continue;
    const lines = [step.advice.trim()];
    for (const key of step.sources) {
      if (used.has(key)) continue;
      used.add(key);
      lines.push('Depotek · ' + labels[key] + '\n' + facts[key]);
    }
    sections.push(lines.join('\n'));
  }
  const unavailable = keys.filter((k) => !facts[k]).map((k) => labels[k]);
  if (!sections.length) {
    sections.push('Je ne peux pas classer les priorités pour le moment.');
    for (const k of keys) if (facts[k]) sections.push('Depotek · ' + labels[k] + '\n' + facts[k]);
  }
  if (unavailable.length) sections.push('Données non vérifiées · ' + unavailable.join(', '));
  return sections.join('\n\n');
}
