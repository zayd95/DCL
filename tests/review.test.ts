import test from 'node:test';
import assert from 'node:assert/strict';
import { edition, receipts, supply, reviewText } from '../src/hub/brain/review';
import { collectBrief } from '../src/hub/brain/brief';
import { briefInput } from '../backend/brief';

test('Dakar Friday handover and next daily edition across year boundary', () => {
  const before = edition(new Date('2027-01-01T15:59:59Z'));
  const friday = edition(new Date('2027-01-01T16:00:00Z'));
  assert.equal(before.weekly, false);
  assert.equal(friday.start, '2026-12-26');
  assert.notEqual(before.id, friday.id);
  assert.equal(edition(new Date('2027-01-02T00:00Z')).weekly, false);
});
const day = '2026-12-25';
const row = {
  day,
  source: 'Client confidentiel',
  document: 'SECRET',
  ref: 'secret',
  method: 'especes',
  amount: 12000,
};
test('Payments by channel, duplicate references require review, no raw identifiers', () => {
  const result = receipts(
    [row, { ...row, method: 'cheque', amount: 7000 }, { ...row, method: 'wave', amount: 3500, ref: 'B' }],
    day,
    day,
  );
  assert.match(
    result.payments.replace(/\s/g, ' '),
    /espèces 12 000 F .*hors chèques 3 500 F .*confirmer 7 000 F/,
  );
  assert.match(result.audit, /1 point/);
  assert.doesNotMatch(JSON.stringify(result), /secret|confidentiel/i);
  assert.ok(briefInput.safeParse({ facts: result, previous: [] }).success);
});
test('Missing or inconsistent journal never implies zero cash', async () => {
  for (const bad of [{ amount: -1 }, { day: '2026-12-24' }, { method: 'unknown' }, { amount: 1.25 }]) {
    assert.throws(() => receipts([{ ...row, ...bad }], day, day));
  }
  const facts = await collectBrief(
    {
      lots: async () => [],
      stock: async () => [],
      book: async () => ({ accounts: [], events: [], stock: [] }),
      debts: async () => [],
      receipts: async () => {
        throw Error('offline');
      },
    },
    day,
  );
  assert.equal(facts.payments, undefined);
  assert.match(reviewText(edition(), facts), /Versements enregistrés\*\*\nLecture indisponible/);
});
test('Expired lots take precedence over purchasing opportunities', () => {
  const lot = {
    id: 'a',
    lot: 'A',
    product: 'Test',
    unit: 'carton',
    supplier: null,
    container: null,
    invoice: null,
    expiry: day,
    received: 5,
    cost: null,
    stock: 5,
    sales: [],
    reviews: [],
  };
  assert.match(
    supply([{ ...lot, expiry: null }, { ...lot, expiry: '2026-12-27' }, lot], day),
    /^Non affecté · Test · A · DLC 2026-12-25 · isole.*\n.*rapproche.*\nDLC manquantes/,
  );
});

test('An invalid model step cannot hide a time-critical lot behind collection advice',async()=>{
  const {renderBrief}=await import('../src/hub/brain/brief');
  const text=renderBrief({supply:'ODS · Poulet · REG01 · DLC 2026-12-30',commercial:'Journal vérifié'},[
    {advice:'Vends 999 cartons.',sources:['supply']},
    {advice:'Vérifie les règlements.',sources:['commercial']},
  ]);
  assert.ok(text.indexOf('REG01')>=0 && text.indexOf('REG01')<text.indexOf('règlements'));
  assert.doesNotMatch(text,/999/);
});

test('Keep complete lot codes in evidence even when advice strips the digits',async()=>{
  const {renderBrief}=await import('../src/hub/brain/brief');
  const text=renderBrief({supply:'ODS · Poulet · REG01 · DLC 2026-12-30\nODS · Poulet · REG02 · DLC 2026-12-31'},[
    {advice:'Pour le poulet ODS REG, vérifie la demande.',sources:['supply']},
  ]);
  assert.match(text,/^Pour le poulet ODS, vérifie/);
  assert.match(text,/REG01/);
  assert.match(text,/REG02/);
});
