/** Les chiffres de Vue groupe : ce qui est vrai, ce qui est de démonstration, ce qui est vendu sans facture. */
export type Chiffres = { stock_xof: number; sales_xof: number; due_xof: number; overdue_xof: number; cash_xof: number };
export type SocieteVue = Chiffres & { code: string; name: string; ready: boolean; cash_day: string | null; demo?: Omit<Chiffres, 'cash_xof'>; unbilled?: { qty: number; xof: number } };
export type VueGroupe = { month: string; companies: SocieteVue[]; total: Chiffres; between: { from: string; to: string; balance_xof: number; invoices: number }[] };
export const MONTANTS: ['stock_xof' | 'sales_xof' | 'due_xof' | 'cash_xof', string][] = [['stock_xof', 'Stock'], ['sales_xof', 'Factures du mois'], ['due_xof', 'À encaisser'], ['cash_xof', 'Caisse']];

const sans = (x: Chiffres, d: Partial<Chiffres>): Chiffres => ({ stock_xof: x.stock_xof - (d.stock_xof ?? 0), sales_xof: x.sales_xof - (d.sales_xof ?? 0), due_xof: x.due_xof - (d.due_xof ?? 0), overdue_xof: x.overdue_xof - (d.overdue_xof ?? 0), cash_xof: x.cash_xof });
/** Les montants d'une société sans la démo (la caisse ne la compte déjà pas). */
export const vrai = (c: SocieteVue) => sans(c, c.demo ?? {});
/** Le total du groupe sans la démo, et ce qui s'est vendu sans facture. */
export const ensemble = ({ companies, total }: VueGroupe) => {
  const somme = (k: keyof Omit<Chiffres, 'cash_xof'>) => companies.reduce((s, c) => s + (c.demo?.[k] ?? 0), 0);
  const d = { stock_xof: somme('stock_xof'), sales_xof: somme('sales_xof'), due_xof: somme('due_xof'), overdue_xof: somme('overdue_xof') };
  return { ...sans(total, d), demo: Object.values(d).some((n) => n > 0), sansFacture: { qty: companies.reduce((s, c) => s + (c.unbilled?.qty ?? 0), 0), xof: companies.reduce((s, c) => s + (c.unbilled?.xof ?? 0), 0) } };
};
