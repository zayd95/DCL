import test from 'node:test';
import assert from 'node:assert/strict';
import {
  salesQuestion,
  commercialReply,
  salesLeads,
} from '../src/hub/pilot/commercial';
import type { Entry, Snapshot } from '../src/hub/screens/repLedger';
const book: Snapshot = {
  accounts: [{ name: 'Moussa', id: 'm', ceiling: 1000000 }],
  stock: [],
  events: [
    {
      account: 'm',
      ref: 'B1',
      amount: 400000,
      outstanding: 250000,
      due: '2020-01-01',
      held: 0,
      price: 0,
    },
    {
      account: 'm',
      ref: 'V1',
      amount: -150000,
      outstanding: 0,
      held: 0,
      price: 0,
      method: 'cheque',
    },
    {
      account: 'm',
      ref: 'D1',
      amount: 0,
      outstanding: 0,
      held: 10,
      price: 15000,
      due: '2020-01-02',
    },
  ] as Entry[],
};
const ask = (s: string, data = book) =>
  commercialReply(salesQuestion(s)!, async <T>(fn: string) => {
    assert.ok(['rep_snapshot', 'pilot_snapshot'].includes(fn));
    return (fn === 'rep_snapshot' ? data : []) as T;
  });
test('Plafond avec versement partiel, dépôt et chèque', async () => {
  const r = (
    await ask('Moussa veut 50 cartons à 15 000 F le carton')
  ).replaceAll(' ', '');
  assert.match(r, /150000 F.*40 cartons/);
  assert.match(r, /compensation/);
  assert.match(r, /250000 F en retard/);
  assert.match(
    await ask('Moussa peut-il prendre 40 cartons à 15000 ?'),
    /après sortie · 0 F/,
  );
});
test('Avance et absence de plafond', async () => {
  const r = await ask('Moussa demande 5 cartons à 15000', {
    ...book,
    accounts: [{ ...book.accounts[0], ceiling: 0 }],
    events: [book.events[1]],
  });
  assert.match(r, /avance restante/);
  assert.match(r, /Aucun plafond/);
  assert.doesNotMatch(r, /Dépassement/);
});
test('Pas de montant implicite, de compte deviné ou de vente interceptée', async () => {
  assert.match(await ask('Moussa veut 4 cartons pour 100000'), /unitaire/);
  assert.match(await ask('Compte commercial Mous'), /introuvable/);
  assert.equal(salesQuestion('Vends 20 cartons à Moussa à 15 000'), null);
  assert.equal(salesQuestion('Audit'), null);
});
test('Le brief distingue retards et retours', async () => {
  const r = await ask('Brief commercial');
  assert.match(r, /B1/);
  assert.match(r, /retour de 10 cartons/);
});
import { type Lot, type Sale } from '../src/hub/pilot/model';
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
test('Piste traçable et filtrée sur le produit', () => {
  assert.match(salesLeads([lot], date, 'poulet'), /Acheteur/);
  assert.doesNotMatch(salesLeads([lot], date, 'poisson'), /Acheteur/);
  assert.equal(salesQuestion('À qui vendre du poulet ?')?.kind, 'buyers');
});
test('Aucun transfert de clientèle, lot expiré ou paiement ambigu', () => {
  const other = {
    ...lot,
    stock: 0,
    received: 4,
    reviews: [{ ...review, owner: 'BOXUS', expected: 4 }],
  };
  assert.doesNotMatch(
    salesLeads([other, { ...lot, sales: [], stock: 10 }], date),
    /Acheteur/,
  );
  for (const patch of [
    { commercial: true },
    { settled: false },
    { uniqueClient: false },
    { issued: '2020-01-01' },
    { eligible: false },
  ])
    assert.doesNotMatch(
      salesLeads([{ ...lot, sales: [{ ...sale, ...patch }] }], date),
      /Acheteur/,
    );
  assert.doesNotMatch(salesLeads([{ ...lot, expiry: date }], date), /Acheteur/);
});
