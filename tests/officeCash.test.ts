import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { cashDifference, dakarDay, dayBounds, sumPaymentMethods } from '../src/hub/office/cash';

test('Dakar day uses UTC, with an exclusive upper bound, including year rollover', () => {
  assert.equal(dakarDay(new Date('2027-01-01T01:00:00+02:00')), '2026-12-31');
  assert.deepEqual(dayBounds('2026-12-31'), ['2026-12-31T00:00:00.000Z', '2027-01-01T00:00:00.000Z']);
  assert.throws(() => dayBounds('2026-02-30'), /Date invalide/);
});

test('partial receipts sum by method, never pooling cheques with banknotes', () => {
  const totals = sumPaymentMethods([
    { method: 'especes', amount_xof: 100000 }, { method: 'especes', amount_xof: 50000 },
    { method: 'cheque', amount_xof: 300000 }, { method: 'wave', amount_xof: 40000 },
  ]);
  assert.equal(totals.get('especes'), 150000);
  assert.equal(totals.get('cheque'), 300000);
  assert.equal(cashDifference('145000', totals.get('especes')!), -5000);
  assert.equal(cashDifference('150000', totals.get('especes')!), 0);
  assert.equal(cashDifference('155000', totals.get('especes')!), 5000);
  assert.equal(cashDifference('', 150000), null);
  assert.equal(cashDifference('0', 150000), -150000);
  assert.throws(() => sumPaymentMethods([{ method: 'especes', amount_xof: -1 }]), /non vérifiable/);
});
