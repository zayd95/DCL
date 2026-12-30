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
let WHO = { patron: OWNER, magasin: WH, finance: FIN }[params.get('role') ?? 'patron'];
const b64 = (o) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export const token = (sub) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp: 4102444800 })}.c2ln`;
const real = globalThis.fetch.bind(globalThis);
export const key = location.hash.match(/k=([0-9a-f]{48})/)?.[1] ?? (() => { try { return sessionStorage.essai } catch { return '' } })() ?? '';
if (key) try { sessionStorage.essai = key; } catch { /* rien */ }

const one = async (t, s, p) => Object.values((await t.query(s, p)).rows[0] ?? {})[0];
/** Chiffres de Vue groupe donnés dans l'adresse, après le # : ils restent dans le navigateur. */
const vueDonnee = (() => { const g = location.hash.match(/g=([\w-]+)/)?.[1]; return g ? JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(g.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))) : null; })();
/** Les données de démonstration de l'app, telles que la conversation du 27 décembre les a trouvées. */
const AWA = '00000000-0000-0000-0000-0000000000a1', BIN = '00000000-0000-0000-0000-0000000000b2';
if (params.get('role') === 'awa') WHO = AWA;
/** Logo inventé, dessiné sur place. */
const logo = (nom, fond) => { const c = Object.assign(document.createElement('canvas'), { width: 360, height: 200 }), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 360, 200); x.fillStyle = fond; x.fillRect(20, 30, 320, 140); x.fillStyle = '#fff'; x.font = 'bold 62px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(nom, 180, 104, 290); return `360|200|${c.toDataURL('image/jpeg', .9)}`; };
/** Trois sociétés, un entrepôt : marchandises, clients et montants inventés. */
async function societes(db) {
  const O = (q, p) => as(db, OWNER, (t) => one(t, q, p)), J = JSON.stringify;
  await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values('${OWNER}','patron@test','{"full_name":"Patron Exemple"}'),('${AWA}','awa@test','{"full_name":"Awa Exemple"}'),('${BIN}','binta@test','{"full_name":"Binta Exemple"}'); insert into direction_pair(owner_id) values('${OWNER}');`);
  await O(`select admin_set_user('${AWA}','magasinier',true)`); await O(`select admin_set_user('${BIN}','cfo',true)`);
  const profil = (nom, code, couleur, n) => ({ company_name: nom, company_address: `${n} rue des Essais, Dakar`, company_phone: `33 000 00 0${n}`, company_ninea: `00000000${n}`, company_rccm: `SN DKR ESSAI ${n}`, company_logo: logo(code, couleur), invoice_color: couleur });
  await O(`select save_company((select id from companies where is_default),null,$1)`, [J(profil('ODS (exemple)', 'ODS', '#0b4f8a', 1))]);
  await O(`select save_company(null,'BOXUS',$1)`, [J(profil('BOXUS (exemple)', 'BOXUS', '#8a2f1d', 2))]); await O(`select save_company(null,'NEXTRADE',$1)`, [J(profil('NEXTRADE (exemple)', 'NEXTRADE', '#0d1b2a', 3))]);
  await O(`select set_member_companies('${AWA}',array['BOXUS'])`); await O(`select set_member_companies('${BIN}',array['ODS','BOXUS'])`);
  await db.exec(`insert into depots(code,name) values('ALM','Entrepôt Essai');
    insert into storage_units(depot_id,code,name,kind,capacity_tonnes) select id,x.c,x.n,x.k::depot_type,x.t from depots,(values('C1','Chambre 1','frozen',60),('C2','Chambre 2','frozen',40),('S1','Hangar sec','dry',200)) x(c,n,k,t);
    insert into products(sku,name,category,unit_type,unit_weight_kg,default_price_xof,min_stock,lead_time_days) values('BUF','Viande de buffle 20 kg','viande','carton',20,60000,0,30),('FOIE','Foie de bœuf 10 kg','abats','carton',10,15000,0,30),('FROM','Fromage mozzarella 10 kg','fromage','carton',10,40000,0,30),('CTP','Contreplaqué 18 mm','bois','piece',30,21000,0,60);`);
  for (const [n, t, l, d] of [['Hôtel Essai', '770000001', 9000000, 30], ['Boutique Exemple', '770000002', 6000000, 15], ['Menuiserie Test', '770000003', 8000000, 30]]) await O('select create_client($1,$2,$3::client_type,$4,$5)', [n, t, 'grossiste', l, d]);
  const recoit = (sku, q, lot, ch, cout, soc, j = 300) => O(`select receive_lot($1,$2,$3,'ALM',$7::date,null,$4,'XOF',null,'Fournisseur exemple',null,null,$5,null,$6)`, [sku, q, lot, cout, ch, soc, sku === 'CTP' ? null : new Date(Date.now() + j * 864e5).toISOString().slice(0, 10)]);
  await recoit('BUF', 900, 'BUF-01', 'C1', 41000, 'ODS'); await recoit('BUF', 850, 'BUF-02', 'C1', 42000, 'ODS', 340); await recoit('FOIE', 600, 'FOI-11', 'C2', 9000, 'BOXUS'); await recoit('FROM', 300, 'FRO-21', 'C2', 28000, 'BOXUS'); await recoit('CTP', 1200, 'CTP-31', 'S1', 14000, 'NEXTRADE');
  const vend = (c, l, x = {}) => O('select create_sale($1,$2)', [c, J(l.map(([product, qty, price]) => ({ product, qty, ...(price ? { price } : {}) })))]);
  await vend('Boutique Exemple', [['BUF', 60], ['FOIE', 80]]); await vend('Menuiserie Test', [['CTP', 150]]); await vend('Hôtel Essai', [['BUF', 35], ['FROM', 12]]); await vend('Hôtel Essai', [['FOIE', 40]]);
  await O(`select record_client_payment('Boutique Exemple',1500000,'especes',null,'ODS')`); await O(`select record_client_payment('Boutique Exemple',400000,'especes',null,'BOXUS')`); await O(`select record_client_payment('Menuiserie Test',1000000,'especes')`);
  if (params.has('entre')) await vend('BOXUS (exemple)', [['BUF', 200, 47000]]);
  await db.query('select engine_scan()');
}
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
  await (params.has('societes') ? societes(db) : history(db));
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
      if (vueDonnee && url.pathname === '/rest/v1/rpc/group_view') return reply(200, vueDonnee);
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
  if (!body.action_id) {
    let t = ''; const v = [];
    await answer(body.messages.map((m) => ({ role: m.role, text: m.text })), (e) => { if (e.type === 'text') t += e.value; if (e.type === 'reset') t = ''; if (e.type === 'ventes') { t = e.texte; v.push(...e.ventes); } if (e.type === 'choix') t = e.question; }, AbortSignal.timeout(40000));
    return { reply: t || '⚠️ Pas de réponse.', ...(v.length ? { ventes: v } : {}) };
  }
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
  const [c, p, f, e] = await Promise.all([s.from('clients').select('name'), s.from('products').select('sku,name,unit_type,default_price_xof').eq('active', true), s.from('app_settings').select('value').eq('key', 'company_name').maybeSingle(), s.from('companies').select('code,name,is_default,ready').eq('active', true).order('code')]);
  const clients = c.data.map((x) => x.name);
  return converse({ societes: e.data ?? [], ouverte, voix, db: s, userId: WHO, turns, emit, clients, products: p.data, names: names(clients, p.data.map((x) => x.name), [], e.data ?? []), signal, stream: relay(log),
    system: instructions({ company: f.data?.value, role: WHO === OWNER ? 'Super Admin' : 'Magasinier', language: 'Français', detailed: false, products: p.data, societes: e.data ?? [] }) });
}
async function chat(body) {
  const enc = new TextEncoder();
  return new Response(new ReadableStream({ async start(c) {
    const emit = (e) => c.enqueue(enc.encode(JSON.stringify(e) + '\n')); emit({ type: 'start' });
    try { await answer(body.turns, emit, AbortSignal.timeout(40000), undefined, body.vente, body.voix); } catch { emit({ type: 'error' }); }
    c.close();
  } }), { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
}
