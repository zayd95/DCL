import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, type Lot, type Sale } from '../src/hub/pilot/model';
import { decide } from '../src/hub/pilot/decisions';
const date = '2026-12-12';
const review = {
  revision: 1,
  owner: 'ODS',
  payer: 'ODS',
  expected: 10,
  fees: 100,
  evidence: 'doc',
  date,
  by: 'Finance',
};
const sale: Sale = {
  clientId: 'x',
  client: 'Acheteur',
  issued: date,
  eligible: true,
  uniqueClient: true,
  settled: true,
  ref: 'F1',
  qty: 4,
  amount: 440,
  paid: 440,
  due: date,
};
const lot: Lot = {
  id: 'A',
  productId: 'p',
  lot: 'A',
  product: 'Poulet',
  unit: 'carton',
  supplier: null,
  container: null,
  invoice: null,
  expiry: '2026-12-15',
  stock: 6,
  received: 10,
  cost: 90,
  reviews: [review],
  sales: [sale],
};
const row = (patch: Partial<Lot> = {}) => analyse({ ...lot, ...patch }, date);
const plan = (patch: Partial<Lot> = {}) => decide([row(patch)], date);
test('DLC et volume quotidien avant expiration', () => {
  const [d] = plan().items;
  assert.equal(d.amount, 600);
  assert.match(d.action, /2 cartons par jour/);
  assert.match(d.action, /Acheteur/);
  assert.match(d.why, /F1/);
});
test('aucune vente le jour de DLC ou après', () => {
  for (const expiry of [date, '2026-12-11'])
    assert.deepEqual(
      plan({ expiry }).items.map((d) => d.kind),
      ['hold'],
    );
});
test('écart physique, réception incohérente ou coût incertain', () => {
  for (const patch of [
    { stock: 5 },
    { received: 0 },
    { cost: null },
    { reviews: [] },
    { reviews: [{ ...review, expected: 9 }] },
  ])
    assert.ok(!plan(patch).items.some((d) => d.kind === 'sell'));
});
test('écarter client inactif, en retard, historique incertain ou ancien', () => {
  for (const change of [
    { eligible: false },
    { uniqueClient: false },
    { issued: undefined },
    { issued: '2026-12-13' },
    { issued: '2026-09-12' },
    { clientId: undefined },
    { settled: false },
    { paid: 439 },
  ]) {
    assert.doesNotMatch(
      plan({ sales: [{ ...sale, ...change }] }).items[0].action,
      /Acheteur/,
    );
  }
});
test('historique hors filtre sans mélanger sociétés, produits ou unités', () => {
  const target = row({ sales: [], stock: 10 });
  for (const patch of [
    { productId: 'other' },
    { unit: 'kg' },
    { reviews: [{ ...review, owner: 'BOXUS' }] },
  ]) {
    assert.doesNotMatch(
      decide([target], date, [row(patch)]).items[0].action,
      /Acheteur/,
    );
  }
  assert.match(decide([target], date, [row()]).items[0].action, /Acheteur/);
});
test('une perte masquée par la marge positive du lot', () => {
  const a = row({
    sales: [
      { ...sale, qty: 2, paid: 150, amount: 150 },
      { ...sale, ref: 'F2', qty: 2, paid: 290, amount: 290 },
    ],
  });
  assert.equal(a.margin, 40);
  const loss = decide([a], date).items.find((d) => d.kind === 'loss')!;
  assert.equal(loss.amount, 50);
  assert.doesNotMatch(loss.why, /F2/);
});
test('pas de double compte des reçus sur une facture mixte', () => {
  for (let paid = 0; paid <= 440; paid++) {
    const first = Math.round(paid * 0.4);
    const parts = [176, 264].map((amount, i) =>
      row({
        id: String(i),
        sales: [
          {
            ...sale,
            amount,
            paid: i ? paid - first : first,
            shared: true,
            receipts: [{ date, ref: 'R', method: 'cash', amount: paid }],
          },
        ],
      }),
    );
    assert.equal(decide(parts, date).due7, 440 - paid);
  }
});
test('aujourd’hui à J+7 inclus, hors échu et J+8', () => {
  const rows = ['2026-12-11', date, '2026-12-19', '2026-12-20'].map((due, i) =>
    row({ id: String(i), sales: [{ ...sale, due, paid: 100 }] }),
  );
  const p = decide(rows, date);
  assert.equal(p.due7, 680);
  assert.equal(p.items.find((d) => d.kind === 'late')?.amount, 340);
});
test('rapprochement suspendu, total partiel et aucune relance', () => {
  const p = plan({ sales: [{ ...sale, due: '2026-12-11', paid: null }] });
  assert.ok(p.partial);
  assert.ok(p.items.some((d) => d.kind === 'payment'));
  assert.ok(!p.items.some((d) => ['late', 'sell'].includes(d.kind)));
});
test('identités distinctes malgré le même nom', () => {
  const rows = ['1', '2'].map((id) =>
    row({ id, sales: [{ ...sale, clientId: id, due: '2026-12-10', paid: 0 }] }),
  );
  assert.equal(
    decide(rows, date).items.filter((d) => d.kind === 'late').length,
    2,
  );
});
test('le payeur déclaré ne démontre aucune dette', () => {
  const d = plan({ reviews: [{ ...review, payer: 'BOXUS' }] }).items.find(
    (d) => d.kind === 'payer',
  )!;
  assert.equal(d.amount, 1000);
  assert.match(d.why, /dette non établie/);
});
test('urgence à trois jours avant un contrôle plus coûteux à neuf jours', () => {
  const later = row({ id: 'B', expiry: '2026-12-21', stock: 7 });
  assert.equal(decide([later, row()], date).items[0].id, 'A');
});
