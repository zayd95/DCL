export type Sale = {
  commercial?: boolean;
  clientId?: string;
  issued?: string;
  eligible?: boolean;
  settled?: boolean;
  uniqueClient?: boolean;
  ref: string;
  client: string;
  amount: number;
  qty: number;
  paid: number | null;
  due: string;
  shared?: boolean;
  receipts?: {
    date: string;
    ref: string | null;
    amount: number;
    method: string;
  }[];
};
export type Review = {
  owner: string;
  payer: string;
  expected: number;
  fees: number;
  evidence: string;
};
export type Lot = {
  id: string;
  company?: string;
  lot: string;
  productId?: string;
  product: string;
  unit: string;
  supplier: string | null;
  container: string | null;
  invoice: string | null;
  expiry: string | null;
  received: number;
  cost: number | null;
  held?: number;
  stock: number;
  sales: Sale[];
  reviews: (Review & { revision: number; date: string; by: string })[];
};
export const sum = <T>(xs: T[], get: (x: T) => number) =>
  xs.reduce((v, x) => v + get(x), 0);
export function analyse(l: Lot, today: string) {
  const review = l.reviews[0];
  const sold = sum(l.sales, (s) => s.qty),
    revenue = sum(l.sales, (s) => s.amount);
  const valid = l.sales.every(
    (s) => s.paid !== null && s.paid >= 0 && s.paid <= s.amount,
  );
  const paid = valid ? sum(l.sales, (s) => s.paid!) : null;
  const due = paid === null ? null : revenue - paid;
  const late = valid
    ? sum(l.sales, (s) => (s.due < today ? s.amount - s.paid! : 0))
    : null;
  const variance = Math.round((l.received - l.stock - (l.held ?? 0) - sold) * 1000) / 1000;
  const cost =
    review && l.cost && l.cost > 0 && l.received > 0 && review.fees >= 0
      ? l.cost + review.fees / l.received
      : null;
  const margin = cost === null ? null : Math.round(revenue - sold * cost);
  const days = l.expiry
    ? Math.round((Date.parse(l.expiry) - Date.parse(today)) / 86400000)
    : null;
  const flags: string[] = [];
  if (!valid) flags.push('Paiement à rapprocher');
  if (variance) flags.push('Stock à expliquer');
  if (days !== null && days <= 15 && l.stock > 0)
    flags.push(
      days < 0 ? 'DLC dépassée' : days === 0 ? 'DLC aujourd’hui' : 'DLC proche',
    );
  if (review && review.owner !== review.payer)
    flags.push('Paiement intersociétés');
  if (review && review.expected !== l.received)
    flags.push('Écart de réception');
  if (
    cost !== null &&
    l.sales.some((s) => Math.round(s.qty * cost - s.amount) > 0)
  )
    flags.push('Vente sous le coût rendu');
  if (margin !== null && margin < 0) flags.push('Marge négative');
  if (late) flags.push('Retard client');
  if (!review) flags.push('Dossier à compléter');
  if (!l.cost || l.cost <= 0) flags.push('Coût manquant');
  return {
    ...l,
    review,
    sold,
    revenue,
    paid,
    due,
    late,
    variance,
    landed: cost,
    margin,
    flags,
    days,
    owner: review?.owner || l.company || 'Non affecté',
  };
}
export type Result = ReturnType<typeof analyse>;
export function projection(l: Result, price: number) {
  if (
    !l.landed ||
    !l.stock ||
    !!l.held ||
    l.variance ||
    !Number.isFinite(price) ||
    price < 0 ||
    (l.days !== null && l.days <= 0)
  )
    return null;
  const remaining = l.stock * l.landed - l.margin!;
  return {
    floor: Math.max(0, Math.ceil(remaining / l.stock)),
    profit: Math.round(price * l.stock - remaining),
  };
}

// Unique invoice numbers; only sum outstanding shares in the current selection.
export function priorities(rows: Result[], today: string) {
  const clients = new Map<
    string,
    {
      client: string;
      key: string;
      amount: number;
      oldest: string;
      id: string;
      refs: Set<string>;
    }
  >();
  for (const lot of rows) {
    if (lot.paid === null) continue;
    for (const s of lot.sales) {
      if (s.paid === null || s.due >= today || s.amount <= s.paid) continue;
      const key = s.clientId || s.client;
      const c = clients.get(key) ?? {
        client: s.client,
        key,
        amount: 0,
        oldest: s.due,
        id: lot.id,
        refs: new Set<string>(),
      };
      c.amount += s.amount - s.paid;
      c.refs.add(s.ref);
      if (s.due < c.oldest) {
        c.oldest = s.due;
        c.id = lot.id;
      }
      clients.set(key, c);
    }
  }
  return [...clients.values()].sort(
    (a, b) => b.amount - a.amount || a.oldest.localeCompare(b.oldest),
  );
}
