// These are ledger capabilities, not words the operator must use.
export const actions = [
  'continue',
  'rep_payment',
  'rep_issue',
  'rep_account',
  'rep_list',
  'receivables',
  'reception',
  'transfert',
  'vente',
  'encaissement',
  'clarify',
  'other',
] as const;
export const keys = [
  'person',
  'amount',
  'qty',
  'price',
  'product',
  'lot',
  'depot',
  'from',
  'to',
  'ref',
  'method',
  'terms',
] as const;
export const values = [
  'literal',
  'especes',
  'cheque',
  'wave',
  'orange_money',
  'virement',
  'credit',
  'deposit',
] as const;
