import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  asksTrade,
  bankCoverage,
  inspectTrade,
  tradeGuide,
} from '../src/hub/brain/trade';
const part = (text: string) => ({ text, name: 'pièce' });
const invoice = (ref: string, box: string, amount = '900.00') =>
  part(
    'INVOICE NO. ' +
      ref +
      ' CNTR: ' +
      box +
      ' Total Invoice Value $1,000.00 Advanced Payments (-) 100.00 Balance Due $' +
      amount +
      ' USD',
  );
test('Deux factures égales, copie et engagement sur une seule expédition', () => {
  const a = invoice('A1', 'FAKE0000001'),
    b = invoice('A2', 'FAKE0000002');
  const result = inspectTrade([
    a,
    b,
    a,
    part(
      'Letter of undertaking Invoice: Number: A1 Container Number: FAKE0000001',
    ),
  ]);
  assert.match(result, /1.800 USD/);
  assert.match(result, /copie possible/);
  assert.match(result, /Engagement repéré pour A1/);
  assert.doesNotMatch(result, /repéré pour A2/);
});
test('Un solde incohérent ou deux références pour un même conteneur suspendent le cumul', () => {
  const first = invoice('B1', 'FAKE0000003');
  for (const extra of [
    invoice('B2', 'FAKE0000003'),
    invoice('B3', 'FAKE0000004', '810.00'),
  ])
    assert.match(inspectTrade([first, extra]), /Total suspendu/);
});
test('Une proforma ne crée pas une dette et un BL ne prouve pas une entrée', () => {
  const out = inspectTrade([
    part('Proforma invoice 40% Advance'),
    part('Bill of lading 600 cartons'),
  ]);
  assert.match(out, /40 %/);
  assert.match(out, /600 cartons/);
  assert.doesNotMatch(out, /Soldes imprimés/);
});
test('Une traite modifiée reste une version à confirmer', () => {
  const out = inspectTrade([
    part('Lettre de change 002/2028 BPF : # 75 000 # F CFA'),
    part('Lettre de change 002/2028 BPF : # 76 000 # F CFA'),
    part('Facture Total HT en francs CFA 76 000'),
    part('Demande de tirage (76 000) francs CFA en traite'),
  ]);
  assert.match(out, /montants divergents, écart 1.000 F/);
  assert.match(out, /Demande et facture · même montant/);
  assert.match(out, /Ne pas cumuler/);
});
test('Mouvements Sage, plusieurs articles sur une facture', () => {
  assert.match(
    inspectTrade([part('Mouvements de stock Fac FV007 Fac FV008 Fac FV007')]),
    /3 lignes.*2 références/,
  );
});
test('Couverture des ventes, recalcul des écarts et division par zéro', async () => {
  const header = 'Indicateur,Année A\nChiffre d’affaires déclaré (HT),';
  const rows =
    '\nEncaissements commerciaux identifiés,500000\nÉcart non retrouvé,40';
  const result = await bankCoverage(header + '"2,000,000"' + rows);
  assert.match(result!, /25 %/);
  assert.match(result!, /déclaré à vérifier/);
  assert.equal(await bankCoverage(header + '0' + rows), null);
});
test('Commandes de consultation explicites', () => {
  assert.ok(asksTrade('Contrôle dossier'));
  assert.ok(tradeGuide('Cycle conteneur'));
  assert.equal(tradeGuide('paye la facture'), null);
});
