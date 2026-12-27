import test from 'node:test';
import assert from 'node:assert/strict';
import { direVoix, ditAnnule, ditOui, enSuspens, entendu, hesitations, nombres, pasEntendu, relire, sansBegaiement, videSansLeDire } from '../backend/parole';
import { estDit, rapprocher } from '../backend/rapprocher';
import { names } from '../backend/names';
import { autreClient, converse, gardeLignes, type Event } from '../backend/brain';
import { preparerVentes, type LigneVente, type Vente } from '../backend/vente';
import { vocabulaire } from '../src/hub/brain/live';
import { ecoute, recoller } from '../src/hub/brain/ecoute';

const n = (t: string) => nombres(t).map((x) => x.n);
test('nombres dits en français, wolof, pular et anglais, mélangés ou mal transcrits', () => {
  for (const [t, attendu] of [
    ['facture dix fois et quarante poulets', [10, 40]], ['10 000', [10000]], ['2,5 tonnes', [2.5]], ['12.500', [12500]],
    ['quatre-vingt-dix-neuf', [99]], ['cent cinquante mille', [150000]], ['un million deux cent mille', [1200000]], ['soixante et onze', [71]], ['trois mille cinq cents', [3500]],
    ['une facture pour un client', []], ['encaisse Bayal deux cent, deux cent cinquante mille', [200, 250000]], ['deux cent deux cent cinquante mille', [200, 250000]], ['deux cent deux mille', [202000]], ['10,000 francs', [10000]], ['dix cartons, vingt-cinq mille', [10, 25000]],
    ['ñaar fukk ak juróom carton', [25]], ['juróom ñaar', [7]], ['téeméer', [100]], ['ñaari junni', [2000]],
    ['Jàyal moosa jok ñaar fukkar ton fowa ak juróom kar ton tyeof', [20, 5]],
    ['sappoo e ɗiɗi', [12]], ['cappanɗe tati e jowi', [35]], ['teemedere', [100]], ['sapo karton', [10]],
    ['ten cartons and forty five boxes', [10, 45]], ['two hundred thousand', [200000]],
  ] as const) assert.deepEqual(n(t), attendu, t);
});
test('un mot redit ne compte qu’une fois, un nombre coupé reste entier', () => {
  assert.equal(sansBegaiement('euh fac- facture dix dix cartons de de foie pour pour le le lagon'), 'facture dix cartons de foie pour le lagon');
  assert.equal(sansBegaiement('dix cartons dix cartons de foie'), 'dix cartons de foie');
  assert.equal(sansBegaiement('200 200'), '200 200');
  assert.deepEqual(hesitations('dix, dix cartons, non, douze'), []);
  assert.deepEqual(hesitations('dix douze cartons'), [[10, 12]]);
  assert.deepEqual(hesitations('dix ou euh douze cartons'), [[10, 12]]);
  assert.deepEqual(hesitations('dix cartons à 25 000'), []);
});
test('phrase en suspens : on attend la suite', () => {
  for (const t of ['facture dix foie et', 'pour le', 'euh…', 'et quarante', 'Facture douze cartons de foie de bœuf et...', 'non,']) assert.equal(enSuspens(t), true, t);
  for (const t of ['facture dix foie pour le lagon', 'combien me doit Lagon ?', 'fais le point.']) assert.equal(enSuspens(t), false, t);
});

const l = (sku: string, nom: string, qte: number, prix?: number): LigneVente => ({ sku, nom, unite: 'carton', qte, ...(prix ? { prix } : {}) });
const v = (lignes: LigneVente[], reste: Partial<Vente> = {}): Vente => ({ client: 'Restaurant Le Lagon (démo)', lignes, ...reste });
test('aucun chiffre deviné : ce qui n’a pas été dit devient un choix', () => {
  let r = relire(v([l('F', 'Foie', 12), l('P', 'Poulet', 40)]), 'facture dix, dix cartons de foie, non, douze, et quarante poulets pour le lagon');
  assert.deepEqual(r.lignes.map((x) => x.qte), [12, 40]); assert.equal(r.voix, true);
  // Le modèle a additionné une répétition
  r = relire(v([l('F', 'Foie', 20)]), 'dix, dix cartons de foie pour le lagon');
  assert.equal(r.lignes[0].qte, 0); assert.deepEqual(r.lignes[0].quantites, [10, 20]);
  r = relire(v([l('F', 'Foie', 12)]), 'dix douze cartons de foie');
  assert.deepEqual(r.lignes[0].quantites, [10, 12]);
  r = relire(v([l('F', 'Foie', 10), l('P', 'Poulet', 12)]), 'foie dix douze poulets');
  assert.deepEqual(r.lignes.map((x) => x.qte), [10, 12]);
  r = relire(v([l('F', 'Foie', 0)]), 'foie pour le lagon');
  assert.equal(r.lignes[0].qte, 0); assert.equal(r.lignes[0].quantites, undefined);
  r = relire(v([l('P', 'Cuisse de poulet 10 kg', 20)]), 'deux cents kilos de poulet');
  assert.equal(r.lignes[0].qte, 20);
  r = relire(v([l('F', 'Foie', 45)]), 'mets tout le foie pour le lagon'); assert.equal(r.lignes[0].qte, 45);
  r = relire(v([l('F', 'Foie', 45)]), 'mets dix foie c’est tout'); assert.deepEqual(r.lignes[0].quantites, [10, 45]);
});
test('« sappo carton e jowi » : quinze, jamais dix en silence', () => {
  const poulet = (q: number, t: string) => relire(v([l('P', 'Poulet', q)]), t).lignes[0];
  assert.equal(poulet(15, 'sappo carton e jowi gertogal').qte, 15); assert.equal(poulet(15, 'fukk carton ak juróom').qte, 15);
  assert.deepEqual(poulet(10, 'sappo carton e jowi gertogal').quantites, [15, 10, 5]);
  assert.deepEqual(poulet(10, 'dix cartons et cinq poulets').quantites, [15, 10, 5]);
  assert.deepEqual(relire(v([l('F', 'Foie', 10), l('P', 'Poulet', 5)]), 'dix cartons et cinq poulets').lignes.map((x) => x.qte), [10, 5]);
  assert.deepEqual(poulet(0, 'dix douze cartons').quantites, [10, 12]);
});
test('prix : dit clairement, jamais dit, ou compté en wolof', () => {
  assert.equal(relire(v([l('F', 'Foie', 10, 25000)]), 'dix foie à vingt-cinq mille').lignes[0].prix, 25000);
  const invente = relire(v([l('F', 'Foie', 10, 26000)]), 'dix foie au lagon').lignes[0];
  assert.equal(invente.prix, undefined); assert.deepEqual(invente.prixChoix, [26000]);
  const wolof = relire(v([l('F', 'Foie', 10, 5000)]), 'fukk carton foie, junni').lignes[0];
  assert.equal(wolof.prix, undefined); assert.deepEqual(wolof.prixChoix, [5000, 1000]);
  // Prix déjà sur la fiche : une correction de quantité n'y touche pas
  const ouverte = v([l('F', 'Foie', 10, 25000)]);
  assert.equal(relire(v([l('F', 'Foie', 15, 25000)]), 'non quinze', [], ouverte).lignes[0].prix, 25000);
});
test('paiement : comptant dit, moitié ou somme jamais dite', () => {
  assert.equal(relire(v([l('F', 'Foie', 10)], { paye: -1 }), 'dix foie, il a payé cash').paye, -1);
  assert.deepEqual(relire(v([l('F', 'Foie', 10)], { paye: -1 }), 'dix foie au lagon').payeChoix, []);
  assert.equal(relire(v([l('F', 'Foie', 10)], { paye: 50000 }), 'dix foie, il a donné cinquante mille').paye, 50000);
  const x = relire(v([l('F', 'Foie', 10)], { paye: 125000 }), 'dix foie, il a payé la moitié');
  assert.equal(x.paye, undefined); assert.deepEqual(x.payeChoix, []);
});
test('autres opérations : montant inventé ou douteux, on demande', () => {
  const op = (tool: string, args: Record<string, unknown>) => [{ tool, args }];
  assert.equal(pasEntendu(op('encaissement_client', { client: 'A', montant_fcfa: 150000 }), ['Moussa a versé cent cinquante mille']), undefined);
  const r = pasEntendu(op('encaissement_client', { client: 'A', montant_fcfa: 150000 }), ['Moussa a versé quinze mille'])!;
  assert.match(r.question, /montant/); assert.deepEqual(r.choix.map((x) => x.replace(/\D/g, '')), ['15000', '150000']);
  assert.deepEqual(pasEntendu(op('transfert', { quantite: 12 }), ['envoie dix douze cartons à Foire'])!.choix, ['10', '12']);
  assert.equal(pasEntendu(op('transfert', { quantite: 12 }), ['envoie les poulets à Foire', 'douze cartons']), undefined);
  assert.equal(pasEntendu(op('inventaire', { quantite_comptee: 995 }), ['cinq cartons de foie abîmés, enlève']), undefined);
  assert.deepEqual(pasEntendu(op('inventaire', { quantite_comptee: 995 }), ['du foie abîmé, enlève'])!.choix, []);
  assert.equal(entendu(1, ['un carton']), true);
});
test('« oui » et « annule » dits n’enregistrent rien : seulement reconnus', () => {
  for (const t of ['Oui.', 'oui oui', 'ok c’est bon', 'waaw', 'je confirme']) assert.equal(ditOui(t), true, t);
  for (const t of ['oui mais douze', 'oui et ajoute cinq thiof', 'facture dix foie']) assert.equal(ditOui(t), false, t);
  for (const t of ['annule', 'annule la vente', 'laisse tomber']) assert.equal(ditAnnule(t), true, t);
  assert.equal(ditAnnule('annule la facture douze'), false);
});
test('noms entendus à moitié ou de travers', () => {
  const C = ['Restaurant Le Lagon (démo)', 'Supermarché Bayal', 'Moussa Diop', 'Moussa Traders', 'Boucherie Ndiaye', 'Fatou Sall', 'Fatou Fall', 'Mamadou Barry'];
  for (const [t, nom] of [['la gonne', C[0]], ['le lagot', C[0]], ['la guune', C[0]], ['bayala', C[1]], ['musa jop', C[2]], ['mamadu bari', C[7]], ['fatu sal', C[5]]]) {
    const r = rapprocher(t, C); assert.equal(r.sur, nom, t); assert.equal(r.approche, true, t);
  }
  // Un doute reste un choix : jamais un client à la place d'un autre
  for (const [t, parmi] of [['moosa jok', C[2]], ['baye alla', C[1]], ['Baye Alla supermarché', C[1]], ['fatou', C[5]], ['djop', C[2]]]) {
    const r = rapprocher(t, C); assert.equal(r.sur, undefined, t); assert.ok(r.choix.includes(parmi), t);
  }
  assert.deepEqual(rapprocher('Koumba', C), { choix: [] });
  assert.equal(autreClient('euh non non pour pour la gonne', v([l('F', 'Foie', 10)], { client: '' }), C)?.client, C[0]);
  assert.equal(autreClient('non quarante', v([l('F', 'Foie', 10)]), C), undefined);
  assert.equal(gardeLignes('enlève quarante poulets', v([l('F', 'Foie', 10)]), v([l('F', 'Foie', 10), l('P', 'Poulet', 40)])).lignes.length, 1);
});

const suite = (appels: unknown[][]) => { let i = 0; return (() => ({ fullStream: (async function* () { for (const a of appels[Math.min(i++, appels.length - 1)]) yield a; })() })) as never; };
const outil = (toolName: string, input: unknown) => ({ type: 'tool-call', toolCallId: toolName, toolName, input });
async function dicter(phrase: string, appels: unknown[][], clients = ['Restaurant Le Lagon', 'Moussa Diop', 'Moussa Traders'], ouverte?: Vente) {
  const events: Event[] = [];
  const db = { from: () => { throw new Error('aucune écriture attendue'); }, rpc: async () => ({ data: [], error: null }) } as never;
  const produits = [{ sku: 'FOIE', name: 'Foie de bœuf', unit_type: 'carton', default_price_xof: 26000 }];
  await converse({ db, userId: 'u', turns: [{ role: 'user', text: phrase }], names: names(clients, ['Foie de bœuf']), clients, products: produits, system: 'x', ouverte, voix: true,
    emit: (e) => events.push(e), signal: new AbortController().signal, stream: suite(appels) });
  return events;
}
test('une commande dictée : une fiche, relue à voix haute, rien d’écrit', async () => {
  const e = await dicter('facture dix dix cartons de foie non douze pour la gonne', [[outil('vente', { client: 'la gonne', lignes: [{ produit: 'FOIE', mots: 'foie', quantite: 12 }] })]]);
  const x = e.find((y) => y.type === 'ventes') as Extract<Event, { type: 'ventes' }>;
  assert.equal(x.ventes.length, 1); assert.equal(x.ventes[0].client, 'Restaurant Le Lagon'); assert.equal(x.ventes[0].approche, true); assert.equal(x.ventes[0].lignes[0].qte, 12);
  assert.match(x.voix!, /Restaurant Le Lagon : 12 Foie de bœuf\. Vérifie, puis touche Facturer/);
  assert.match(direVoix({ client: '', lignes: x.ventes[0].lignes }), /Touche le client/);
});
test('hors vente, un doute devient des boutons et rien n’est proposé', async () => {
  let e = await dicter('Moussa a versé quinze mille', [[outil('encaissement_client', { client: 'CLT3', montant_fcfa: 150000 })]]);
  assert.deepEqual(e.map((x) => x.type), ['choix', 'done']);
  e = await dicter('moosa a payé cinquante mille', [[outil('encaissement_client', { client: 'moosa', montant_fcfa: 50000 })]]);
  const c = e[0] as Extract<Event, { type: 'choix' }>;
  assert.match(c.question, /moosa/); assert.deepEqual(c.choix.sort(), ['Moussa Diop', 'Moussa Traders']);
  e = await dicter('transfère le truc là', [[outil('demander_precision', { question: 'Tu veux déplacer quel produit ?', choix: ['Foie de bœuf', 'Poulet'] })]]);
  assert.equal(e[0].type, 'choix');
});

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
test('écoute : pauses, morceaux dans le désordre et reprises', async () => {
  assert.equal(recoller(['dix', 'dix cartons', 'dix cartons de foie', 'pour le lagon']), 'dix cartons de foie pour le lagon');
  assert.equal(recoller(['Facture douze cartons de foie et...', 'quarante poulets pour le lagon.']), 'Facture douze cartons de foie et quarante poulets pour le lagon.');
  const dits: string[] = [];
  const o = ecoute((t) => dits.push(t), undefined, (t) => (enSuspens(t) ? 80 : 5));
  o.debut('a'); o.fin('a'); o.debut('b'); o.fin('b');
  o.texte('b', 'quarante poulets pour le lagon'); await pause(30); assert.deepEqual(dits, []);
  o.texte('a', 'Facture douze foie et...'); await pause(30);
  assert.deepEqual(dits, ['Facture douze foie et quarante poulets pour le lagon']);
  // Longue pause après « et » : la suite rejoint la même phrase
  o.debut('c'); o.fin('c'); o.texte('c', 'dix thiof et'); await pause(40);
  assert.equal(o.parle(), true); o.debut('d'); await pause(90); assert.equal(dits.length, 1);
  o.fin('d'); o.texte('d', 'cinq capitaine'); await pause(30);
  assert.equal(dits[1], 'dix thiof et cinq capitaine');
  o.stop();
});
test('un produit dit n’est jamais remplacé en silence par un autre', () => {
  const catalogue = [{ sku: 'F', name: 'Foie de bœuf 20 kg' }, { sku: 'T', name: 'Filet de thiof 5 kg' }, { sku: 'P', name: 'Cuisse de poulet 10 kg' }];
  for (const [mots, nom, ok] of [
    ['crevettes', 'Filet de thiof 5 kg', false], ['queue de bœuf', 'Foie de bœuf 20 kg', false], ['foie', 'Foie de bœuf 20 kg', true], ['fowa', 'Foie de bœuf 20 kg', true], ['ton fowa', 'Foie de bœuf 20 kg', true],
    ['dix fois', 'Foie de bœuf 20 kg', true], ['quarante poulets', 'Cuisse de poulet 10 kg', true], ['tyeof', 'Filet de thiof 5 kg', true], ['tchof', 'Filet de thiof 5 kg', true], ['chauffe', 'Filet de thiof 5 kg', true], ['poulets', 'Cuisse de poulet 10 kg', true], ['chicken', 'Cuisse de poulet 10 kg', true],
    ['gertogal', 'Cuisse de poulet 10 kg', true], ['cartons de poulet frais', 'Cuisse de poulet 10 kg', true], ['viande', 'Foie de bœuf 20 kg', false], ['viande de buffle', 'Buffle épaule 20 kg', true], ['gros poulet', 'Cuisse de poulet 10 kg', true],
  ] as const) assert.equal(estDit(mots, nom), ok, `${mots} / ${nom}`);
  const [v] = preparerVentes([{ client: '', lignes: [{ produit: 'T', mots: 'crevettes', quantite: 10 }, { produit: 'F', mots: 'foie', quantite: 5 }] }], catalogue, []);
  assert.deepEqual(v.lignes.map((l) => [l.sku, l.dit, l.choix?.map((x) => x.sku)]), [['', 'crevettes', ['T']], ['F', undefined, undefined]]);
  // Le modèle a réécrit les mots : la phrase entendue fait foi
  const vente = (qte: number, sku: string) => { const p = catalogue.find((x) => x.sku === sku)!; return { client: 'Restaurant Le Lagon', lignes: [{ sku, nom: p.name, unite: '', qte }] } as Vente; };
  const lu = (dit: string, qte: number, sku: string) => relire(vente(qte, sku), dit, [], undefined, catalogue).lignes[0];
  assert.equal(lu('fukk karton crevettes pour le Lagon', 10, 'T').sku, ''); assert.equal(lu('juróom queue de bœuf Lagon', 5, 'F').dit, 'queue de boeuf');
  for (const [d, q, s] of [['Lagon foie dix', 10, 'F'], ['poulet dix Lagon', 10, 'P'], ['facture dix fois pour la gonne', 10, 'F'], ['Jàyal moosa jok ñaar fukk karton fowa', 20, 'F'], ['give Lagon twenty chicken', 20, 'P'], ['dix pour Lagon', 10, 'F'], ['quinze cartons euh de poulet', 15, 'P'], ['vends tout le foie au Lagon', 40, 'F']] as const)
    assert.equal(lu(d, q, s).sku, s, d);
});
test('l’écoute connaît les produits de l’entreprise, jamais ses clients', () => {
  const t = vocabulaire(['Riz brisé 25 kg', 'Riz brisé 50 kg', 'Huile (démo) 5 l', ...Array.from({ length: 200 }, (_, i) => `Article numéro ${'abcdefghij'[i % 10]}${'klmnopqrst'[Math.floor(i / 10) % 10]}`)]);
  assert.match(t, /Produits : Riz brisé, Huile, Article/); assert.ok(t.length < 1300); assert.doesNotMatch(vocabulaire(), /Produits|bœuf/);
});
test('« dix douze foie et crevettes » : le doute reste sur le foie ; « Jérôme cartons » vaut juróom', () => {
  const v = relire({ client: 'X', lignes: [{ sku: 'F', nom: 'Foie de bœuf 20 kg', unite: '', qte: 0 }, { sku: '', nom: '', unite: '', qte: 0, dit: 'crevettes' }] } as Vente, 'dix douze cartons de foie et crevettes');
  assert.deepEqual(v.lignes.map((l) => l.quantites), [[10, 12], undefined]);
  assert.deepEqual(n('Jérôme cartons foie, phoque carton thiof'), [5, 10]); assert.deepEqual(n('dix foie à Jérôme'), [10]);
});
test('« cinq cartons abîmés » ne vide jamais le lot', () => {
  const a = { perte: true, quantite_comptee: 0, avant: 849 };
  assert.equal(videSansLeDire(a, 'Jette, enfin, cinq cartons foie sont abîmés, enlève'), true);
  assert.equal(videSansLeDire(a, 'tout le lot est perdu'), false); assert.equal(videSansLeDire({ ...a, avant: 5 }, 'les cinq cartons sont abîmés'), false);
  assert.equal(videSansLeDire({ ...a, quantite_comptee: 844 }, 'cinq cartons abîmés'), false);
});
test('un doute sur une quantité survit à un silence, jusqu’à ce que la personne tranche', () => {
  const F = { sku: 'F', nom: 'Foie de bœuf 20 kg', unite: '' }, P = { sku: 'P', nom: 'Cuisse de poulet 10 kg', unite: '' };
  const deux = { client: '', lignes: [{ ...F, qte: 12 }, { ...P, qte: 40 }] } as Vente, avant = ['Vends dix-douze cartons de foie.'];
  const ouverte = { client: '', lignes: [{ ...F, qte: 0, quantites: [10, 12] }] } as Vente;
  for (const o of [undefined, ouverte]) assert.deepEqual(relire(deux, 'Quarante poulets.', avant, o).lignes.map((l) => [l.qte, l.quantites]), [[0, [10, 12]], [40, undefined]]);
  // Touché à l'écran, ou dit ensuite : c'est réglé
  assert.equal(relire(deux, 'Quarante poulets.', avant, { client: '', lignes: [{ ...F, qte: 12 }] } as Vente).lignes[0].qte, 12);
  assert.equal(relire(deux, 'douze foie, quarante poulets', avant, ouverte).lignes[0].qte, 12);
  const vide = relire({ client: '', lignes: [{ ...F, qte: 0 }, { ...P, qte: 40 }] } as Vente, 'Quarante poulets.', avant, ouverte).lignes; assert.deepEqual(vide.map((l) => l.quantites), [[10, 12], undefined]);
});
