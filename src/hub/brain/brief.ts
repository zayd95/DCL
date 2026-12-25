import { receipts, supply } from './review';
import type { Receipt } from '../pilot/control';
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
  receipts?: (start:string,end:string) => Promise<Receipt[]>;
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
export async function collectBrief(read: Readers, today = new Date().toISOString().slice(0, 10), start = today) {
  const [lots, stock, book, debts, journal] = await Promise.allSettled([
    read.lots(),
    read.stock(),
    read.book(),
    read.debts(),
    read.receipts?.(start,today),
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
    add('supply', () => supply(lots.value,today));
    add('rotation', () => reorder(lots.value, today, true));
    add('margin', () => margins(lots.value, today, true));
    if (stock.status === 'fulfilled') add('stock', () => stockReport(stock.value, lots.value));
  }
  if (book.status === 'fulfilled') add('commercial', () => capital(book.value, today, true));
  if (debts.status === 'fulfilled') add('clients', () => debtSummary(debts.value));
  if (journal.status === 'fulfilled' && journal.value) {
    try {
      const result = receipts(journal.value,start,today,book.status==='fulfilled'?book.value:undefined);
      add('payments',()=>result.payments);
      add('audit',()=>result.audit);
    } catch { /* Never report invalid payments as zero. */ }
  }
  return facts;
}
const labels: Record<Key, string> = {
  payments: 'Versements enregistrés',
  audit: 'Contrôle du journal',
  supply: 'Lots et achats',
  stock: 'Stock',
  rotation: 'Ventes directes',
  margin: 'Lots et ventes',
  commercial: 'Journal commercial',
  clients: 'Créances clients',
};
// Digit-free prose can truncate an alphanumeric lot code. Never expand a
// prefix by guessing which lot was meant. Keep the full code in evidence.
function withoutLotFragments(advice: string, facts: Facts) {
  const prefixes = new Set<string>();
  for (const line of [facts.supply, facts.margin].join('\n').split('\n')) {
    const fields = line.split(' · ');
    const code = fields[2]?.replace(/^lot /, '');
    if (!fields[3]?.startsWith('DLC ') || !code) continue;
    const prefix = code.match(/^([A-Z]{2,})[-_]?\d/)?.[1];
    if (prefix && !['ODS', 'BOXUS'].includes(prefix)) prefixes.add(prefix);
  }
  return advice.replace(/\b[A-Z]{2,}\b/g, word => prefixes.has(word) ? '' : word)
    .replace(/ +([.,;])/g, '$1').replace(/ {2,}/g, ' ').trim();
}

export function renderBrief(facts: Facts, steps: Step[]) {
  const used = new Set<Key>();
  const sections: string[] = [];
  const evidence = (key: Key) => key === 'stock' ? facts.stock! : 'Depotek · ' + labels[key] + '\n' + facts[key];
  for (const step of steps.slice(0, 3)) {
    // Prose is the model's. Figures, units, dates and source labels are local.
    if (
      !step.advice.trim() ||
      /\p{N}/u.test(step.advice) ||
      !step.sources.length ||
      step.sources.some((key) => !keys.includes(key) || !facts[key])
    )
      continue;
    // A forecast never authorizes dispatch. No action endpoint is available here.
    const premature = /\b(?:sortie|expédi\w*|envoi|livr\w*|dispatch|ship\w*|deliver\w*)\b/iu.test(step.advice);
    const lines = [premature
      ? 'Vérifie le lot et confirme la commande avec le client avant toute sortie. Sans accord, cherche un autre acheteur.'
      : withoutLotFragments(step.advice,facts)];
    for (const key of step.sources) {
      if (used.has(key)) continue;
      used.add(key);
      lines.push(evidence(key));
    }
    sections.push(lines.join('\n'));
  }
  // A rejected model step must never hide an imminent expiry behind a cash suggestion.
  if (sections.length && facts.supply?.includes(' · DLC ') && !used.has('supply')) {
    sections.unshift(evidence('supply'));
  }
  const unavailable = keys.filter((k) => !facts[k]).map((k) => labels[k]);
  if (!sections.length) {
    sections.push('Je ne peux pas classer les priorités pour le moment.');
    for (const k of keys) if (facts[k]) sections.push(evidence(k));
  }
  if (unavailable.length) sections.push('Données non vérifiées · ' + unavailable.join(', '));
  return sections.join('\n\n');
}
