// @ts-nocheck
import { PGlite } from '@electric-sql/pglite';
import { restFor, OWNER } from '../../tests/lab/rest-core.mjs';
import { prepare } from '../../tests/lab/prepare.mjs';
import { seed, as, WH, FIN } from '../../tests/lab/seed.mjs';
import { converse, instructions, tools } from '../../backend/brain';
import { names } from '../../backend/names';
import { runWriteTool, describeResult } from '../../backend/tools';

const sql = import.meta.glob('../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true });
const params = new URLSearchParams(location.search);
const WHO = { patron: OWNER, magasin: WH, finance: FIN }[params.get('role') ?? 'patron'];
const b64 = (o) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export const token = (sub) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp: 4102444800 })}.c2ln`;
const real = globalThis.fetch.bind(globalThis);
export const key = location.hash.match(/k=([0-9a-f]{48})/)?.[1] ?? (() => { try { return sessionStorage.essai } catch { return '' } })() ?? '';
if (key) try { sessionStorage.essai = key; } catch { /* rien */ }

const one = async (t, s, p) => Object.values((await t.query(s, p)).rows[0] ?? {})[0];
/** Trois semaines d'activité fictive, puis un conteneur qui arrive aujourd'hui. */
async function history(db) {
  const O = (f) => as(db, OWNER, f);
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await O((t) => t.query(`select admin_set_user('${WH}','magasinier',true)`)); await O((t) => t.query(`select admin_set_user('${FIN}','cfo',true)`));
  const box = async (number, supplier, lines, eta) => O((t) => one(t, 'select save_container($1::jsonb)', [JSON.stringify({ number, supplier, currency: 'USD', fx: '562', eta, invoice_ref: 'INV-' + number.slice(-4), lines })]));
  const past = await box('TCLU4821990', 'Al Noor Exports', [{ sku: 'BUF-20', expected: 1000, cost_unit: 71 }, { sku: 'CUI-10', expected: 900, cost_unit: 17 }, { sku: 'FOI-10', expected: 260, cost_unit: 15 }], day(-24));
  await O((t) => t.query('select receive_container($1,$2,$3::jsonb)', [past, 'ALM2', JSON.stringify([
    { sku: 'BUF-20', received: 1000, damaged: 0, lot: 'BF-1102', expiry: day(300), rooms: [{ room: 'G1', qty: 1000 }] },
    { sku: 'CUI-10', received: 900, damaged: 4, lot: 'CP-311', expiry: day(160), rooms: [{ room: 'G2', qty: 896 }] },
    { sku: 'FOI-10', received: 260, damaged: 0, lot: 'FB-77', expiry: day(12), rooms: [{ room: 'P1', qty: 260 }] }])]));
  await O((t) => t.query(`select set_container_fees($1,'{"fret":"2600000","douane":"5400000","transit":"900000"}')`, [past]));
  const lot = (p, q, n, exp, cost, sup, room) => O((t) => t.query('select receive_lot(p_product=>$1,p_qty=>$2::numeric,p_lot_number=>$3,p_depot=>$4,p_expiry_date=>$5::date,p_cost_unit=>$6::numeric,p_supplier=>$7,p_storage_unit=>$8)', [p, q, n, 'ALM2', exp, cost, sup, room]));
  await lot('THI-20', 120, 'TH-09', day(70), 41000, 'Pêcheurs de Yoff', 'M1');
  await lot('MOZ-10', 26, 'MZ-4', day(80), 29500, 'Fromages du Nord', 'P1');
  const sales = [[-21, 'Moussa Traders', [['BUF-20', 60, 62000], ['CUI-10', 80, 15000]]], [-17, 'Fatou Sarr', [['CUI-10', 150, 14800]]], [-15, 'Restaurant Le Lagon', [['THI-20', 12, 72000], ['MOZ-10', 6, 38000]]],
    [-11, 'Supermarché Bayal', [['BUF-20', 90, 61500], ['CUI-10', 200, 14700]]], [-8, 'Moussa Traders', [['CUI-10', 170, 14800]]], [-5, 'Mor Ndiaye', [['FOI-10', 40, 14500]]], [-3, 'Fatou Sarr', [['CUI-10', 190, 14900], ['FOI-10', 30, 14500]]],
    [-1, 'Restaurant Le Lagon', [['BUF-20', 15, 62000], ['MOZ-10', 4, 38000]]], [0, 'Mor Ndiaye', [['THI-20', 8, 70000]]]];
  const made = [];
  for (const [d, client, lines] of sales) made.push([d, (await O((t) => one(t, 'select create_sale($1,$2::jsonb,null,null,true)', [client, JSON.stringify(lines.map(([product, qty, price]) => ({ product, qty, price })))]))).invoice_id]);
  const pays = [[-14, 'Moussa Traders', 2000000, 'wave'], [-9, 'Fatou Sarr', 2220000, 'virement'], [-2, 'Supermarché Bayal', 4000000, 'cheque'], [-1, 'Mor Ndiaye', 580000, 'especes'], [0, 'Mor Ndiaye', 560000, 'especes'], [0, 'Restaurant Le Lagon', 300000, 'orange_money']];
  const paid = [];
  for (const [d, c, a, m] of pays) { const r = await O((t) => one(t, 'select record_client_payment($1,$2::bigint,$3::payment_method)', [c, a, m])); paid.push([d, r]); }
  await db.exec('set session_replication_role=replica');
  for (const [d, id] of made) {
    await db.query(`update invoices i set issue_date=current_date+$2::int,due_date=current_date+$2::int+(select payment_terms_days from clients where id=i.client_id),created_at=now()+make_interval(days=>$2::int) where id=$1`, [id, d]);
    await db.query(`update stock_movements set created_at=now()+make_interval(days=>$2::int) where invoice_id=$1`, [id, d]);
  }
  // Un encaissement peut couvrir plusieurs factures : on recale par lot d'écriture
  for (const [d, c, a, m] of pays) await db.query(`update payments p set paid_at=now()+make_interval(days=>$1::int),created_at=now()+make_interval(days=>$1::int) from invoices i join clients k on k.id=i.client_id where p.invoice_id=i.id and k.name=$2 and p.method=$3::payment_method and ($3<>'especes' or p.amount_xof=$4)`, [d, c, m, a]);
  await db.query(`update stock_movements set created_at=now()-interval '23 days' where type='entry'`);
  await db.query(`update containers set received_at=now()-interval '23 days'`);
  await db.exec('set session_replication_role=origin');
  await box('MSCU7712450', 'Allana', [{ sku: 'BUF-20', expected: 1300, cost_unit: 68 }, { sku: 'FOI-10', expected: 400, cost_unit: 14 }], day(0));
  await box('HLBU2209314', 'Frigo Atlantico', [{ sku: 'CUI-10', expected: 2400, cost_unit: 16 }], day(9));
  await db.query('select engine_scan()');
}

export let db, handle;
export async function ready() {
  db = await prepare(new PGlite(), Object.entries(sql).map(([f, s]) => [f.split('/').pop(), s]).sort(([a], [b]) => a < b ? -1 : 1));
  await seed(db); if (!params.has('neuf')) await history(db);
  handle = restFor(db);
  const session = { access_token: token(WHO), refresh_token: 'x', token_type: 'bearer', expires_in: 3e8, expires_at: 4102444800, user: { id: WHO, aud: 'authenticated', role: 'authenticated', email: 'essai@test', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' } };
  localStorage.setItem('sb-essai-auth-token', JSON.stringify(session));
  globalThis.fetch = (u, i) => fakeFetch(u, i);
}
const reply = (status, body, h = {}) => new Response(body === undefined || status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...h } });
let line = Promise.resolve();
export function fakeFetch(input, init = {}) {
  const req = input instanceof Request ? input : null;
  const url = new URL(req ? req.url : String(input), location.origin);
  const method = (init.method ?? req?.method ?? 'GET').toUpperCase();
  const headers = Object.fromEntries(new Headers(init.headers ?? req?.headers ?? {}));
  if (url.origin === location.origin && url.pathname === '/api/chat') return chat(JSON.parse(init.body), headers);
  if (url.origin === location.origin && url.pathname.startsWith('/api/') && url.pathname !== '/api/modele') return Promise.resolve(reply(503, {}));
  if (url.hostname !== 'essai.invalid') return real(input, init);
  return (async () => {
    const raw = init.body ?? (req && method !== 'GET' ? await req.text() : undefined);
    let body; try { body = raw ? JSON.parse(raw) : undefined; } catch { body = raw; }
    let claims = null; try { claims = JSON.parse(atob(headers.authorization.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { /* anonyme */ }
    try {
      if (url.pathname.startsWith('/rest/v1/')) {
        const o = await handle({ method, headers }, url, body, claims);
        if (['POST', 'PATCH'].includes(method) && !/rpc\/(cash_day|sale_quote|operations_day|direction_mode|team|touch|rep_snapshot|demo_status|log_error)/.test(url.pathname)) line = line.then(() => db.query('select engine_scan()')).catch(() => {});
        return reply(o.status, o.json, o.range ? { 'content-range': o.range } : {});
      }
      if (url.pathname === '/functions/v1/assistant') return reply(200, await decide(body));
      if (url.pathname.startsWith('/auth/v1/user')) return reply(200, JSON.parse(localStorage.getItem('sb-essai-auth-token')).user);
      return reply(404, { message: 'essai' });
    } catch (e) { return reply(e.code === '42501' ? 403 : 400, { message: e.message, code: e.code }); }
  })();
}
async function client() { return (await import('../hub/supabase')).supabase; }
async function decide(body) {
  const s = await client(); const { data: a } = await s.from('assistant_actions').select('*').eq('id', body.action_id).maybeSingle();
  if (!a) return { error: 'Action introuvable' };
  if (body.decision !== 'confirm') return { reply: '❌ Action annulée.' };
  const ops = a.tool === 'lot_operations' ? a.args.ops : [{ tool: a.tool, args: a.args }]; const out = [];
  for (const op of ops) try { out.push(describeResult(op.tool, await runWriteTool(s, op.tool, op.args))); } catch (e) { out.push(`⚠️ Impossible : ${e.message}`); break; }
  return { reply: out.join('\n') };
}
/** Même flux que le SDK, mais le modèle est appelé par le relais protégé. */
export const relay = (log = () => {}) => (o) => ({
  fullStream: (async function* () {
    const res = await real('/api/modele', { method: 'POST', signal: o.abortSignal, headers: { 'content-type': 'application/json', 'x-essai': key }, body: JSON.stringify({
      model: o.model, system: o.system, messages: o.messages, toolChoice: o.toolChoice, providerOptions: o.providerOptions,
      tools: Object.fromEntries(Object.entries(tools).map(([n, t]) => [n, { description: t.description, schema: t.inputSchema.jsonSchema }])) }) });
    if (!res.ok) throw new Error('relais ' + res.status);
    const r = res.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
    for (;;) { const c = await r.read(); if (c.done) return; buf += c.value;
      for (let i; (i = buf.indexOf('\n')) >= 0;) { const p = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
        if (p.type === 'error') { log({ model: o.model, error: p.message }); yield { type: 'error', error: new Error(p.message) }; }
        else if (p.type === 'usage') log({ model: o.model, usage: p.usage }); else yield p; } }
  })(),
});
export async function answer(turns, emit, signal, log) {
  const s = await client();
  const [c, p, f] = await Promise.all([s.from('clients').select('name'), s.from('products').select('sku,name,unit_type,default_price_xof').eq('active', true), s.from('app_settings').select('value').eq('key', 'company_name').maybeSingle()]);
  const clients = c.data.map((x) => x.name);
  return converse({ db: s, userId: WHO, turns, emit, clients, products: p.data, names: names(clients, p.data.map((x) => x.name), []), signal, stream: relay(log),
    system: instructions({ company: f.data?.value, role: 'Super Admin', language: 'Français', detailed: false, products: p.data }) });
}
async function chat(body) {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ async start(c) {
    const emit = (e) => c.enqueue(enc.encode(JSON.stringify(e) + '\n')); emit({ type: 'start' });
    try { await answer(body.turns, emit, AbortSignal.timeout(40000)); } catch { emit({ type: 'error' }); }
    c.close();
  } }), { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
}
