import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  combinedDebts,
  collectionAnswer,
  repAnswer,
  repIntent,
  repMemory,
  preset,
  attention,
  type RepPlan,
} from '../src/hub/brain/repDesk';
import { synchronizer, type Row } from '../src/hub/brain/sync';
import type { Snapshot, Entry } from '../src/hub/screens/repLedger';
const a = { id: 'a', name: 'Moussa Fall', ceiling: 1000000 };
const entry = {
  account: a.id,
  stamp: '2025-01-01',
  due: '2025-01-10',
  qty: 0,
  held: 0,
  price: 0,
  outstanding: 0,
};
const book: Snapshot = {
  accounts: [a],
  events: [
    {
      ...entry,
      id: 3,
      ref: 'DV',
      kind: 'deposit',
      qty: 20,
      held: 12,
      amount: 0,
      price: 15000,
      lot: 'P-01',
      depot: 'FOIRE',
    },
    { ...entry, id: 2, ref: 'V1', kind: 'cash', amount: -100000, method: 'wave' },
    {
      ...entry,
      id: 1,
      ref: 'B1',
      kind: 'credit',
      amount: 500000,
      price: 10000,
      qty: 50,
      outstanding: 400000,
    },
  ] as Entry[],
  stock: [{ lot: 'lot-id', depot: 'foire-id', label: 'Foie · P-01 · CT01 · FOIRE', qty: 200 }],
};
const profile = { id: a.id, name: a.name };
function turn(text: string, prev?: RepPlan, b = book) {
  assert.ok(repIntent(text, prev), text);
  return repAnswer(text, b, prev);
}
test('Commercials are distinct from simulations and direct invoices. Debt and exposure are not added together', () => {
  for (const text of [
    'Moussa veut 10 cartons à 15000',
    'Facture Moussa',
    'Un client direct a versé 50000',
    'Brief commercial',
  ])
    assert.equal(repIntent(text, profile), false);
  assert.match(attention(book)!, /400.000 F en retard/);
  assert.deepEqual(turn('Mes commerciaux').options, ['Compte commercial Moussa Fall']);
  const profileAnswer = turn('Combien me doit Moussa ?');
  assert.match(profileAnswer.text, /400.000 F dus/);
  assert.match(profileAnswer.text, /12 cartons confiés/);
  assert.match(profileAnswer.text, /420.000 F disponibles/);
  assert.deepEqual(profileAnswer.plan, profile);
  assert.match(turn('Ses versements', profile).text, /Wave/);
  assert.equal(turn('Il a déjà versé combien ?', profile).plan?.kind, undefined);
});
test('A spoken instalment can be corrected, revised against fresh figures and become an advance', () => {
  const cash = turn('Il a versé une tranche de cinq cent mille par Wave', profile);
  assert.match(cash.text, /100.000 F d’avance/);
  const fixed = turn('Non, cent cinquante mille', cash.plan);
  assert.deepEqual(preset(fixed.plan!, book), { amount: '150000', method: 'wave' });
  assert.match(turn('par chèque', fixed.plan).text, /banque/);
  const fresh = turn('Reprends le dossier commercial', fixed.plan, { ...book, events: [book.events[2]] });
  assert.match(fresh.text, /350.000 F dus/);
  assert.equal(turn('Je confirme', fresh.plan).plan?.amount, 150000);
  assert.equal(turn('Non, -20', fresh.plan).plan, undefined);
  assert.equal(turn('Il a versé 100 ou 200', profile).plan, undefined);
  assert.equal(turn('Il a pris 10 cartons et a versé 5 000', profile).plan, undefined);
});
test('Commercial issues must choose the debt trigger, price and lot', () => {
  const pending = turn('Moussa a pris quarante cartons');
  assert.ok(pending.plan?.undecided);
  assert.throws(() => preset(pending.plan!, book));
  const deposit = turn('À la revente', pending.plan);
  assert.equal(deposit.plan?.kind, 'deposit');
  const priced = turn('à 19 500', deposit.plan);
  assert.match(priced.text, /Plafond dépassé/);
  const tagged = turn('Lot P-01 à Foire', priced.plan);
  assert.deepEqual(preset(tagged.plan!, book), { qty: '40', price: '19500', stock: 'lot-id|foire-id' });
  assert.equal(turn('Dès la sortie', pending.plan).plan?.kind, 'credit');
  assert.equal(turn('Moussa prend 30 cartons à crédit').plan?.qty, 30);
});
test('Only a single matching deposit with enough cartons can be sold or returned', () => {
  const sold = turn('Moussa a vendu 10 cartons');
  assert.equal(sold.plan?.parent, '3');
  assert.match(sold.text, /550.000 F dus/);
  assert.deepEqual(preset(turn('Il a rendu 5 cartons', profile).plan!, book), { parent: '3', qty: '5' });
  assert.equal(turn('Il a revendu 13 cartons', profile).plan, undefined);
  assert.throws(() => preset(sold.plan!, { ...book, events: [] }));
  const multiple = { ...book, events: [...book.events, { ...book.events[0], id: 4, lot: 'P-02' }] };
  const pending = turn('Il a vendu 10 cartons', profile, multiple);
  assert.match(pending.text, /Plusieurs bons/);
  assert.throws(() => preset(pending.plan!, multiple));
  assert.equal(turn('lot P-02', pending.plan, multiple).plan?.parent, '4');
});
test('Unknown account, similar names, new account and duplicate prevention', () => {
  const ambiguous = { ...book, accounts: [a, { ...a, id: 'b', name: 'Moussa Ndiaye' }] };
  assert.equal(turn('Moussa a versé 5000', undefined, ambiguous).plan, undefined);
  assert.equal(turn('Moussa Ndiaye a versé 5000').plan, undefined);
  assert.equal(turn('Compte commercial Moussa Fall', undefined, ambiguous).plan?.id, 'a');
  assert.equal(turn('Compte commercial Alpha').plan, undefined);
  assert.deepEqual(preset(turn('Ajoute un commercial Alpha Sow').plan!, book), { name: 'Alpha Sow' });
  assert.equal(turn('Ajoute le commercial Moussa Fall').plan, undefined);
});
function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => {
      values.set(k, v);
    },
    removeItem: (k: string) => {
      values.delete(k);
    },
  };
}
test('Two independent devices, conflict and remote selection, tombstones and private scope', async () => {
  const rows = new Map<string, Row>();
  const remote = {
    read: async () => [...rows.values()],
    write: async (row: Row, previous?: string) => {
      assert.equal(rows.get(row.slot)?.revision, previous);
      rows.set(row.slot, row);
    },
  };
  function device(scope = 'scope') {
    const db = storage();
    db.setItem('oury.cash.' + scope, 'private');
    return { sync: synchronizer(scope, db, remote), memory: repMemory(scope, () => db) };
  }
  const first = device(),
    second = device(),
    other = device('different-role');
  const plan: RepPlan = { ...profile, kind: 'cash', amount: 100000, method: 'wave' };
  first.memory.put(plan);
  await first.sync();
  assert.deepEqual([...rows.keys()], ['rep']);
  await second.sync();
  assert.deepEqual(second.memory.get(), plan);
  await other.sync();
  assert.equal(other.memory.get(), undefined);
  first.memory.put({ ...plan, amount: 200000 });
  second.memory.put({ ...plan, amount: 150000 });
  await first.sync();
  assert.deepEqual(await second.sync(), ['rep']);
  assert.equal(second.memory.get()?.amount, 150000);
  await second.sync(true, 'remote');
  assert.equal(second.memory.get()?.amount, 200000);
  second.memory.put();
  await second.sync();
  await first.sync(true);
  assert.equal(rows.get('rep')?.payload, null);
  assert.equal(first.memory.get(), undefined);
});

test('Collections include both ledgers without netting a commercial advance or counting unsold goods', () => {
  assert.ok(combinedDebts('Qui me doit de l’argent ?'));
  const combined = collectionAnswer(
    {
      ...book,
      accounts: [a, { ...a, id: 'b', name: 'Ali' }],
      events: [...book.events, { ...book.events[1], account: 'b' }],
    },
    [{ client_name: 'Boucherie', balance_xof: 25000, overdue_xof: 15000 }],
  );
  assert.match(combined.text, /Commerciaux · 400.000 F/);
  assert.match(combined.text, /Clients directs · 25.000 F/);
  assert.match(collectionAnswer(undefined, []).text, /Commerciaux · lecture indisponible/);
  assert.match(turn('Il a versé 10000 reçu V1', profile).text, /déjà/);
});
