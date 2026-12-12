import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkBooks } from '../src/hub/pilot/agents';
import type { Entry } from '../src/hub/screens/repLedger';
const row = {
  day: '2026-12-12',
  source: 'Client',
  document: 'F1',
  ref: 'ABB',
  method: 'cheque',
  amount: 500,
};
test('Chèques et références répétées restent à vérifier', () => {
  const result = checkBooks(
    [row, { ...row, ref: ' abb ', method: 'wave' }, { ...row, ref: null }],
    { accounts: [], stock: [], events: [] },
    row.day,
  );
  assert.equal(result.cheques, 1000);
  assert.equal(result.audit.length, 2);
  assert.equal(result.finance.length, 2);
});
test('Une avance ne masque pas la dette d’un autre commercial', () => {
  const result = checkBooks(
    [],
    {
      accounts: ['a', 'b'].map((id) => ({ id, name: id, ceiling: 0 })),
      stock: [],
      events: [
        {
          account: 'a',
          held: 0,
          price: 0,
          amount: 700,
          outstanding: 700,
          due: '2026-12-11',
          ref: 'A',
        },
        { account: 'b', held: 0, price: 0, amount: -800, outstanding: 0 },
      ] as Entry[],
    },
    row.day,
  );
  assert.equal(result.advance, 800);
  assert.equal(result.due, 700);
  assert.equal(result.sales.length, 1);
  assert.equal(result.audit.length, 0);
});
