import test from 'node:test';
import assert from 'node:assert/strict';
import { stockDepotMatches, stockDepotFollowUp, stockReport, type Position } from '../src/hub/brain/inventory';

const depots = [
  { code: 'ALM2', name: 'Almadies 2' },
  { code: 'ALM-DEMO', name: 'Almadies (démo)' },
  { code: 'FOIRE', name: 'Foire' },
  { code: 'SOD-DEMO', name: 'Sodida (démo)' },
];
test('Resolve real catalogue depot names and codes without guessing from partial words', () => {
  assert.deepEqual(stockDepotMatches('Stock de tilapia à Sodida ?', depots), ['SOD-DEMO']);
  assert.deepEqual(stockDepotMatches('Et à Almadies (démo) ?', depots), ['ALM-DEMO']);
  assert.deepEqual(stockDepotMatches('Et à Almadies deux ?', depots), ['ALM2']);
  assert.deepEqual(stockDepotMatches('SOD-DEMO et Foire', depots).sort(), ['FOIRE', 'SOD-DEMO']);
  assert.deepEqual(stockDepotMatches('Sodidas', depots), []);
  assert.deepEqual(stockDepotMatches('Sodida', [...depots, {code:'SOD',name:'Sodida'}]).sort(), ['SOD','SOD-DEMO']);
});
test('Only a depot-only follow-up inherits the previously selected product', () => {
  assert.equal(stockDepotFollowUp('Et à Almadies (démo) ?', depots), true);
  assert.equal(stockDepotFollowUp('And at Sodida only?', depots), true);
  assert.equal(stockDepotFollowUp('Et le thon à Almadies (démo) ?', depots), false);
  assert.equal(stockDepotFollowUp('Envoie tout à Sodida', depots), false);
});
test('A stock report filters by exact depot and product, preserving physical stock semantics', () => {
  const lot = (depot_code: string, lot_number: string, quantity: number, product_name='Tilapia entier 10 kg'):Position =>
    ({depot_code, lot_number, quantity, product_name, lot_id: lot_number, unit_type:'carton'});
  const rows = [lot('SOD-DEMO','A',450),lot('ALM-DEMO','B',2100),lot('SOD-DEMO','C',78,'Foie')];
  const answer = stockReport(rows, [], 'SOD-DEMO', undefined, 'tilapia', depots);
  assert.match(answer, /Sodida \(démo\).*450 cartons/);
  assert.match(answer, /stock physique/);
  assert.match(answer, /Réservations non vérifiées/);
  assert.doesNotMatch(answer, /Almadies|Foie|528/);
  assert.equal(stockReport(rows, [], 'INCONNU', undefined, 'tilapia', depots), 'De quel dépôt parles-tu ?');
});
