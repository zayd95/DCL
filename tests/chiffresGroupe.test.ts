import test from 'node:test'; import assert from 'node:assert/strict';
import { ensemble, vrai, type VueGroupe } from '../src/hub/screens/chiffresGroupe';
const c = (code: string, x: object) => ({ code, name: code, ready: true, cash_day: null, stock_xof: 0, sales_xof: 0, due_xof: 0, overdue_xof: 0, cash_xof: 0, ...x });
test('Vue groupe : la démo sort des montants et du total, le vendu sans facture se dit à part', () => {
  const a = c('A', { stock_xof: 300, sales_xof: 50, due_xof: 40, overdue_xof: 30, cash_xof: 7, demo: { stock_xof: 300, sales_xof: 45, due_xof: 40, overdue_xof: 30 }, unbilled: { qty: 0, xof: 0 } });
  const b = c('B', { stock_xof: 20, unbilled: { qty: 171, xof: 3000 } });
  const vue: VueGroupe = { month: '', companies: [a, b], total: { stock_xof: 320, sales_xof: 50, due_xof: 40, overdue_xof: 30, cash_xof: 7 }, between: [] };
  assert.deepEqual(vrai(a), { stock_xof: 0, sales_xof: 5, due_xof: 0, overdue_xof: 0, cash_xof: 7 });
  const t = ensemble(vue); assert.deepEqual([t.stock_xof, t.sales_xof, t.due_xof, t.overdue_xof, t.cash_xof, t.demo], [20, 5, 0, 0, 7, true]); assert.deepEqual(t.sansFacture, { qty: 171, xof: 3000 });
});
test('Vue groupe : une base pas encore à jour, sans ces détails, s’affiche quand même', () => {
  const vue: VueGroupe = { month: '', companies: [c('A', { stock_xof: 9 })], total: { stock_xof: 9, sales_xof: 0, due_xof: 0, overdue_xof: 0, cash_xof: 0 }, between: [] };
  assert.equal(ensemble(vue).stock_xof, 9); assert.equal(ensemble(vue).demo, false);
});
