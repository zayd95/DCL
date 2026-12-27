import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { names } from '../backend/names';
import { checkPeople, compact, converse, tools, type Event } from '../backend/brain';
import { chatTurns, freeChat, staysLocal } from '../src/hub/brain/freeChat';

const clients = ['Dibiterie Chez Mor', 'Moussa Traders', 'Moussa Fall', 'Marché Kermel Viandes', 'Awa Sène'];
const n = () => names(clients, ['Viande de buffle', 'Foie de bœuf']);

test('les outils Node et Supabase restent identiques', () => {
  const lire = (f: string) => fs.readFileSync(f, 'utf8').replace('"npm:@supabase/supabase-js@2"', '"@supabase/supabase-js"')
    .replace(/"(?:\.\.\/_shared|\.)\/(format|rapprocher|vente)\.(?:ts|js)"/g, '"./$1.js"');
  assert.equal(fs.readFileSync('backend/tools.ts', 'utf8'), lire('supabase/functions/assistant/tools.ts'));
  for (const f of ['rapprocher', 'vente']) assert.equal(fs.readFileSync(`backend/${f}.ts`, 'utf8'), lire(`supabase/functions/_shared/${f}.ts`));
  assert.ok(Object.keys(tools).length >= 24);
});
test('aucun nom ni téléphone de client ne part, et tout revient à l’écran', () => {
  const x = n();
  const sent = x.mask('mor doit combien ? et AWA SENE (77 555 01 02), Moussa Fall aussi', true);
  assert.doesNotMatch(sent, /mor\b|awa|sene|moussa|fall|555/i);
  assert.match(x.unmask(sent), /Dibiterie Chez Mor doit combien \? et Awa Sène \(77 555 01 02\), Moussa Fall aussi/);
  assert.match(x.mask('Moussa a payé', true), /^CLT\d\/CLT\d a payé$/);
  assert.equal(x.mask('le prix du marché des viandes, 2 foies, une commande et la mort', true), 'le prix du marché des viandes, 2 foies, une commande et la mort');
  const data = x.maskData([{ client_name: 'Awa Sène', title: 'Relancer Dibiterie Chez Mor' }]);
  assert.doesNotMatch(JSON.stringify(data), /Awa|Mor/);
  assert.equal(x.unmaskData({ client: x.mask('Awa Sène') }).client, 'Awa Sène');
  assert.equal(x.mask('montant 1 250 000 FCFA lot 20261225'), 'montant 1 250 000 FCFA lot 20261225');
});
test('les commerciaux ont leur propre code', () => {
  const x = names(clients, [], ['Aliou Ba']);
  assert.equal(x.mask('Aliou a versé 200 000', true), 'COM1 a versé 200 000');
  assert.equal(x.unmask('COM1 et COMPTE'), 'Aliou Ba et COMPTE');
});
test('captures du 26 décembre : nom incomplet, suite sans nom, vente proposée', async () => {
  const real = ['Restaurant Le Lagon (démo)', 'Moussa Traders (démo)', 'Supermarché Bayal (démo)'];
  const x = names(real, ['Foie de bœuf'], ['Kindy Diallo']);
  const code = x.mask('Moussa Traders (démo)');
  assert.equal(x.mask('Moussa me doit combien ?', true), `${code} me doit combien ?`);
  assert.equal(x.mask('Moussa traders', true), code);
  assert.equal(x.mask('Kindy Diallo a versé', true), 'COM1 a versé');
  assert.equal(x.mask('Oury Diallo Sarl', true), 'Oury Diallo Sarl');
  assert.equal(names(['Moussa Fall', 'Moussa Traders']).mask('moussa fall', true), 'CLT1');
  for (const t of ['Moussa me doit combien ?', 'Moussa traders', 'Prépare lui 5 foie', 'Prepare le 5 foie']) assert.equal(staysLocal(t, false), false);
});
test('« Moussa Diop » n’est pas « Moussa Traders Diop »', async () => {
  const x = names(['Moussa Traders (démo)', 'Restaurant Le Lagon (démo)']); assert.equal(x.mask('vends 10 foie à Moussa Diop', true), 'vends 10 foie à CLT1 Diop');
  assert.equal(x.ecrit('CLT1 Diop'), 'Moussa Diop'); assert.equal(x.ecrit('CLT1'), 'Moussa Traders (démo)'); assert.equal(x.ecrit('Traore'), 'Traore');
  const r = await play([[vente('CLT2 Diop')]], [{ role: 'user', text: 'vends 5 buffle à Moussa Diop' }]); const v = (r.events[0] as any).ventes[0];
  assert.equal(v.client, ''); assert.equal(v.dit, 'Moussa Diop'); assert.ok(v.choix.length);
});
test('un code coupé en morceaux est reconstitué', () => {
  const x = n(); let out = '';
  const code = x.mask('Awa Sène');
  const s = x.stream((v) => { out += v; });
  for (const c of `Oui ${code}, CLTC et Total ${code}`) s.push(c);
  s.end();
  assert.equal(out, 'Oui Awa Sène, CLTC et Total Awa Sène');
});
test('totaux calculés par le code, téléphones retirés', () => {
  const c = compact([{ client: 'a', balance_xof: '100', phone: '77' }, { client: 'b', balance_xof: 50, phone: null }]) as any;
  assert.deepEqual(c.totaux, { balance_xof: 150 });
  assert.equal(JSON.stringify(c).includes('phone'), false);
  assert.equal((compact([{ sku: 'A', unit_type: 'c', quantity: 1 }, { sku: 'B', unit_type: 'c', quantity: 2 }]) as any).totaux, undefined);
});

type Part = Record<string, unknown>;
const call = (toolName: string, input: Part) => ({ type: 'tool-call', toolCallId: toolName, toolName, input });
async function play(steps: Part[][], turns = [{ role: 'user' as const, text: 'Mor me doit combien ?' }], quote?: unknown) {
  const sent: any[] = [], inserted: any[] = [], events: Event[] = [];
  const rows: Record<string, unknown[]> = {
    v_receivables: [{ client_name: 'Dibiterie Chez Mor', balance_xof: 185000 }], products: [{ sku: 'BUF', name: 'Viande de buffle' }],
  };
  const query = (table: string): any => new Proxy({}, { get: (_, k) => {
    if (k === 'then') return (ok: (v: unknown) => void) => ok({ data: rows[table] ?? [], error: null });
    if (k === 'insert') return (v: unknown) => { inserted.push({ table, v }); return { select: () => ({ single: async () => ({ data: { id: 'act' }, error: null }) }) }; };
    return () => query(table);
  } });
  let i = 0;
  await converse({
    db: { from: query, rpc: () => quote ? Promise.resolve({ data: quote, error: null }) : query('') } as any, userId: 'u', turns, names: n(), clients, products: [{ sku: 'BUF', name: 'Viande de buffle', unit_type: 'carton', default_price_xof: 100 }], system: 's', emit: (e) => events.push(e), signal: new AbortController().signal,
    stream: ((o: any) => { sent.push(JSON.stringify(o.messages)); const parts = steps[i++] ?? []; return { fullStream: (async function* () { yield* parts; })() }; }) as any,
  });
  return { sent, inserted, events };
}
test('lit les données, protège les noms à chaque étape, répond avec le vrai nom', async () => {
  const code = n().mask('Dibiterie Chez Mor');
  const r = await play([[call('creances', { client: code })], [{ type: 'text-delta', text: `${code} doit 185 000 FCFA.` }]]);
  assert.equal(r.sent.length, 2);
  for (const s of r.sent) assert.doesNotMatch(s, /\bMor\b/);
  assert.match(r.sent[1], /185000/);
  assert.equal(r.events.filter((e) => e.type === 'text').map((e: any) => e.value).join(''), 'Dibiterie Chez Mor doit 185 000 FCFA.');
  assert.equal(r.inserted.length, 0);
});
const vente = (client: string, qte = 5, more = {}) => call('vente', { client, lignes: [{ produit: 'BUF', quantite: qte }], ...more });
test('une vente ouvre seulement une fiche à confirmer, sans rien écrire', async () => {
  const r = await play([[vente(n().mask('Dibiterie Chez Mor'))]]);
  assert.equal(r.inserted.length, 0); assert.equal(r.sent.length, 1);
  const v = (r.events.find((e) => e.type === 'ventes') as any).ventes;
  assert.deepEqual(v.map((x: any) => [x.client, x.lignes[0].sku, x.lignes[0].qte]), [['Dibiterie Chez Mor', 'BUF', 5]]);
});
test('vente mêlée à autre chose : stock et crédit dits avant Confirmer', async () => {
  const mix = (client = 'CLT1') => [[call('creer_client', { nom: 'Nouveau' }), vente(client, 50)], [{ type: 'text-delta', text: 'Pas possible.' }]];
  const short = await play(mix(), undefined, { ok: false, over_limit: false, total: 1, lines: [{ product: 'Buffle', available: 8, qty: 50, price: 100, warnings: ['Stock insuffisant : 8 disponible(s)'] }] });
  assert.equal(short.inserted.length, 0); assert.match(short.sent[1], /8 disponible/);
  const over = await play(mix(), undefined, { ok: false, over_limit: true, balance: 10, credit_limit: 20, total: 50, lines: [] }); assert.equal(over.inserted.length, 0); assert.match(over.sent[1], /crédit du client dépassé/);
  const neuf = await play(mix('Nouveau'), undefined, { ok: true, lines: [] }); assert.equal(neuf.inserted[0].v.tool, 'lot_operations'); assert.match(neuf.inserted[0].v.summary, /Une facture pour Nouveau/);
});
test('produit inconnu ou quantité absente : réglés sur la fiche, pas par une question', async () => {
  const bad = await play([[call('vente', { client: 'CLT1', lignes: [{ produit: 'ZZZ', mots: 'crevettes' }] })]]);
  assert.deepEqual((bad.events[0] as any).ventes[0].lignes, [{ sku: '', nom: '', unite: '', qte: 0, dit: 'crevettes', choix: [] }]);
  const tout = await play([[call('creances', {}), call('vente', { client: 'CLT1', lignes: [{ produit: 'BUF' }] })], [{ type: 'text-delta', text: 'ok' }]]);
  assert.equal(tout.sent.length, 2, 'quantité à lire d’abord');
});
test('client inconnu : la fiche le demande ; un paiement approximatif trouve le bon nom', async () => {
  const r = await play([[vente('Babacar')]]);
  assert.deepEqual([(r.events[0] as any).ventes[0].client, (r.events[0] as any).ventes[0].dit], ['', 'Babacar']);
  const ops = [{ tool: 'encaissement_client', args: { client: 'awa sene', montant_fcfa: 2 } as Record<string, unknown> }];
  assert.deepEqual(checkPeople(ops, clients), []);
  assert.equal(ops[0].args.client, 'Awa Sène');
  assert.match(checkPeople([{ tool: 'encaissement_client', args: { client: 'Moussa', montant_fcfa: 0 } }], clients)[0], /Moussa Traders, Moussa Fall/);
  assert.match(checkPeople([{ tool: 'encaissement_client', args: { client: 'Zorro', montant_fcfa: 1 } }], clients)[0], /pas dans la liste/);
  assert.deepEqual(checkPeople([{ tool: 'creer_client', args: { nom: 'Babacar' } }, { tool: 'vente', args: { client: 'Babacar' } }], clients), []);
  const lu = await play([[call('creances', { client: 'Dibiteri mor' })], [{ type: 'text-delta', text: 'ok' }]]); assert.equal(lu.sent.length, 2);
});
test('commercial ou caisse : passe la main sans rien écrire', async () => {
  const r = await play([[call('outil_specialise', { sujet: 'commercial' })]]);
  assert.deepEqual(r.events, [{ type: 'handoff' }]);
});
test('côté téléphone : historique complet, dossiers ouverts, repli', async () => {
  const turns = chatTurns([{ role: 'user', text: 'a' }, { role: 'model', text: 'b' }, { role: 'model', text: '⚠️ x' }], 'c');
  assert.deepEqual(turns.map((t) => t.text), ['a', 'b', 'c']);
  assert.equal(staysLocal('150000', true), true);
  assert.equal(staysLocal('150000', false), false);
  assert.equal(staysLocal('explique-moi pourquoi mon stock baisse', true), false);
  assert.equal(staysLocal('Retiens que Mor préfère le matin', false), true);
  const real = globalThis.fetch;
  const base = { turns, token: 't', language: 'Français', detailed: false, display: () => {}, stage: () => {} };
  const body = (...e: object[]) => async () => new Response(e.map((x) => JSON.stringify(x) + '\n').join(''));
  try {
    globalThis.fetch = body({ type: 'start' }, { type: 'text', value: 'je…' }, { type: 'reset' }, { type: 'text', value: 'Oui.' }, { type: 'done' }) as any;
    assert.deepEqual(await freeChat(base), { text: 'Oui.' });
    globalThis.fetch = body({ type: 'start' }, { type: 'handoff' }) as any;
    assert.equal(await freeChat(base), undefined);
    globalThis.fetch = ((_: string, o: any) => new Promise((_ok, no) => o.signal.addEventListener('abort', () => no(new Error('stop'))))) as any;
    const t0 = Date.now();
    assert.equal(await freeChat({ ...base, patience: 50 }), undefined);
    assert.ok(Date.now() - t0 < 1000);
  } finally { globalThis.fetch = real; }
});
test('modèle refusé : le suivant répond, sans doublon ni nouvelle attente', async () => {
  const seen: string[] = [], events: Event[] = [];
  const go = () => converse({
    db: {} as any, userId: 'u', turns: [{ role: 'user', text: 'salut' }], names: n(), system: 's', emit: (e) => events.push(e), signal: new AbortController().signal,
    stream: ((o: any) => { seen.push(o.model); const bad = seen.length === 1; return { fullStream: (async function* () {
      yield { type: 'text-delta', text: bad ? 'Sal' : 'Salut !' }; if (bad) yield { type: 'error', error: new Error('403') }; })() }; }) as any,
  });
  await go(); await go();
  assert.equal(seen.length, 3);
  assert.notEqual(seen[0], seen[1]); assert.equal(seen[1], seen[2]);
  assert.deepEqual(events.slice(0, 4), [{ type: 'text', value: 'Sal' }, { type: 'reset' }, { type: 'text', value: 'Salut !' }, { type: 'done' }]);
});
