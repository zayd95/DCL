export const METHODS: Record<string, string> = {
  especes: 'Espèces', wave: 'Wave', orange_money: 'Orange Money',
  virement: 'Virement', cheque: 'Chèque', autre: 'Autre',
};

export type CashPayment = {
  id: string; amount_xof: number; method: string; paid_at: string;
  reference: string | null;
  invoices: { number: string; clients: { name: string } };
};

export function dakarDay(now = new Date()) {
  return now.toISOString().slice(0, 10); // Dakar uses UTC year round.
}

export function dayBounds(day: string) {
  const start = new Date(day + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(start.getTime()) || dakarDay(start) !== day)
    throw new Error('Date invalide.');
  const end = new Date(start.getTime() + 86_400_000);
  return [start.toISOString(), end.toISOString()] as const;
}

export function sumPaymentMethods(rows: ReadonlyArray<Pick<CashPayment, 'method' | 'amount_xof'>>) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const amount = Number(row.amount_xof);
    const sum = (totals.get(row.method) ?? 0) + amount;
    if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(sum))
      throw new Error('Montant non vérifiable.');
    totals.set(row.method, sum);
  }
  return totals;
}

export function cashDifference(raw: string, expected: number) {
  const amount = Number(raw);
  return /^\d+$/.test(raw) && Number.isSafeInteger(amount) ? amount - expected : null;
}
