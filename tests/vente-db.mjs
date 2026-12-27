// Vendre avec OURY, sur une base jetable : la conversation du 27 décembre 2026 rejouée mot pour mot,
// puis une seule facture par client, tout ou rien, paiement, annulation, coupure et double toucher. npx tsx tests/vente-db.mjs
import assert from 'node:assert/strict'; import { randomUUID } from 'node:crypto';
import { make } from './lab/db.mjs'; import { as, WH } from './lab/seed.mjs'; import { OWNER } from './lab/rest-core.mjs'; import { clientFor, serveAssistant } from './lab/assistant.mjs';
import { converse } from '../backend/brain.ts'; import { names } from '../backend/names.ts'; import { venteArgs, direVente } from '../backend/vente.ts';
console.log = ((log) => (...a) => (/^chat /.test(String(a[0])) ? undefined : log(...a)))(console.log);
const db = await make(); const one = async (s, p, t = db) => Object.values((await t.query(s, p)).rows[0] ?? {})[0]; const O = (s, p) => as(db, OWNER, (t) => one(s, p, t));
await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values('${OWNER}','patron@test','{"full_name":"Habib"}'),('${WH}','m@test','{"full_name":"Ibou"}'); insert into direction_pair(owner_id) values('${OWNER}');`);
await O('select demo_seed()'); await O(`select admin_set_user('${WH}','magasinier',true)`); await O(`select create_client('Babacar')`);
const s = clientFor(db, OWNER), clients = (await s.from('clients').select('name')).data.map((x) => x.name), products = (await s.from('products').select('sku,name,unit_type,default_price_xof').eq('active', true)).data;
const LAGON = clients.find((x) => /Lagon/.test(x)), BAYAL = clients.find((x) => /Bayal/.test(x)), FOIE = products.find((p) => /^Foie/.test(p.name)), CUISSE = products.find((p) => /^Cuisse/.test(p.name));
assert.match(LAGON, /\(démo\)/); assert.equal(FOIE.default_price_xof * 10 + CUISSE.default_price_xof * 40, 860000);

// ─── La conversation, mot pour mot. Le modèle est joué : il renvoie ce que la phrase dit, fautes comprises. ───
let lignes = null, ouverte, lectures = 0; const tours = [];
async function dire(texte, modele) {
  tours.push({ role: 'user', text: texte }); const ev = [];
  await converse({ db: s, userId: OWNER, turns: tours, names: names(clients, products.map((p) => p.name)), clients, products, ouverte, system: 's', emit: (e) => ev.push(e), signal: new AbortController().signal,
    stream: () => { lectures++; if (!modele) throw new Error('le modèle ne devait pas être appelé pour : ' + texte); return { fullStream: (async function* () { for (const input of modele) yield { type: 'tool-call', toolCallId: 'c', toolName: 'vente', input }; })() }; } });
  const v = ev.find((e) => e.type === 'ventes'); assert.ok(v, texte + ' : ' + JSON.stringify(ev)); assert.equal(v.ventes.length, 1, 'une seule fiche'); ouverte = v.ventes[0]; tours.push({ role: 'model', text: v.texte });
  if (lignes) assert.deepEqual(ouverte.lignes, lignes, 'la commande reste entière après : ' + texte); return ouverte;
}
const poulet = { produit: CUISSE.sku, mots: 'poulet', quantite: 40 }, foie = { produit: FOIE.sku, mots: 'foie', quantite: 10 };
let v = await dire('Fais une facture de 10 foie et 40 poulet', [{ lignes: [foie, poulet] }]); lignes = v.lignes; assert.equal(v.client, ''); assert.equal(v.lignes.length, 2);
for (const ecrit of ['Le lagoon', 'Restaurant lagoon', 'Restaurant le Lagon', 'Restaurant Le Lagon', 'Restaurant Le Lagon (démo)']) { ouverte = { ...ouverte, client: '' }; v = await dire(ecrit); assert.equal(v.client, LAGON, ecrit); }
const args = (x) => ({ p_client: x.client, p_lines: venteArgs(x).lignes.map((l) => ({ product: l.produit, qty: l.quantite })) });
let q = (await s.rpc('sale_quote', args(v))).data; assert.equal(q.total, 860000); assert.equal(q.over_limit, true); assert.ok(q.balance + q.total > q.credit_limit, 'le crédit est sur la même fiche que le total');
v = await dire('No. facture le au supermarché bayal'); assert.equal(v.client, BAYAL); assert.equal(lectures, 1, 'changer de client ne relance pas le modèle');
q = (await s.rpc('sale_quote', args(v))).data; assert.equal(q.ok, true);
// Le modèle oublie le poulet, comme ce jour-là : la commande reste entière. Et s'il répète la vente en deux appels : une seule fiche.
v = await dire('Oui facture ça', [{ client: 'supermarché bayal', lignes: [foie] }]); v = await dire("J'ai dit 10 foie et 40 poulet", [{ client: 'supermarché bayal', lignes: [foie] }, { client: 'Bayal', lignes: [poulet] }]);
assert.equal(direVente(v), `Vente à ${BAYAL}, une seule facture : 10 ${FOIE.name} + 40 ${CUISSE.name}`);

// ─── Le même besoin, dit une fois : une phrase, un bouton ───
tours.length = 0; ouverte = undefined; lectures = 0; lignes = null;
v = await dire('Facture 10 foie et 40 poulet au supermarché bayal', [{ client: 'supermarché bayal', lignes: [foie, poulet] }]); assert.equal(v.client, BAYAL); assert.equal(lectures, 1);
v = await dire('Facture 10 foie et 40 poulet pour le lagoon', [{ client: 'le lagoon', lignes: [foie, poulet] }]); assert.equal(v.client, LAGON); assert.equal(v.approche, true); ouverte = undefined;

// ─── Confirmer : la vraie fonction du serveur ───
let coupe = () => false; const assistant = await serveAssistant(db, { panne: (u, m) => coupe(u, m) });
const etat = async () => ({ factures: await one('select count(*)::int from invoices'), stock: await one('select sum(quantity)::int from stock_balances'), mvts: await one('select count(*)::int from stock_movements'), du: await one('select coalesce(sum(total_xof-paid_xof),0)::bigint::text from invoices') });
const demander = async (a, tool = 'vente') => { const id = randomUUID(); const r = await s.from('assistant_actions').insert({ id, user_id: OWNER, tool, args: a, summary: 'x' }); assert.equal(r.error, null); return id; };
v = { client: BAYAL, lignes: [{ sku: FOIE.sku, nom: FOIE.name, unite: 'carton', qte: 10 }, { sku: CUISSE.sku, nom: CUISSE.name, unite: 'carton', qte: 40 }] };
const avant = await etat(); let id = await demander(venteArgs(v));
const [r1, r2] = await Promise.all([assistant(OWNER, { action_id: id, decision: 'confirm' }), assistant(OWNER, { action_id: id, decision: 'confirm' })]); // deux touches rapides
const bon = [r1, r2].find((r) => r.ok); assert.ok(bon, JSON.stringify([r1, r2])); assert.match(bon.reply, /^✅ Facture DEMO-\d{4}-\d{5} : 860 000 FCFA pour Supermarché Bayal/);
const again = await assistant(OWNER, { action_id: id, decision: 'confirm' }); assert.equal(again.ok, true); assert.equal(again.reply, bon.reply, 'renvoi après coupure : même facture');
let apres = await etat(); assert.equal(apres.factures, avant.factures + 1, 'UNE facture'); assert.equal(apres.stock, avant.stock - 50); assert.equal(Number(apres.du) - Number(avant.du), 860000);
const num = bon.result.invoice_number; const inv = (await db.query('select * from invoices where number=$1', [num])).rows[0];
assert.deepEqual((await db.query('select p.name,sum(l.qty)::int q,sum(l.line_total_xof)::int t from invoice_lines l join products p on p.id=l.product_id where invoice_id=$1 group by 1 order by 1', [inv.id])).rows, [{ name: CUISSE.name, q: 40, t: 600000 }, { name: FOIE.name, q: 10, t: 260000 }]);
assert.equal(await one(`select count(*)::int from stock_movements where invoice_id=$1 and type='exit'`, [inv.id]) >= 2, true);
// Créances et paiement : un seul solde pour toute la commande
const cr = (await s.from('v_receivables').select('*').eq('client_name', BAYAL)).data.filter((x) => x.number === num || x.invoice_number === num); assert.equal(cr.length, 1); assert.equal(Number(cr[0].balance_xof), 860000);
await O('select record_payment($1,300000,$2::payment_method)', [num, 'wave']); assert.equal(await one('select status from invoices where number=$1', [num]), 'partielle');

// Payé en même temps : sur CETTE facture ; un paiement refusé se dit et laisse la vente
id = await demander(venteArgs({ ...v, lignes: [v.lignes[0]], paye: 100000, mode: 'cash' })); const comptant = await assistant(OWNER, { action_id: id, decision: 'confirm' });
assert.match(comptant.reply, /260 000 FCFA pour .*\n100 000 FCFA encaissés, reste 160 000 FCFA/); assert.equal(await one(`select method::text||amount_xof from payments p join invoices i on i.id=p.invoice_id where i.number=$1`, [comptant.result.invoice_number]), 'especes100000');
id = await demander({ ...venteArgs({ ...v, lignes: [v.lignes[0]] }), paye_fcfa: 9999999 }); const exces = await assistant(OWNER, { action_id: id, decision: 'confirm' }); assert.match(exces.reply, /✅ Facture[\s\S]*Le paiement n’est pas enregistré/);
// « Lagoon me doit combien ? » : la parenthèse de « (démo) » ne fait plus dire « rien »
const { runReadTool } = await import('../backend/tools.ts'); for (const [t, a] of [['creances', { client: LAGON }], ['factures', { client: LAGON }], ['clients', { recherche: LAGON }], ['stock_produits', { recherche: FOIE.name }]]) assert.ok((await runReadTool(s, t, a)).length, t);

// ─── Tout ou rien : la deuxième ligne manque de stock, rien n'est écrit ───
const stable = await etat(); id = await demander(venteArgs({ ...v, lignes: [v.lignes[0], { ...v.lignes[1], qte: 999999 }] }));
const non = await assistant(OWNER, { action_id: id, decision: 'confirm' }); assert.equal(non.ok, false); assert.match(non.reply, /Stock insuffisant pour Cuisse/); assert.deepEqual(await etat(), stable);
// Crédit dépassé : refusé sans l'accord, accepté et signalé avec ; jamais par le magasinier
const lagon = { ...v, client: LAGON }; id = await demander(venteArgs(lagon)); assert.match((await assistant(OWNER, { action_id: id, decision: 'confirm' })).reply, /limite de crédit/); assert.deepEqual(await etat(), stable);
id = randomUUID(); await clientFor(db, WH).from('assistant_actions').insert({ id, user_id: WH, tool: 'vente', args: venteArgs(lagon, true), summary: 'x' });
const magasin = await assistant(WH, { action_id: id, decision: 'confirm' }); assert.equal(magasin.ok, false); assert.doesNotMatch(magasin.reply, /\d{3} \d{3}/); assert.deepEqual(await etat(), stable);
const taches = await one(`select count(*)::int from tasks where title like 'Dérogation%'`); id = await demander(venteArgs(lagon, true)); const force = await assistant(OWNER, { action_id: id, decision: 'confirm' }); assert.equal(force.ok, true, force.reply); assert.equal(await one(`select count(*)::int from tasks where title like 'Dérogation%'`), taches + 1);
// La demande de quelqu'un d'autre reste hors de portée
assert.match(JSON.stringify(await assistant(WH, { action_id: id, decision: 'confirm' })), /introuvable/);
// Coupure avant l'exécution : la même demande renvoyée ne fait qu'une facture
const n0 = (await etat()).factures; id = await demander(venteArgs({ ...v, lignes: [v.lignes[0]] })); coupe = (u) => u.pathname.endsWith('/rpc/create_sale'); assert.equal((await assistant(OWNER, { action_id: id, decision: 'confirm' })).ok, false); coupe = () => false; assert.equal((await etat()).factures, n0);
// Nouveau client et sa première facture, en un geste
id = await demander({ ops: [{ tool: 'creer_client', args: { nom: 'Chez Awa' } }, { tool: 'vente', args: venteArgs({ ...v, client: 'Chez Awa' }) }] }, 'lot_operations');
const neuf = await assistant(OWNER, { action_id: id, decision: 'confirm' }); assert.equal(neuf.ok, true); assert.match(neuf.reply, /Client Chez Awa créé[\s\S]*860 000 FCFA pour Chez Awa/);
// Annuler une facture à plusieurs lignes remet tout le stock
const a0 = await etat(), nf = neuf.result[1]; await O('select cancel_sale($1,$2)', [nf.invoice_id, 'Erreur de saisie']);
const a1 = await etat(); assert.equal(a1.stock, a0.stock + 50); assert.equal(await one('select status from invoices where number=$1', [nf.invoice_number]), 'annulee');

// ─── Autre porte d'entrée (équipe, documents) : même fiche, une seule facture ───
const parts = [{ functionCall: { name: 'vente', args: { client: 'le lagoon', lignes: [foie] } } }, { functionCall: { name: 'vente', args: { client: 'Restaurant lagon', lignes: [poulet] } } }];
const g = await serveAssistant(db, { gemini: () => parts }); const m = [{ role: 'user', text: 'facture 10 foie et 40 poulet au lagoon' }];
const carte = await g(OWNER, { messages: m, cartes: true }); assert.equal(carte.ventes.length, 1); assert.equal(carte.ventes[0].client, LAGON); assert.equal(carte.ventes[0].lignes.length, 2);
// ─── Une perte : le lot est relu, la fiche dit combien il en reste, un numéro de lot vide n'est jamais proposé ───
{
  const { checkOps, summarizeWrite } = await import('../backend/tools.ts');
  const lot = (await s.from('v_stock_lots').select('sku,lot_number,depot_code,quantity')).data.find((x) => x.sku === FOIE.sku && Number(x.quantity) > 10), n = Number(lot.quantity);
  const op = (x) => ({ tool: 'inventaire', args: { produit: FOIE.sku, numero_lot: lot.lot_number, motif: 'abîmés', perte: true, depot: lot.depot_code, ...x } });
  const vide = op({ numero_lot: '', depot: undefined, quantite_comptee: 0 }); assert.match((await checkOps(s, [vide]))[0], new RegExp('introuvable.*' + lot.lot_number));
  const bon = op({ quantite_comptee: n - 5 }); assert.deepEqual(await checkOps(s, [bon]), []); assert.match(summarizeWrite('inventaire', bon.args, (x) => x), /Perte déclarée : 5 .*en moins.*restera/);
  assert.match((await checkOps(s, [op({ quantite_comptee: n + 5 })]))[0], /RESTE/);
}
console.log('vente-db : OK');
await db.close();
