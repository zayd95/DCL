import type { Receipt } from './control';
import { summary, type Snapshot } from '../screens/repLedger';
import { fmt } from './decisions';

export function checkBooks(rows: Receipt[], book: Snapshot, today: string) {
  const audit: string[] = [],
    finance: string[] = [],
    sales: string[] = [];
  const refs = new Map<string, Receipt[]>();
  let cheques = 0;
  for (const row of rows) {
    const label = [row.day, row.source, row.document, fmt(row.amount)].join(
      ' · ',
    );
    const ref = row.ref?.trim().toUpperCase();
    if (!ref) audit.push('Référence à compléter · ' + label);
    else {
      const group = refs.get(ref) ?? [];
      group.push(row);
      refs.set(ref, group);
    }
    if (row.method === 'cheque') {
      cheques += row.amount;
      finance.push(
        'Vérifier le crédit bancaire · ' +
          (ref || 'sans référence') +
          ' · ' +
          label,
      );
    }
  }
  for (const [ref, group] of refs)
    if (group.length > 1)
      audit.push(
        ref +
          ' · vérifier la ventilation ou le doublon · ' +
          group
            .map((r) => r.source + ' / ' + r.document + ' / ' + fmt(r.amount))
            .join(' · '),
      );
  let due = 0,
    advance = 0;
  for (const account of book.accounts) {
    const s = summary(account, book.events, today);
    due += Math.max(0, s.balance);
    advance += Math.max(0, -s.balance);
    if (s.late)
      sales.push(
        account.name +
          ' · ' +
          fmt(s.late) +
          ' en retard · ' +
          s.entries
            .filter((e) => e.outstanding && e.due && e.due < today)
            .map((e) => e.ref)
            .join(', '),
      );
    if (s.check)
      sales.push(
        account.name +
          ' · ' +
          s.check +
          ' cartons à justifier · vérifier les ventes et les retours.',
      );
    if (s.room !== null && s.room <= 0)
      sales.push(account.name + ' · plafond atteint, cartons confiés inclus.');
    const outstanding = s.entries.reduce((n, e) => n + e.outstanding, 0);
    if (outstanding !== Math.max(0, s.balance))
      audit.push(account.name + ' · solde et débits ouverts à rapprocher.');
  }
  return { finance, audit, sales, cheques, due, advance };
}
