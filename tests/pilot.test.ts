import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyse,
  projection,
  priorities,
  type Lot,
} from '../src/hub/pilot/model.ts';
const date = '2026-12-12';
const lot: Lot = {
  id: '1',
  lot: 'L',
  container: null,
  invoice: null,
  supplier: null,
  product: 'Test',
  unit: 'kg',
  expiry: null,
  received: 100,
  stock: 40,
  cost: 45,
  reviews: [
    {
      owner: 'A',
      payer: 'B',
      expected: 102,
      fees: 500,
      evidence: 'R1',
      revision: 1,
      by: 'Finance',
      date,
    },
  ],
  sales: [
    {
      ref: 'FV',
      client: 'C',
      qty: 60,
      paid: 2000,
      amount: 3600,
      due: '2026-12-11',
    },
  ],
};
test('marge et exposition distinctes', () => {
  const a = analyse(lot, date);
  assert.equal(a.margin, 600);
  assert.equal(a.late, 1600);
  assert.equal(a.landed, 50);
  assert.deepEqual(projection(a, 35), { floor: 35, profit: 0 });
  assert.deepEqual(a.flags, [
    'Paiement intersociétés',
    'Écart de réception',
    'Retard client',
  ]);
});
test('écart, coût absent ou DLC dépassée suspend la simulation', () => {
  for (const patch of [
    { cost: null },
    { reviews: [] },
    { stock: 39 },
    { expiry: '2026-12-11' },
  ])
    assert.equal(projection(analyse({ ...lot, ...patch }, date), 90), null);
});
test('facture partagée, un seul rappel', () => {
  const a = analyse(lot, date);
  const [c] = priorities([a, { ...a, id: '2' }], date);
  assert.equal(c.amount, 3200);
  assert.equal(c.refs.size, 1);
});
test('échéance du jour et paiement non rapproché', () => {
  assert.equal(analyse(lot, '2026-12-11').late, 0);
  const a = analyse({ ...lot, sales: [{ ...lot.sales[0], paid: null }] }, date);
  assert.equal(a.due, null);
  assert.equal(priorities([a], date).length, 0);
});
