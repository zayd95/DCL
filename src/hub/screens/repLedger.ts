export const names = {
  create: 'Nouveau commercial',
  credit: 'Sortie à crédit',
  deposit: 'Dépôt-vente',
  sold: 'Revente déclarée',
  return: 'Retour au dépôt',
  cash: 'Versement',
  opening: 'Dette initiale',
  advance: 'Avance initiale',
};
export type Kind = keyof typeof names;
export type Account = { id: string; name: string; ceiling: number };
export type Entry = {
  account: string;
  id: number;
  kind: Kind;
  ref: string;
  parent: string | null;
  amount: number;
  balance: number;
  qty: number;
  price: number;
  held: number;
  outstanding: number;
  due: string | null;
  stamp: string;
  lot: string;
  container: string;
  product: string;
  depot: string;
  by: string;
  method: string;
  expiry: string | null;
};
export type Snapshot = {
  accounts: Account[];
  events: Entry[];
  stock: { lot: string; depot: string; label: string; qty: number }[];
};
export function summary(account: Account, events: Entry[], today: string) {
  const entries = events.filter((e) => e.account === account.id);
  let balance = 0,
    late = 0,
    held = 0,
    value = 0,
    check = 0;
  for (const e of entries) {
    balance += e.amount;
    held += e.held;
    value += e.held * e.price;
    if (e.due && e.due < today) late += e.outstanding;
    if (
      e.held &&
      ((e.due && e.due <= today) || (e.expiry && e.expiry <= today))
    )
      check += e.held;
  }
  return {
    ...account,
    entries,
    balance,
    late,
    held,
    value,
    check,
    room: account.ceiling ? account.ceiling - balance - value : null,
  };
}
