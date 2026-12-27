import test from 'node:test';
import assert from 'node:assert/strict';
import { rapprocher, neDitQue } from '../backend/rapprocher';
import { autreClient, gardeLignes } from '../backend/brain';
import { direVente, memeCommande, preparerVentes, venteArgs, type Vente } from '../backend/vente';

const clients = ['Moussa Traders (démo)', 'Restaurant Le Lagon (démo)', 'Boucherie Ndiaye (démo)', 'Supermarché Bayal (démo)', 'Poissonnerie Soumbédioune (démo)', 'Babacar'];
const products = [['FOI', 'Foie de bœuf 20 kg'], ['CUI', 'Cuisse de poulet 10 kg'], ['HQ', 'Buffle HQ 20 kg'], ['FQ', 'Buffle FQ 20 kg'], ['HAL', 'Buffle désossé halal 20 kg'], ['THI', 'Filet de thiof 5 kg']].map(([sku, name]) => ({ sku, name, unit_type: 'carton' }));
const ligne = (produit: string, quantite: number, mots?: string) => ({ produit, quantite, mots });
const commande = (): Vente => preparerVentes([{ client: 'lagoon', lignes: [ligne('FOI', 10), ligne('CUI', 40)] }], products, clients)[0];

test('noms écrits vite : le bon client, ou un choix, jamais un autre', () => {
  for (const t of ['Le lagoon', 'Restaurant lagoon', 'Restaurant le Lagon', 'Restaurant Le Lagon', 'resto lagon', 'LAGON', 'laggon']) assert.equal(rapprocher(t, clients).sur, 'Restaurant Le Lagon (démo)', t);
  for (const t of ['supermarché bayal', 'bayal', 'Super marche Bayal', 'bayale']) assert.equal(rapprocher(t, clients).sur, 'Supermarché Bayal (démo)', t);
  assert.equal(rapprocher('boutik medina', ['Boutique Médina', 'Boutique Yoff']).sur, 'Boutique Médina');
  assert.equal(rapprocher('babakar', clients).sur, 'Babacar');
  const noms = ['Moussa Fall', 'Moussa Sall', 'Awa Fall', 'Mor', 'Mory Kanté'];
  assert.deepEqual(rapprocher('Moussa', noms), { choix: ['Moussa Fall', 'Moussa Sall'] });
  assert.equal(rapprocher('Moussa Sall', noms).sur, 'Moussa Sall'); assert.equal(rapprocher('Mor', noms).sur, 'Mor');
  for (const t of ['Moussa Diop', 'Moussa Gall']) assert.equal(rapprocher(t, noms).sur, undefined, t);
  assert.equal(rapprocher('boutique bayal', clients).sur, undefined, 'autre enseigne : à confirmer');
  for (const t of ['Awa', 'Zorro', '', '12']) assert.deepEqual(rapprocher(t, clients), { choix: [] }, t);
  assert.ok(neDitQue('le supermarché bayal', 'Supermarché Bayal')); assert.ok(!neDitQue('bayal me doit combien', 'Supermarché Bayal'));
});
test('plusieurs appels pour un client : une vente ; deux clients : deux ventes', () => {
  const un = preparerVentes([{ client: 'le lagoon', lignes: [ligne('FOI', 10)] }, { client: 'Restaurant lagon', lignes: [ligne('CUI', 40)] }], products, clients);
  assert.equal(un.length, 1); assert.deepEqual(un[0].lignes.map((l) => [l.sku, l.qte]), [['FOI', 10], ['CUI', 40]]);
  assert.equal(preparerVentes([{ client: 'lagon', lignes: [ligne('FOI', 10)] }, { client: 'bayal', lignes: [ligne('FOI', 5)] }], products, clients).length, 2);
});
test('produit ambigu : à toucher ; déjà choisi : gardé ; prix et doublons', () => {
  const v = preparerVentes([{ client: 'bayal', lignes: [ligne('HQ', 10, 'buffle'), ligne('CUI', 40, 'poulet'), ligne('FOI', 2, 'foies')] }], products, clients)[0];
  assert.equal(v.lignes[0].sku, ''); assert.deepEqual(v.lignes[0].choix!.map((c) => c.sku).sort(), ['FQ', 'HAL', 'HQ']); assert.deepEqual(v.lignes.slice(1).map((l) => l.sku), ['CUI', 'FOI']);
  const choisi = { ...v, lignes: [{ sku: 'HQ', nom: 'Buffle HQ 20 kg', unite: 'carton', qte: 10 }] };
  assert.equal(preparerVentes([{ lignes: [ligne('HQ', 12, 'buffle')] }], products, clients, choisi)[0].lignes[0].sku, 'HQ');
  const d = preparerVentes([{ client: 'bayal', lignes: [ligne('FOI', 10), { produit: 'FOI', quantite: 5, prix_unitaire_fcfa: 20000 }, ligne('FOI', 1)] }], products, clients)[0];
  assert.deepEqual(d.lignes.map((l) => [l.qte, l.prix]), [[11, undefined], [5, 20000]]);
});
test('le client change, la commande reste', () => {
  const o = commande(); assert.equal(o.client, 'Restaurant Le Lagon (démo)');
  for (const t of ['No. facture le au supermarché bayal', 'non, mets ça à Bayal', 'finalement c’est pour le supermarché Bayal', 'Supermarché bayal']) { const v = autreClient(t, o, clients)!; assert.equal(v?.client, 'Supermarché Bayal (démo)', t); assert.deepEqual(v.lignes, o.lignes); }
  for (const t of ['bayal me doit combien ?', 'ajoute 5 thiof', 'force', 'oui', 'merci', 'annule', 'et le stock de foie', 'bayal a payé']) assert.equal(autreClient(t, o, clients), undefined, t);
  const court = { ...o, lignes: [o.lignes[0]] };
  assert.equal(gardeLignes('oui vas-y', court, o).lignes.length, 2); assert.equal(gardeLignes('enlève le poulet', court, o).lignes.length, 1); assert.equal(gardeLignes('juste 10 foie', court, o).lignes.length, 1);
  const plus = { ...o, lignes: [{ sku: 'THI', nom: 'Filet de thiof 5 kg', unite: 'carton', qte: 5 }] };
  assert.deepEqual(gardeLignes('ajoute 5 thiof', plus, o).lignes.map((l) => l.sku), ['FOI', 'CUI', 'THI']);
  assert.ok(!memeCommande({ ...plus, client: 'Babacar' }, o), 'autre client, autre produit : une autre vente'); assert.ok(memeCommande({ ...o, client: 'Babacar' }, o));
});
test('client inconnu ou absent : la fiche le demande', () => {
  const v = preparerVentes([{ client: 'Zorro', lignes: [ligne('FOI', 1)] }], products, clients)[0]; assert.deepEqual([v.client, v.dit, v.choix], ['', 'Zorro', []]);
  assert.match(direVente(preparerVentes([{ lignes: [ligne('FOI', 0)] }], products, clients)[0]), /client à préciser.*\? Foie/);
  const deux = preparerVentes([{ client: 'Moussa Traders (démo)/Babacar', lignes: [ligne('FOI', 1)] }], products, clients)[0]; assert.deepEqual(deux.choix, ['Moussa Traders (démo)', 'Babacar']);
});
test('payé avec la vente : gardé, dit, enregistré', () => {
  const v = preparerVentes([{ client: 'bayal', lignes: [ligne('FOI', 10)], paye_fcfa: 100000, mode_paiement: 'cash' }], products, clients)[0];
  assert.match(direVente(v), /100 000 FCFA payés maintenant$/); assert.equal(venteArgs(v).paye_fcfa, 100000); assert.equal(autreClient('non, le lagoon', v, clients)!.paye, 100000);
  const tout = preparerVentes([{ client: 'bayal', lignes: [ligne('FOI', 10)], paye_fcfa: -1 }], products, clients)[0]; assert.equal(tout.paye, -1); assert.match(direVente(tout), /payée comptant/); assert.equal('paye_fcfa' in venteArgs(tout), false);
});
