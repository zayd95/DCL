import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRows, reconcile } from '../src/hub/pilot/control';
const raw = (s: string) => parseRows(s, '2026-12-01', '2026-12-31', 'Banque');
const one = raw('2026-12-02;VIR-01;250000');
test('trois sources, espaces et tabulations', () =>
  assert.ok(reconcile(one, raw('2026-12-02\tvir-01\t250 000'), one)[0].match));
test('pas de rapprochement automatique si référence répétée, illisible ou absente', () => {
  for (const rows of [
    [...one, ...one],
    raw('2026-12-02;;250000'),
    raw('2026-12-02;VIR01;250000'),
  ])
    assert.ok(reconcile(one, rows).every((r) => !r.match));
});
test('le bureau ne suffit pas pour justifier un encaissement', () => {
  assert.equal(
    reconcile(one, [], one)[0].status,
    'Pièce indépendante manquante',
  );
  assert.equal(reconcile([], one)[0].status, 'Absent de DEPOTEK');
  assert.equal(reconcile(one, one, [])[0].status, 'Absent du relevé du bureau');
});
test('écarts de dates et montants isolés', () => {
  assert.equal(
    reconcile(one, raw('2026-12-03;VIR-01;250000'))[0].status,
    'Dates différentes',
  );
  assert.equal(
    reconcile(one, one, raw('2026-12-02;VIR-01;350000'))[0].status,
    'Montants différents',
  );
});
test('période, date invalide, négatifs et décimales', () => {
  for (const s of [
    '2026-11-30;X;1',
    '2026-12-40;X;1',
    '2026-12-01;X;-1',
    '2026-12-01;X;1,5',
  ])
    assert.throws(() => raw(s));
});
