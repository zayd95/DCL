// @ts-nocheck
import { PGlite } from '@electric-sql/pglite';
import { restFor, OWNER } from '../../tests/lab/rest-core.mjs';
import { prepare } from '../../tests/lab/prepare.mjs';
import { as, WH, FIN } from '../../tests/lab/seed.mjs';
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
/** Les données de démonstration de l'app, telles que la conversation du 27 décembre les a trouvées. */
async function history(db) {
  const O = (q, p) => as(db, OWNER, (t) => one(t, q, p));
  await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values('${OWNER}','patron@test','{"full_name":"Awa Exemple"}'),('${WH}','magasin@test','{"full_name":"Ibou Magasin"}'); insert into direction_pair(owner_id) values('${OWNER}');`);
  await O('select demo_seed()'); await O(`select create_client('Babacar')`); await O(`select admin_set_user('${WH}','magasinier',true)`);
  await db.exec(`insert into app_settings(key,value) values('company_name','Exemple Import SARL'),('company_address','Dakar') on conflict(key) do update set value=excluded.value`);
  const lagon = await one(db, `select name from clients where name like '%Lagon%'`), foie = await one(db, `select sku from products where name like 'Foie%'`);
  const doit = Number(await one(db, `select coalesce(sum(total_xof-paid_xof),0) from invoices i join clients c on c.id=i.client_id where c.name=$1 and status in ('emise','partielle')`, [lagon]));
  if (doit < 11300000) await O(`select create_sale($1,$2::jsonb,null,null,true)`, [lagon, JSON.stringify([{ product: foie, qty: 1, price: 11300000 - doit }])]);
  await db.query('select engine_scan()');
}

export let db, handle;
export async function ready() {
  db = await prepare(new PGlite(), Object.entries(sql).map(([f, s]) => [f.split('/').pop(), s]).sort(([a], [b]) => a < b ? -1 : 1));
  await history(db);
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
  if (url.origin === location.origin && url.pathname.startsWith('/api/') && !['/api/modele', '/api/voix-essai', '/api/voix-tunnel'].includes(url.pathname)) return Promise.resolve(reply(503, {}));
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
  return { ok: !out.at(-1).startsWith('⚠️'), reply: out.join('\n') };
}
/** Même flux que le SDK, mais le modèle est appelé par le relais protégé. */
export const relay = (log = () => {}) => (o) => ({
  fullStream: (async function* () {
    const res = await real('/api/modele', { method: 'POST', signal: o.abortSignal, headers: { 'content-type': 'application/json', 'x-essai': key }, body: JSON.stringify({
      model: o.model, system: o.system, messages: o.messages, toolChoice: o.toolChoice, providerOptions: o.providerOptions,
      tools: Object.fromEntries(Object.entries(o.tools ?? tools).map(([n, t]) => [n, { description: t.description, schema: t.inputSchema.jsonSchema }])) }) });
    if (!res.ok) throw new Error('relais ' + res.status);
    const r = res.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = '';
    for (;;) { const c = await r.read(); if (c.done) return; buf += c.value;
      for (let i; (i = buf.indexOf('\n')) >= 0;) { const p = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
        if (p.type === 'error') { log({ model: o.model, error: p.message }); yield { type: 'error', error: new Error(p.message) }; }
        else if (p.type === 'usage') log({ model: o.model, usage: p.usage }); else yield p; } }
  })(),
});
export async function answer(turns, emit, signal, log, ouverte, voix = false) {
  const s = await client();
  const [c, p, f] = await Promise.all([s.from('clients').select('name'), s.from('products').select('sku,name,unit_type,default_price_xof').eq('active', true), s.from('app_settings').select('value').eq('key', 'company_name').maybeSingle()]);
  const clients = c.data.map((x) => x.name);
  return converse({ ouverte, voix, db: s, userId: WHO, turns, emit, clients, products: p.data, names: names(clients, p.data.map((x) => x.name), []), signal, stream: relay(log),
    system: instructions({ company: f.data?.value, role: 'Super Admin', language: 'Français', detailed: false, products: p.data }) });
}
async function chat(body) {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ async start(c) {
    const emit = (e) => c.enqueue(enc.encode(JSON.stringify(e) + '\n')); emit({ type: 'start' });
    try { await answer(body.turns, emit, AbortSignal.timeout(40000), undefined, body.vente, body.voix); } catch { emit({ type: 'error' }); }
    c.close();
  } }), { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
}
