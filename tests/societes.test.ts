import test from 'node:test';
import assert from 'node:assert/strict';
import { names } from '../backend/names';
import { autreSociete, direSocietes, direVente, fixerSocietes, preparerVentes, quelleSociete, venteArgs, type Societe, type Vente } from '../backend/vente';

const S: Societe[] = [['ODS', 'Essai Viandes SARL'], ['BOXUS', 'Essai Boxus SARL'], ['NEXTRADE', 'Essai Nextrade SUARL']].map(([code, name], i) => ({ code, name, is_default: !i, ready: i < 2 }));
const clients = ['Hôtel Essai', 'Moussa Traders', 'Essai Boxus SARL', 'Essai Viandes SARL'];
const produits = [['BUF', 'Viande de buffle 20 kg'], ['FOIE', 'Foie de bœuf 10 kg'], ['FROM', 'Fromage mozzarella 10 kg']].map(([sku, name]) => ({ sku, name, unit_type: 'carton' }));
const l = (produit: string, quantite: number, x = {}) => ({ produit, quantite, mots: '', ...x });
const prepare = (a: Record<string, unknown>, texte = '', ouverte?: Vente) => preparerVentes([a], produits, clients, ouverte, S, texte)[0];

test('noms de sociétés écrits ou entendus de travers', () => {
  for (const [t, c] of [['boxus', 'BOXUS'], ['Box us', 'BOXUS'], ['next trade', 'NEXTRADE'], ['nextrad', 'NEXTRADE'], ['ods', 'ODS'], ['Essai Boxus SARL', 'BOXUS']]) assert.equal(quelleSociete(t, S)?.code, c, t);
  assert.equal(quelleSociete('Moussa', S), undefined); assert.equal(quelleSociete('', S), undefined);
});
test('sans société dite, rien n’est supposé : la marchandise décidera', () => {
  const v = prepare({ client: 'hotel essai', lignes: [l('BUF', 2), l('FROM', 3)] }, 'vends 2 buffle et 3 fromage à hotel essai');
  assert.equal(v.societe, undefined); assert.ok(!('societe' in venteArgs(v))); assert.match(direVente(v), /à Hôtel Essai, une seule facture :/);
});
test('« au nom de » nomme la vendeuse, même ODS ; sans ces mots, notre société achète', () => {
  assert.equal(prepare({ client: 'Hôtel Essai', lignes: [l('FOIE', 5)] }, '5 foie pour hôtel essai au nom de boxus').societe, 'BOXUS');
  assert.equal(prepare({ client: 'Hôtel Essai', lignes: [l('FOIE', 5)] }, '5 foie pour hôtel essai au nom d’ods').societe, 'ODS');
  const prise = prepare({ client: 'BOXUS', lignes: [l('FOIE', 5)] }, '5 foie au nom de boxus'); assert.equal(prise.societe, 'BOXUS'); assert.equal(prise.client, '');
  const achat = prepare({ client: 'boxus', lignes: [l('BUF', 50, { prix_unitaire_fcfa: 45000 })], societe: 'ODS' }, 'ODS vend 50 buffle à boxus à 45000'); assert.equal(achat.client, 'Essai Boxus SARL'); assert.equal(achat.societe, 'ODS');
});
test('société dite pour une seule ligne, paiement dit à une société', () => {
  const v = prepare({ client: 'Hôtel Essai', lignes: [l('FOIE', 5, { societe: 'ods' }), l('FOIE', 4, { societe: 'boxus' })], paye_fcfa: 1000, paye_societe: 'boxus' });
  assert.deepEqual(v.lignes.map((x) => [x.societe, x.qte]), [['ODS', 5], ['BOXUS', 4]]); const a = venteArgs(v); assert.deepEqual(a.lignes.map((x: { societe: string }) => x.societe), ['ODS', 'BOXUS']); assert.equal(a.paye_societe, 'BOXUS');
});
test('la société change d’un mot, le reste de la commande ne bouge pas', () => {
  const v = prepare({ client: 'Hôtel Essai', lignes: [l('FOIE', 5)] }), n = autreSociete('non, boxus', v, S, clients)!; assert.equal(n.societe, 'BOXUS'); assert.deepEqual(n.lignes, v.lignes);
  assert.equal(autreSociete('mets 10 foie', v, S, clients), undefined); assert.equal(autreSociete('Moussa', v, S, clients), undefined);
});
test('réception, paiement, location : la société est celle qui a été dite, jamais une supposition', () => {
  const vu = (tool: string, args: Record<string, unknown>, ...dits: string[]) => { const ops = [{ tool, args }]; fixerSocietes(ops, S, dits); return ops[0].args.societe; };
  assert.equal(vu('reception_lot', { societe: 'BOXUS' }, 'reçois 10 foie'), undefined); assert.equal(vu('reception_lot', { societe: 'BOXUS' }, 'reçois 10 foie pour boxus'), 'BOXUS');
  assert.equal(vu('reception_lot', {}, 'BOXUS', 'reçois 10 foie'), 'BOXUS'); assert.equal(vu('reception_lot', {}, 'ODS ou BOXUS ?'), undefined, 'deux nommées : on demande');
  assert.equal(vu('encaissement_client', { client: 'BOXUS' }, 'boxus a payé 500000'), undefined, 'celle qui paie n’est pas celle qui reçoit'); assert.equal(vu('transfert', { societe: 'NEXTRADE' }, 'transfère le stock de next trade'), 'NEXTRADE');
  const seule = [{ tool: 'reception_lot', args: { societe: 'ODS' } as Record<string, unknown> }]; fixerSocietes(seule, S.slice(0, 1), ['reçois']); assert.equal(seule[0].args.societe, undefined, 'une seule société : rien à préciser');
});
test('nos sociétés restent lisibles pour OURY, les clients non', () => {
  const n = names([...clients, 'Boxus Traders'], produits.map((p) => p.name), [], S);
  assert.equal(n.mask('ODS vend 200 buffle à Boxus à 47000', true), 'ODS vend 200 buffle à Boxus à 47000');
  assert.equal(n.mask('Essai Boxus SARL doit à ODS', true), 'Essai Boxus SARL doit à ODS');
  assert.match(n.mask('vends 5 foie à moussa', true), /à CLT\d+$/); assert.match(n.mask('Boxus Traders', true), /^CLT\d+$/);
});
test('OURY sait pour quelles sociétés la personne travaille', () => {
  assert.doesNotMatch(direSocietes(S, true), /travaille pour/); assert.match(direSocietes(S, true), /SÉPARÉES : ODS .*BOXUS .*NEXTRADE/);
  const awa = direSocietes([S[1]], false); assert.match(awa, /travaille pour BOXUS, et tu ne vois rien d'autre/); assert.doesNotMatch(awa, /ODS|NEXTRADE/); assert.equal(direSocietes([], false), '');
});
