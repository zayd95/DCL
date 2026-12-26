import test from 'node:test';
import assert from 'node:assert/strict';
import { claim, validContainer, type ContainerRow } from '../src/hub/brain/container';
test('numéro de conteneur : la clé de contrôle repère une faute', () => {
  assert.equal(validContainer('CSQU 305438-3'), true); // exemple de référence de la norme ISO 6346
  assert.equal(validContainer('CSQU3054384'), false);
  assert.equal(validContainer('CSQU305483'), false);
});
test('réclamation : manquants et abîmés seulement, valeur exacte', () => {
  const c = { number: 'CSQU3054383', invoice_ref: 'INV-1', currency: 'USD', lines: [
    { sku: 'B', product: 'Buffle', unit: 'carton', expected: 1000, cost_unit: 80, lot: 'B1', expiry: null, received: 990, damaged: 5 },
    { sku: 'F', product: 'Foie', unit: 'carton', expected: 500, cost_unit: 20, lot: 'F1', expiry: null, received: 500, damaged: 0 }] } as unknown as ContainerRow;
  const t = claim(c)!;
  assert.match(t, /Buffle, lot B1: 10 missing, 5 damaged/); assert.match(t, /1,200 USD/); assert.doesNotMatch(t, /Foie/);
  assert.equal(claim({ ...c, lines: [c.lines[1]] }), null);
});
