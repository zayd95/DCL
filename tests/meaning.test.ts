import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frame, grounded, type Meaning } from '../src/hub/brain/meaning';
import { commercialChange, repAnswer, repIntent, preset, type RepPlan } from '../src/hub/brain/repDesk';
import { workspace } from '../src/hub/brain/work';
import type { Entry, Snapshot } from '../src/hub/screens/repLedger';
import handler from '../api/interpret';

const a = { name: 'Commercial test', id: 'test', ceiling: 0 };
const book: Snapshot = {
  accounts: [a],
  stock: [],
  events: [
    { account: 'test', kind: 'credit', amount: 450000, held: 0, price: 0, outstanding: 450000 } as Entry,
  ],
};
const draft: RepPlan = { name: a.name, id: a.id, kind: 'cash' };
const part = (
  quote: string,
  key: 'method' | 'amount',
  value: 'literal' | 'especes' | 'virement' = 'literal',
): Meaning => ({ action: 'continue', fields: [{ key, value, quote }] });

test('Le moteur accepte la catégorie du modèle même sans aucun mot connu et conserve le versement', () => {
  const before = JSON.stringify(book);
  assert.equal(frame(undefined, draft).expect, 'amount');
  const step = commercialChange('continue', grounded('50000', part('50000', 'amount'))!, book, draft);
  assert.equal(frame(undefined, step.plan).expect, 'method');
  assert.match(step.text, /moyen de paiement/);
  for (const raw of [
    'Liquide',
    'cash',
    'il a sorti les billets de son portefeuille et me les a remis',
    'formulation inconnue du moteur',
  ]) {
    const reply = commercialChange(
      'continue',
      grounded(raw, part(raw, 'method', 'especes'))!,
      book,
      step.plan,
    );
    assert.match(reply.text, /400.000 F dus/);
    assert.deepEqual(preset(reply.plan!, book), { amount: '50000', method: 'especes' });
    const corrected = commercialChange('continue', { method: 'virement' }, book, reply.plan);
    assert.deepEqual(preset(corrected.plan!, book), { amount: '50000', method: 'virement' });
  }
  assert.equal(JSON.stringify(book), before);
});
test('Hors connexion au modèle, la réponse courte arrive au même brouillon', () => {
  const prior = { ...draft, amount: 50000 };
  for (const text of ['Liquide', 'Cash', 'en espèces']) {
    assert.ok(repIntent(text, prior));
    assert.equal(repAnswer(text, book, prior).plan?.method, 'especes');
  }
});
test('Les chiffres absents, partiels, négatifs, deux méthodes et les champs inventés sont refusés', () => {
  for (const text of ['-500', '500 000', '500,5', '500.0', '500k', '1500', '5000', '50']) {
    assert.equal(grounded(text, part('500', 'amount')), undefined, text);
  }
  assert.equal(grounded('cinquante mille', part('cinquante', 'amount')), undefined);
  assert.deepEqual(grounded('il a donné cinquante mille', part('cinquante mille', 'amount')), {
    amount: '50000',
  });
  assert.equal(grounded('du compte', part('autre', 'method', 'virement')), undefined);
  assert.equal(
    grounded('deux moyens', {
      action: 'continue',
      fields: [...part('deux', 'method', 'especes').fields, ...part('moyens', 'method', 'virement').fields],
    }),
    undefined,
  );
  assert.equal(commercialChange('continue', { qty: '2' }, book, draft).plan, undefined);
  assert.equal(
    commercialChange('continue', { person: 'inconnu', amount: '50000' }, book, draft).plan,
    undefined,
  );
});
test('Contexte minimal, aucun solde transmis, pas de modification d’un brouillon remplacé', () => {
  const data = new Map<string, string>();
  const w = workspace('user', () => ({
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  }));
  const x = w.apply('encaissement', { person: 'Client test', amount: '60000' }).work!;
  const context = frame(x, draft);
  assert.equal(context.expect, 'method');
  assert.doesNotMatch(JSON.stringify(context), /60000|Client test|Commercial test/);
  const y = w.apply('encaissement', { method: 'especes' }, x.id).work!;
  assert.equal(y.values.amount, '60000');
  assert.equal(w.apply('encaissement', { method: 'wave' }, x.id).work, undefined);
  assert.equal(w.current()?.values.method, 'especes');
  assert.equal(w.apply('transfert', { from: 'Foire', to: 'Foire' }).work, undefined);
});
test('L’API refuse un accès anonyme ou une demande invalide avant le modèle', async () => {
  const run = async (method: string, authorization?: string) => {
    let status = 0;
    await handler(
      { method, headers: { authorization }, body: {} } as never,
      {
        writeHead(n: number) {
          status = n;
        },
        end() {},
      } as never,
    );
    return status;
  };
  assert.equal(await run('GET'), 405);
  assert.equal(await run('POST'), 401);
  assert.equal(await run('POST', 'Bearer ' + 'x'.repeat(40)), 400);
});
