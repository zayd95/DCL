import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workspace, workScope, resolveWork, missing, shortMemory } from '../src/hub/brain/work';
import { numbers, spokenNumber } from '../src/hub/brain/spokenNumbers';
import { countCorrection, countInput } from '../src/hub/brain/continuity';
import { negotiation } from '../src/hub/brain/negotiation';
import { offer, revision, scenarioMemory } from '../src/hub/brain/advisor';

function device() {
  const db = new Map<string, string>();
  return () => ({
    getItem: (k: string) => db.get(k) ?? null,
    setItem: (k: string, v: string) => db.set(k, v),
    removeItem: (k: string) => db.delete(k),
  });
}
const catalog = {
  depots: [
    { code: 'ALM2', name: 'Almadies 2' },
    { code: 'FOIRE', name: 'Foire' },
  ],
  products: [{ sku: 'P', name: 'Poulet', unit_type: 'carton' }],
  clients: [{ name: 'Moussa' }],
};
test('Le brouillon survit au rechargement, reprend la question manquante et invalide la version précédente', () => {
  const storage = device();
  const a = workspace('a', storage);
  const old = a.turn('OURY, on a reçu quatre-vingts cartons de poulet à Almadies deux.')!.work!;
  assert.equal(old.values.qty, '80');
  assert.equal(missing(old), 'lot');
  assert.equal(a.turn('Non, plutôt quatre-vingt-six cartons')!.work!.values.qty, '86');
  const b = workspace('a', storage);
  assert.match(b.turn('Reprends la réception')!.text, /86 cartons.*\n.*lot/);
  b.turn('Lot P-100');
  const final = b.turn('Non, 82 au lieu de 86')!.work!;
  assert.deepEqual(resolveWork(final, catalog), {
    product: 'P',
    qty: '82',
    depot: 'ALM2',
    lot: 'P-100',
    ouryWork: final.id,
  });
  assert.equal(a.remove(old.id), false);
  assert.equal(a.list().length, 1);
  b.turn('annule le brouillon');
  assert.equal(a.list().length, 0);
});
test('Client direct, prix corrigé, ambiguïté et refus des écritures vocales', () => {
  const a = workspace('a', device());
  a.turn('Prépare une facture pour Moussa');
  a.turn('20 cartons de poulet à 19 500 à Foire');
  const r = a.turn('Non, le prix est vingt mille')!;
  assert.match(r.text, /400\s000/);
  assert.equal(a.turn('Non, 18')?.work?.id, r.work!.id);
  assert.equal(a.turn('confirme')!.work!.id, r.work!.id);
  assert.equal(a.turn('Combien en caisse ?'), undefined);
  assert.equal(a.turn('non, 10 ou 20 cartons')?.work?.id, r.work!.id);
  assert.equal(a.turn('non, -3 cartons')?.work?.id, r.work!.id);
  assert.equal(a.turn('Non 15,5 cartons')?.work?.id, r.work!.id);
  assert.equal(a.turn('Non, plutôt douze cartons')?.work?.values.price, '20000');
});
test('Le formulaire refuse un homonyme, une autre unité et une correspondance partielle', () => {
  const a = workspace('a', device());
  const w = a.turn('Reçu 10 cartons de poulet lot P01 à Foire')!.work!;
  const p = catalog.products[0];
  for (const products of [[p, p], [{ ...p, unit_type: 'kg' }], [{ ...p, name: 'Poulet entier' }]])
    assert.throws(() => resolveWork(w, { ...catalog, products }));
});
test('Pas de fusion transfert / paiement, ni de date de compensation déduite', () => {
  const a = workspace('a', device());
  const transfer = a.turn('Transfère 50 cartons de poulet de Almadies 2 vers Foire')!.work!;
  assert.equal(resolveWork(transfer, catalog).from, 'ALM2');
  assert.equal(a.turn('vers Almadies 2')!.work!.id, transfer.id);
  a.turn('Encaisse 125 000 de Moussa par Wave');
  assert.match(a.turn('Non, par chèque')!.text, /remise/);
  assert.equal(a.list().length, 2);
  a.pause();
  assert.match(a.turn('Reprends')!.text, /Quel brouillon/);
  assert.equal(a.turn('Reprends le transfert')!.work!.id, transfer.id);
});
test('Isolation par utilisateur, périmètre et rôle, puis expiration', (t) => {
  const storage = device(),
    p = { id: 'a', role: 'admin', depot_id: 'x' };
  const a = workspace(workScope(p), storage);
  const then = Date.now();
  a.turn('Réception');
  for (const diff of [{ id: 'b' }, { role: 'magasinier' }, { depot_id: 'y' }])
    assert.equal(workspace(workScope({ ...p, ...diff }), storage).list().length, 0);
  assert.match(a.turn('Encaisse 20', () => false)!.text, /rôle/);
  t.mock.method(Date, 'now', () => then + 8 * 86400000);
  assert.equal(a.list().length, 0);
});
test('Les montants français et la correction ciblée ne décalent pas le comptage', () => {
  assert.equal(numbers('deux cent cinquante mille francs'), '250000 francs');
  assert.equal(spokenNumber('soixante et onze'), 71);
  assert.equal(countInput('J’ai compté quatre-vingt-dix mille'), '90000');
  const d = {
    started: Date.now(),
    request: { focus: 'cloture' as const, yesterday: false },
    values: [55000, 10000],
  };
  assert.deepEqual(countCorrection(d, 'Corrige le fonds vingt mille')?.values, [55000, 20000]);
  assert.equal(countCorrection(d, 'Corrige la banque vingt mille'), undefined);
});
test('Simulation : le texte et la voix partagent les conditions, jamais le solde', async () => {
  const storage = device();
  const n = negotiation('a', storage);
  assert.match(JSON.stringify(n.text('Moussa veut cinquante cartons')), /prix/);
  const other = negotiation('a', storage);
  assert.match(JSON.stringify(other.spoken({ reprendre: true, prix: 19000, versement: 100000 })), /revente/);
  assert.equal(negotiation('b', storage).get(), undefined);
  const final = n.text('Dès la sortie')!;
  assert.ok('args' in final);
  assert.deepEqual(final.args, {
    reference: 'moussa',
    cartons: 50,
    prix: 19000,
    mode: 'credit',
    versement: 100000,
  });
  const mem = scenarioMemory('a', storage, 7 * 86400000);
  let reads = 0;
  const read = async <T>() =>
    ({
      accounts: [{ id: 'id', name: 'Moussa', ceiling: 1000000 }],
      events: [{ account: 'id', amount: reads++ ? 12345 : 0, held: 0, price: 0, outstanding: 0 }],
      stock: [],
    }) as T;
  await offer(final.args, read, mem);
  const resumed = scenarioMemory('a', storage, 7 * 86400000);
  const result = await offer(revision('Non, plutôt quarante cartons', resumed)!, read, resumed);
  assert.equal(reads, 2);
  assert.match(result, /40 ×/);
  assert.match(result, /12\s345/);
  assert.doesNotMatch(storage().getItem('oury.scenario.a')!, /12345/);
});
test('Stockage bloqué ou corrompu', () => {
  const a = workspace('u', () => {
    throw Error();
  });
  assert.match(a.turn('Réception')!.text, /temporaire/);
  assert.equal(a.list().length, 1);
  const db = device();
  db().setItem('thread', 'oops');
  assert.equal(shortMemory('thread', 1200, () => true, db).get(), undefined);
});
import { spokenTurn } from '../src/hub/brain/continuity';
test('Direct : la transcription doit appartenir au tour en cours, même si elle arrive après l’outil', async () => {
  const voice = spokenTurn();
  voice.start('one');
  const first = voice.read();
  voice.start('two');
  voice.complete('one', 'non, 9 cartons');
  assert.equal(await first, '');
  const waiting = voice.read();
  voice.complete('two', 'non, 8 cartons');
  assert.equal(await waiting, 'non, 8 cartons');
  voice.start();
  voice.bind('three');
  voice.complete('three', '12 cartons');
  assert.equal(await voice.read(), '12 cartons');
  voice.start('four');
  assert.equal(await voice.read(2), '');
});
