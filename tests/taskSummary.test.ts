import { test } from 'node:test';
import assert from 'node:assert/strict';
import { taskSummary, showPrioritySale } from '../src/hub/screens/taskSummary';

const stock = {
  kind: 'fefo',
  title: 'Lot à écouler : Thiof',
  body: 'Lot TH-1 (ALM) : 86 cartons, expire dans 12 j. Valeur : 550,000 FCFA.',
};

test('stock — la quantité reste distincte de la valeur du lot', () => {
  assert.deepEqual(taskSummary(stock), {
    title: 'Thiof',
    detail: 'DLC dans 12 j',
    value: '86 cartons',
  });
  assert.equal(showPrioritySale(stock), true);
  assert.equal(
    taskSummary({ ...stock, body: 'DLC dans 0 jours · 2 cartons' })?.detail,
    'DLC aujourd’hui',
  );
});

test('un lot signalé comme expiré ne propose plus le raccourci de vente', () => {
  assert.equal(
    showPrioritySale({ ...stock, dedupe_key: 'fefo:id:entrepot:EXPIRE' }),
    false,
  );
  assert.equal(
    showPrioritySale({ ...stock, title: 'Lot expiré à retirer : Thiof' }),
    false,
  );
  assert.equal(
    showPrioritySale({
      ...stock,
      body: 'Lot TH-1, expiré depuis 1 j. Il ne peut plus être vendu.',
    }),
    false,
  );
});

test('créance — afficher le seul impayé, sans inclure les factures non échues', () => {
  const debt = {
    kind: 'creance',
    title: 'Relancer Client Démo',
    body: "600,000 FCFA en retard (jusqu'à 32 j). Encours total : 1,800,000 FCFA.",
  };
  assert.deepEqual(taskSummary(debt), {
    title: 'Client Démo',
    detail: 'Retard jusqu’à 32 j',
    value: '600 000 F',
  });
  assert.equal(
    taskSummary({ ...debt, body: 'Encours total : 1 800 000 FCFA.' }),
    null,
  );
  assert.equal(
    taskSummary({
      ...debt,
      body: '600 000 FCFA en retard · échéance dépassée de 12 jours.',
    })?.detail,
    '12 j de retard',
  );
});

test('la facture garde son nombre de lignes et les formats inconnus conservent le titre original', () => {
  const doc = {
    kind: 'document',
    title: 'Facture fournisseur à vérifier',
    body: '2 lignes reconnues · 800 cartons.',
  };
  assert.equal(taskSummary(doc)?.value, '2 lignes');
  assert.equal(taskSummary({ ...doc, body: 'Données manquantes' }), null);
});
