import test from 'node:test';
import assert from 'node:assert/strict';
import { headers, inspect, sampleSheet, execute } from '../src/hub/brain/stockStudy';
import { stockQuestion } from '../src/hub/brain/stockQuestion';
import { readSheet } from '../src/hub/brain/studyFiles';
const study = (grid: string[][], days = 7) =>
  execute(inspect({ name: 'test', grid }), days, async () => {}, new Date('2026-12-19'));
test('Bounded forecast, separate count variances and five trace entries', async () => {
  const log: string[] = [];
  const s = await execute(
    inspect(sampleSheet),
    7,
    async (v) => {
      log.push(v);
    },
    new Date('2026-12-19'),
  );
  assert.equal(log.length, 5);
  assert.equal(s.days, 31);
  assert.deepEqual(
    s.gaps.map((r) => r.diff),
    [-11, 3],
  );
  assert.equal(s.estimates.length, 6);
  assert.equal(s.restored.length, 1);
  assert.equal(sampleSheet.grid[8][1], '');
  const r = s.estimates[0];
  assert.deepEqual([r.need, r.daysLeft, r.low, r.mid, r.high], [42, 3.5, 310, 372, 465]);
  assert.deepEqual(
    s.moves.map((m) => m.qty),
    [42, 10],
  );
});
test('Preserve Almadies high-week reserve, never exceed Foire need', async () => {
  for (const days of [7, 14, 30]) {
    const s = await study(sampleSheet.grid, days);
    for (const m of s.moves) {
      assert.ok(m.qty <= m.need && m.qty >= 0);
      if (m.qty) assert.ok(m.from!.book! - m.qty >= m.from!.reserve);
    }
  }
});
test('Never use uncertain matches or duplicate rows', async () => {
  const s = await study([
    headers,
    ['Foire', 'A', 'Chèvre', '45'],
    [' FOIRE ', 'a', 'Chèvre', '25'],
    ['ALM2', 'B', 'Chèvre', '12'],
    ['ALM2', '', 'Chèvre', '2'],
  ]);
  assert.equal(s.accepted.length, 1);
  assert.equal(s.issues.length, 3);
  assert.equal(s.restored.length, 0);
});
test('Missing weeks and missing physical counts are not zeros', async () => {
  const s = await study([
    headers,
    ['FOIRE', 'H', 'Haricots', '1 200', '', '1', '2', '0', ''],
    ['ALM2', 'H', 'Haricots', '52', '', '0', '0', '0', '0'],
    ['ALM2', 'B', 'œufs', '9,5'],
  ]);
  assert.equal(s.issues.length, 1);
  assert.equal(s.accepted[0].book, 1200);
  assert.equal(s.compared.length, 0);
  assert.equal(s.estimates.length, 1);
  assert.equal(s.estimates[0].daysLeft, Infinity);
});
test('Skip titles and blank lines, do not treat supplier quantities as inventory', async () => {
  const f = new File(
    ['Export du bureau\n\nRéférence;Désignation;Quantité;Reçus\n001;Poulet;75;64\n002;Foie;40;\n'],
    'ods.csv',
  );
  const src = await readSheet(f);
  const s = await execute(src, 7, async () => {});
  assert.equal(s.gaps[0].sku, '001');
  assert.equal(s.gaps[0].diff, -11);
  assert.equal(s.gaps[0].line, 4);
  assert.equal(s.compared.length, 1);
  assert.equal(s.estimates.length, 0);
});
test('Ambiguous columns and unrecognizable rows are rejected', () => {
  for (const grid of [
    [
      ['SKU', 'Stock', 'Stock théorique'],
      ['P', '0', '20'],
    ],
    [['Dépôt', 'Cartons']],
  ])
    assert.throws(() => inspect({ name: 'test', grid }));
});
test('Question routing in one composer', () => {
  for (const t of ['Où risque-t-on une rupture ?', 'Predict stockouts', 'Lan mooy jeex ?'])
    assert.equal(stockQuestion(t), 'forecast');
  assert.equal(stockQuestion('Quels écarts recompter ?'), 'audit');
  assert.equal(stockQuestion('Que transférer à Foire ?'), 'transfer');
  assert.equal(stockQuestion('Foire 40 cartons de poulet'), undefined);
});
test('Different product punctuation cannot resolve an unknown SKU', async () => {
  const s = await study([
    headers,
    ['Foire', 'A', 'Poulet 1.5 kg', '40'],
    ['ALM2', '', 'Poulet 1/5 kg', '20'],
  ]);
  assert.equal(s.restored.length, 0);
  assert.equal(s.issues.length, 1);
});
