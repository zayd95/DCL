import { fold } from './stockQuestion';

type Snapshot = {
  product?: string;
  unit?: string;
  reviews: { owner: string }[];
  sales?: { qty: number | string; issued?: string; commercial?: boolean }[];
};

// Only aggregated invoiced direct volumes go to private synthesis. No client,
// invoice, amount, payment, or commercial credit events leave the projection.
export function directSalesForAdvice(rows: Snapshot[], product?: string, entity?: string, now = new Date()) {
  const end = now.toISOString().slice(0, 10); // Dakar = UTC
  const start = new Date(now.valueOf() - 29 * 86400000).toISOString().slice(0, 10);
  const totals = new Map<string, { product: string; unit: string; qty: number }>();
  if (!Array.isArray(rows)) return;
  for (const row of rows) {
    if (!row.product || !row.unit || !Array.isArray(row.sales)) continue;
    if (product && !fold(row.product).includes(fold(product))) continue;
    if (entity && row.reviews[0]?.owner?.trim().toUpperCase() !== entity) continue;
    for (const line of row.sales) {
      if (line.commercial || !line.issued || !/^\d{4}-\d{2}-\d{2}$/.test(line.issued) || line.issued < start || line.issued > end) continue;
      const qty = Number(line.qty);
      if (!Number.isFinite(qty) || qty <= 0) return;
      const key = JSON.stringify([row.product,row.unit]);
      const item = totals.get(key) || { product:row.product, unit:row.unit, qty:0 };
      item.qty += qty;
      if (!Number.isFinite(item.qty)) return;
      totals.set(key,item);
    }
  }
  const range = start + ' au ' + end;
  return totals.size
    ? 'Depotek · factures de ventes directes rattachées aux lots, tous dépôts · ' + range + '\n'
       + [...totals.values()].map(({product,unit,qty})=>product + ' · ' + qty.toLocaleString('fr-FR') + ' ' + unit).join('\n')
       + '\nHors ventes non saisies et circuit des commerciaux. Ce ne sont pas des encaissements.'
    : 'Aucune vente directe rattachée à un lot trouvée dans ce périmètre · ' + range + '. Ne prouve pas une absence de demande.';
}
