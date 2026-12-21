import { inventorySnapshot } from '../backend/inventoryIntent';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from '../src/hub/brain/stockStudy';
import { fileStock, stockReport, productFollowUp } from '../src/hub/brain/inventory';
import { grounded } from '../src/hub/brain/meaning';
import { publicSubject } from '../backend/knowledge';
import { workScope } from '../src/hub/brain/work';
import { repMemory } from '../src/hub/brain/repDesk';

const source = (grid: string[][]) => inspect({ name: 'test.xlsx', grid });
test('Inventaire lu sur cet appareil, deux lots du même article, sans écriture', () => {
  const src = source([
    ['Dépôt', 'Produit', 'Lot', 'Cartons'],
    ['FOIRE', 'Sole', 'AA', '7'],
    ['FOIRE', 'Sole', 'BB', '5'],
  ]);
  const initial = JSON.stringify(src);
  assert.match(fileStock(src, false), /test.xlsx.*lecture seule\n.*12 cartons/);
  assert.match(fileStock(src, true), /AA · 7 cartons\n.*BB · 5 cartons/);
  assert.doesNotMatch(fileStock(src, true, 'Almadies 2'), /12 cartons/);
  assert.equal(JSON.stringify(src), initial);
  assert.match(
    fileStock(
      source([
        ['Lot', 'Quantité'],
        ['A', '12'],
      ]),
      true,
    ),
    /A · 12 cartons/,
  );
});
test('Pas de faux total sur unité incompatible, doublon, ligne Total ou quantité manquante', () => {
  const headers = ['Produit', 'Lot', 'Stock', 'Unité'];
  const first = ['Sole', 'A', '7', 'cartons'];
  for (const row of [
    first,
    ['Thon', 'B', '2', 'kg'],
    ['Total', '', '7', 'cartons'],
    ['Thon', 'B', '', 'cartons'],
  ]) {
    assert.match(fileStock(source([headers, first, row]), false), /ambiguë/);
  }
  assert.doesNotMatch(
    fileStock(
      source([
        ['Lot', 'Stock', 'Société'],
        ['A', '7', 'ODS'],
        ['B', '5', 'BOXUS'],
      ]),
      false,
    ),
    /12 cartons/,
  );
});
test('Séparation par site, propriétaire de la dernière revue et unité', () => {
  const rows = ['ALM2', 'ALM2', 'FOIRE', 'ALM2', 'ALM2'].map((depot_code, i) => ({
    depot_code,
    lot_id: String(i),
    lot_number: 'ABC' + i,
    quantity: [17, 6, 41, 9, 2][i],
    product_name: 'Sole',
    unit_type: i === 4 ? 'kg' : 'carton',
  }));
  const owners = ['ODS', 'ODS', 'BOXUS', 'BOXUS', 'ODS'].map((owner, i) => ({
    id: String(i),
    reviews: [{ owner, payer: 'BOXUS' }, { owner: 'AUTRE' }],
  }));
  const answer = stockReport(rows, owners, 'Almadies 2', 'ODS');
  assert.match(answer, /ALMADIES 2 · ODS · 23 cartons/);
  assert.match(answer, /2 kg/);
  assert.match(answer, /Hors transit et cartons confiés. Réservations non vérifiées/);
  assert.match(stockReport([{ ...rows[0], fefo_status: "EXPIRE" }], owners), /périmé/);
  assert.doesNotMatch(answer, /FOIRE|BOXUS|41 cartons|25 cartons/);
  assert.match(stockReport(rows, owners, 'FOIRE', 'BOXUS'), /41 cartons/);
  assert.doesNotMatch(stockReport(rows, [], 'FOIRE', 'BOXUS'), /41 cartons/);
});
test('Aucune quantité absente du tour ne peut entrer dans le reste confié', () => {
  const fields = (quote: string) =>
    grounded('40 confiés, 10 revendus', {
      action: 'rep_held',
      fields: [
        { key: 'qty', quote: '40', value: 'literal' },
        { key: 'sold', quote, value: 'literal' },
      ],
    });
  assert.equal(fields('30'), undefined);
  assert.deepEqual(fields('10'), { qty: '40', sold: '10' });
});
test('Pas de nom, montant ou texte libre dans le sujet envoyé à la recherche publique', () => {
  assert.equal(publicSubject('Malick Test et son versement'), undefined);
  assert.equal(publicSubject('Prix du riz ODS'), undefined);
  const subject = publicSubject(
    'Décision BCEAO sur les taux directeurs, client Malick Test, lot ZQR et 20 000 F',
  );
  assert.match(subject!, /BCEAO.*taux directeurs/);
  assert.doesNotMatch(subject!, /Malick|ZQR|20|000|client/);
});
test('Une rétrogradation au dépôt ne reprend pas le brouillon de direction sur cet appareil', () => {
  const map = new Map<string, string>();
  const local = () => ({
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  });
  const store = (role: string, direction?: string) =>
    repMemory(workScope({ id: 'same', role, direction }), local);
  store('admin', 'Super Admin').put({ id: 'a', name: 'Commercial test', kind: 'cash', amount: 100000 });
  assert.equal(store('magasinier').get(), undefined);
  assert.equal(store('admin', 'Super Admin').get()?.amount, 100000);
});


test('Demande indirecte du stock actuel, même après une autre discussion', () => {
  for (const text of [
    'Alors tu peu pas me dire le stock disponible en ce moment ?',
    'Tu peux voir combien de cartons on a en stock là maintenant ?',
    'Vous pouvez me montrer nos stocks ?',
    'On a combien de cartons dispo à Foire ?',
    'Et le stock ODS à Almadies 2 ?',
  ]) assert.ok(inventorySnapshot(text, {}), text);
  assert.ok(inventorySnapshot("Et à Foire ?", { source: "stock" }));
  assert.equal(inventorySnapshot("Et à Foire ?", {}), false);
  assert.ok(inventorySnapshot('Stock Depotek maintenant ?', { source: 'file' }));
});

test('Ne jamais élargir un filtre, une pièce, un scénario ou un conseil en inventaire général', () => {
  for (const text of [
    'Comment calculer le stock disponible ?',
    'Comment financer notre stock ODS ?',
    'Si la rotation ralentit, quel stock disponible demain ?',
    'Donne le stock actuel de thon',
    'Le stock disponible du fichier ?',
    'Le stock de pétrole disponible dans le monde en ce moment ?',
    'Il reste combien de cartons confiés ?',
    'Donne le stock du lot 2',
    'Transfère le stock disponible à Foire',
  ]) assert.equal(inventorySnapshot(text, {}), false, text);
  assert.equal(inventorySnapshot('Stock disponible ?', { attached: true }), false);
  assert.equal(inventorySnapshot('Stock disponible ?', { source: 'file' }), false);
});

test('Une restriction sur un produit du stock ne reprend pas un ancien conseil', () => {
  const scope = { products: ['Sole', 'Thon', 'Thon rouge'] };
  const text = 'Et si on se limite au thon ?';
  assert.equal(productFollowUp(text, scope), 'Thon');
  assert.equal(productFollowUp('Et pour le thon rouge ?', scope), 'Thon rouge');
  assert.equal(productFollowUp('Comment financer le thon ?', scope), undefined);
  assert.equal(productFollowUp('Et le saumon ?', scope), undefined);
  assert.equal(productFollowUp(text), undefined);
  assert.ok(inventorySnapshot(text, { source: 'stock', productFollowUp: true }));
  assert.equal(inventorySnapshot(text, { source: 'file', productFollowUp: true }), false);
});
