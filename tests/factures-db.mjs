// Factures : numéros de démonstration à part, réglages de l'entreprise, suppression de la démo avec une vraie facture. node tests/factures-db.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs'; import { PGlite } from '@electric-sql/pglite';
import { prepare } from './lab/prepare.mjs'; import { as } from './lab/seed.mjs'; import { OWNER } from './lab/rest-core.mjs';
const D = new URL('../supabase/migrations/', import.meta.url), all = fs.readdirSync(D).filter((f) => f.endsWith('.sql')).sort().map((f) => [f, fs.readFileSync(new URL(f, D), 'utf8')]);
const last = all.findIndex(([f]) => f.includes('_factures')); const db = await prepare(new PGlite(), all.slice(0, last));
const one = async (t, s, p) => Object.values((await t.query(s, p)).rows[0] ?? {})[0]; const O = (s, p) => as(db, OWNER, (t) => one(t, s, p));
await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values('${OWNER}','patron@test','{"full_name":"Habib"}'); insert into direction_pair(owner_id) values('${OWNER}');`);
await O('select demo_seed()');
// Comme en production : un vrai client a acheté un produit de démonstration, puis une vente de démo a suivi
await O(`select create_client('Vrai Client','770001122','grossiste',50000000,30)`);
const demo = await one(db, 'select name from clients where demo order by credit_limit_xof desc limit 1'), p = (await db.query(`select p.sku from products p join v_stock_products v on v.sku=p.sku where p.demo order by v.quantity desc limit 1`)).rows[0].sku;
const sell = async (c, q = 2) => (await O('select create_sale($1,$2)', [c, JSON.stringify([{ product: p, qty: q }])])).invoice_number;
const n1 = await sell('Vrai Client'), n2 = await sell(demo); assert.match(n1, /^FAC-/); assert.match(n2, /^FAC-/);
const sum = () => one(db, 'select sum(total_xof)::bigint||\'/\'||count(*) from invoices'), before = await sum();
await db.exec(all[last][1]);
assert.equal(await sum(), before, 'montants inchangés'); assert.equal(await one(db, `select count(*)::int from invoices i join clients c on c.id=i.client_id where c.demo and i.number not like 'DEMO-%'`), 0);
assert.equal(await one(db, `select number from invoices i join clients c on c.id=i.client_id where not c.demo`), n1, 'la vraie facture garde son numéro');
const next = (n) => n.replace(/\d+$/, (x) => String(Number(x) + 1).padStart(5, '0'));
assert.match(await sell(demo), /^DEMO-\d{4}-\d{5}$/); assert.equal(await sell('Vrai Client'), next(n1), 'pas de trou après la vraie facture');
const d1 = (await O('select dispatch_fefo($1,1,$2)', [p, demo])).invoice_number, r1 = (await O('select dispatch_fefo($1,1,$2)', [p, 'Vrai Client'])).invoice_number;
assert.match(d1, /^DEMO-/); assert.equal(r1, next(next(n1)));
// Réglages
const set = (k, v) => O('select set_setting($1,$2)', [k, v]); const no = async (k, v, re) => { try { await set(k, v); } catch (e) { return assert.match(e.message, re); } assert.fail(k); };
await set('company_logo', '312|350|data:image/jpeg;base64,/9j/4AAQ'); await set('invoice_template', 'moderne'); await set('invoice_color', '#00547f,#44a334'); await set('company_email', 'a@b.sn'); await set('company_logo', '');
await no('company_logo', '1|1|data:image/svg+xml;base64,AAAA', /Logo refusé/); await no('company_logo', '9|9|data:image/jpeg;base64,' + 'A'.repeat(200001), /Logo refusé/); await no('invoice_template', 'x', /Modèle/); await no('invoice_color', 'red', /Couleur/); await no('stores', 'x', /non modifiable/);
await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values('00000000-0000-4000-8000-0000000000aa','m@t','{"full_name":"M"}')`); await O(`select admin_set_user('00000000-0000-4000-8000-0000000000aa','magasinier',true)`);
await assert.rejects(as(db, '00000000-0000-4000-8000-0000000000aa', (t) => t.query(`select set_setting('company_name','x')`))); await assert.rejects(O('select demo_invoice_number()'));
// Supprimer la démo laisse les vraies factures entières
await O('select demo_purge()');
const kept = (await db.query('select number,total_xof::int t,(select string_agg(description,\'|\') from invoice_lines l where l.invoice_id=i.id) d from invoices i order by number')).rows; assert.deepEqual(kept.map((k) => k.number), [n1, next(n1), r1]); assert(kept.every((k) => k.t > 0 && k.d), JSON.stringify(kept));
console.log('factures-db : OK');
