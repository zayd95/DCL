import assert from 'node:assert/strict';
// Répétition de la mise en ligne : la base telle qu'elle est aujourd'hui, avec la démo, puis les mises à jour restantes.
import fs from 'node:fs'; import { PGlite } from '@electric-sql/pglite'; import { prepare } from './lab/prepare.mjs'; import { as } from './lab/seed.mjs'; import { OWNER } from './lab/rest-core.mjs';
const D = new URL('../supabase/migrations/', import.meta.url); const all = fs.readdirSync(D).sort().map((f) => [f, fs.readFileSync(new URL(f, D), 'utf8')]);
const live = (f) => f < '20261213' || f.startsWith('20261225115400');
const db = await prepare(new PGlite(), all.filter(([f]) => live(f)));
const one = async (t, s, p) => Object.values((await t.query(s, p)).rows[0] ?? {})[0];
await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values('${OWNER}','patron@test','{"full_name":"Habib"}'); insert into direction_pair(owner_id) values('${OWNER}');`);
await as(db, OWNER, (t) => t.query('select demo_seed()'));
for (let i = 0; i < 3; i++) await db.query('select engine_scan()');
await db.exec(`insert into tasks(kind,title,body,dedupe_key) select kind,title,body,dedupe_key||':vieux' from tasks where status='ouverte'`);
const sums = async () => [await one(db, 'select sum(quantity) from stock_balances'), await one(db, 'select sum(balance_xof) from v_receivables'), await one(db, 'select count(*) from invoices'), await one(db, 'select sum(value_xof) from v_stock_lots')].map(Number);
const before = await sums(), open = Number(await one(db, `select count(*) from tasks where status='ouverte'`));
for (const [f, sql] of all.filter(([f]) => !live(f))) try { await db.exec(sql); } catch (e) { throw new Error(f + ' : ' + e.message); }
assert.deepEqual(await sums(), before, 'stock, créances et factures inchangés');
await db.query('select engine_scan()'); const after = Number(await one(db, `select count(*) from tasks where status='ouverte'`));
assert.ok(after <= open); assert.equal(Number(await one(db, `select count(*) from (select topic_key(dedupe_key) k from tasks where status='ouverte' and topic_key(dedupe_key) is not null group by 1 having count(*)>1) x`)), 0);
await as(db, OWNER, async (t) => { await t.query('select operations_day()'); await t.query('select refresh_alerts()'); await t.query('select cash_day()'); await t.query('select backup_snapshot()'); await t.query('select demo_purge()'); });
assert.equal(Number(await one(db, 'select count(*) from depots')), 0);
console.log('upgrade-db : OK', { before, open, after });
