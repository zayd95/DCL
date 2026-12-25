import test from 'node:test';
import assert from 'node:assert/strict';
import { fromAi, matchClient, looksLikeOrder, matchProduct, overStock, readLocally } from '../src/hub/brain/order';

const products = [
  { sku: 'BUF', name: 'Viande de buffle désossée', unit_type: 'carton' },
  { sku: 'FOIE', name: 'Foie de bœuf', unit_type: 'carton' },
  { sku: 'MOZ', name: 'Fromage mozzarella', unit_type: 'carton' },
  { sku: 'CUI', name: 'Cuisse de poulet', unit_type: 'carton' },
  { sku: 'AIL', name: 'Ailes de poulet', unit_type: 'carton' },
];
const clients = ['Dibiterie Chez Mor', 'Moussa Traders', 'Moussa Fall', 'Restaurant Le Lagon'];
const read = (s: string) => readLocally(s, products, clients);
const got = (s: string) => read(s)?.lines.map((l) => [l.sku, l.qty]);

test('lit une commande simple, le client et la livraison', () => {
  const o = read('Salam, c’est Mor. Pour demain matin stp\n2 cartons buffle + 1 foie, et 3 mozza. Livraison avant 10h, merci');
  assert.deepEqual(o?.lines.map((l) => [l.sku, l.qty]), [['BUF', 2], ['FOIE', 1], ['MOZ', 3]]);
  assert.equal(o?.client, 'Dibiterie Chez Mor');
  assert.match(o!.note, /demain matin.*avant 10h/i);
});
test('liste à puces et signature sur la même ligne', () => {
  assert.deepEqual(got('- 10 ctn cuisses\n- 5x ailes'), [['CUI', 10], ['AIL', 5]]);
  assert.equal(read('ici Mor 4 foie')?.client, 'Dibiterie Chez Mor');
});
test('passe la main dès qu’un mot est incertain', () => {
  for (const s of ['2 poulet', '3 buffle non finalement 2', 'comme d’habitude', '40 kg de buffle', '3 buffle 2 foie', 'buffle',
    '2 buffle, 4 truc', '2 foie à 15000', '2 foie, 3 foie', 'demain à 10h 2 foie', 'pas de foie, 2 buffle', '99999 foie', '2,5 foie', 'bonjour'])
    assert.equal(read(s), null, s);
});
test('ne devine jamais un client ambigu', () => {
  assert.equal(matchClient('Moussa', clients), '');
  assert.equal(matchClient('Moussa Fall', clients), 'Moussa Fall');
  assert.equal(matchClient('Restaurant', clients), '');
  assert.equal(read('2 foie. Moussa passera')?.client, '');
  assert.equal(matchProduct('poulet', products), undefined);
});
test('réponse IA : hors catalogue et quantités invalides restent à compléter', () => {
  const o = fromAi({ client: 'mor', note: '', questions: ['Quel produit ?'], lines: [
    { product_id: 'XXX', text: 'truc', qty: 2 }, { product_id: 'FOIE', text: 'foie', qty: -4 },
    { product_id: 'BUF', text: '2 buffle', qty: 2 }, { product_id: 'BUF', text: '1 buffle', qty: 1 }] }, products, clients);
  assert.deepEqual(o.lines.map((l) => [l.sku, l.qty]), [['', 2], ['FOIE', 0], ['BUF', 3]]);
  assert.equal(o.client, 'Dibiterie Chez Mor');
});
test('même produit sur deux lignes : contrôle du total', () => {
  const quoted = [{ sku: 'BUF', product: 'Buffle', available: 8 }, { sku: 'BUF', product: 'Buffle', available: 1 }];
  assert.deepEqual(overStock([{ product: 'BUF', qty: 7 }, { product: 'BUF', qty: 7 }], quoted), { name: 'Buffle', asked: 14, available: 8 });
  assert.equal(overStock([{ product: 'BUF', qty: 7 }, { product: 'BUF', qty: 1 }], quoted), null);
});

const real = 'Salam, c’est Mor. Pour demain matin stp 2 cartons buffle + 1 foie, et 3 mozza si y en a. Livraison avant 10h, merci';
test('message réel collé dans OURY : reconnu et lu sans IA', () => {
  assert.equal(looksLikeOrder(real), true);
  const o = read(real);
  assert.deepEqual(o?.lines.map((l) => [l.sku, l.qty]), [['BUF', 2], ['FOIE', 1], ['MOZ', 3]]);
  assert.equal(o?.client, 'Dibiterie Chez Mor');
  assert.match(o!.note, /demain matin.*avant 10h/i);
  assert.equal(looksLikeOrder('Bonjour il me faut 5 cartons de foie'), true);
});
test('les demandes internes restent dans OURY', () => {
  for (const s of ['Vends 3 cartons de foie à Mor', 'Mor veut 20 cartons à 15000', 'Aliou a pris 10 cartons de foie et 5 cuisses', 'Aliou a versé 50000',
    'Bonjour, combien de cartons de foie ?', 'Réception de 200 cartons foie et 100 cuisses', 'Transfert Foire 200 envoyés 196 reçus', 'Salam, fais-moi le point',
    'c’est 20 cartons', '20 cartons', 'Bonjour, prévois sur 30 jours', 'Aucun', 'Facture 2 foie et 3 buffle pour Mor stp'])
    assert.equal(looksLikeOrder(s), false, s);
  assert.equal(looksLikeOrder('5 cartons foie et 2 cuisses stp', true), false);
});
