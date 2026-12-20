const depot = new URLSearchParams(location.search).has('depot');
export const SUPABASE_URL = 'https://invalid.invalid';
export const canSeeFinance = (role: string) => ['manager', 'cfo', 'admin'].includes(role);
export const canManage = (role: string) => ['manager', 'admin'].includes(role);
export const ROLE_LABEL = {};
const blocked = () => {
  throw Error('Hors périmètre de la préversion. Aucune écriture.');
};
export const uploadDocument = blocked;
const account = { id: 'rep-1', name: 'Malick Test', ceiling: 0 };
const goods = {
  account: account.id,
  price: 20000,
  product: 'Thon',
  depot: 'FOIRE',
  lot: 'T1',
  stamp: '2026-01-15',
  outstanding: 0,
};
export async function rpc(fn: string) {
  if (!depot && fn === 'pilot_snapshot')
    return lots.map((l) => ({
      id: l.lot_id,
      reviews: [{ owner: l.lot_id === 'F1' ? 'BOXUS' : 'ODS', payer: 'BOXUS' }],
    }));
  if (!depot && fn === 'rep_snapshot')
    return {
      accounts: [account],
      stock: [],
      events: [
        { ...goods, kind: 'deposit', id: 1, ref: 'D1', qty: 40, held: 30, amount: 0 },
        {
          ...goods,
          kind: 'sold',
          id: 2,
          ref: 'R1',
          parent: 'D1',
          qty: 10,
          held: 0,
          amount: 200000,
          outstanding: 200000,
        },
      ],
    };
  return blocked();
}
const lots = [
  {
    depot_code: 'ALM2',
    product_name: 'Thon',
    lot_id: 'A1',
    lot_number: 'A1',
    quantity: 17,
    unit_type: 'carton',
  },
  {
    depot_code: 'ALM2',
    product_name: 'Sole',
    lot_id: 'A2',
    lot_number: 'A2',
    quantity: 6,
    unit_type: 'carton',
  },
  {
    depot_code: 'FOIRE',
    product_name: 'Sole',
    lot_id: 'F1',
    lot_number: 'F1',
    quantity: 41,
    unit_type: 'carton',
  },
];
export const supabase = {
  auth: { getSession: async () => ({ data: { session: { access_token: 'fixture-isolated-direction' } } }) },
  functions: {
    invoke: async () => ({
      error: { message: 'Service documentaire externe déconnecté pour la préversion.' },
    }),
  },
  from(name: string) {
    if (name !== 'v_stock_lots') return blocked();
    return {
      select: () => ({
        is: () => ({ gt: () => ({ limit: async () => ({ data: lots, count: lots.length, error: null }) }) }),
      }),
    };
  },
};
