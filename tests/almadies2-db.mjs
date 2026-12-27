// Répétition générale du premier conteneur à Almadies 2, sur une base éphémère : node tests/almadies2-db.mjs
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dir = 'supabase/migrations/';
const sql = (s) => fs.readFileSync(dir + fs.readdirSync(dir).find((x) => x.endsWith(s + '.sql')), 'utf8').replace('create extension if not exists pgcrypto;', '');
const db = new PGlite();
const one = async (s, p) => Object.values((await db.query(s, p)).rows[0])[0];
const fails = (p, re) => assert.rejects(p, re);
try {
  await db.exec(`create schema auth;create role authenticated;create role anon;create role service_role;create publication supabase_realtime;
create table auth.users(id uuid primary key,email text,phone text,raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create function auth.role() returns text language sql as $$select 'authenticated'::text$$;`);
  for (const m of ['01_core_schema', '02_business_logic', '03_security', '04_lock_internal_functions', '05_realtime_stock', '06_engine', '09_app_settings', '10_realtime_tasks', '12_cold_rooms', '13_lots_room_view', '14_operations_day', '15_demo', '16_rooms_per_balance_demo_containers', '17_team_security_collections', '18_billing', '19_pilot', '20_decisions', '21_commerciaux', '24_sale_same_product', '25_containers'])
    await db.exec(sql(m)).catch((e) => { throw new Error(m + ' : ' + e.message); });
  await db.exec(`insert into auth.users(id) values(auth.uid()) on conflict do nothing;
insert into profiles(id,role,active) values(auth.uid(),'manager',true) on conflict(id) do update set role='manager',active=true;
insert into depots(code,name) values('ALM2','Almadies 2');
insert into storage_units(depot_id,code,name,kind,capacity_tonnes) select id,v.c,v.n,'frozen',v.t from depots,(values('G1','Grande chambre 1',60),('G2','Grande chambre 2',60),('M1','Chambre moyenne',30),('P1','Petite chambre',15)) v(c,n,t);
insert into products(sku,name,category,unit_type,unit_weight_kg,default_price_xof) values('BUF','Buffle 20 kg','viande','carton',20,60000),('FOIE','Foie 10 kg','abats','carton',10,20000);
insert into clients(name,credit_limit_xof,payment_terms_days) values('Premier Client',5000000,7);`);
  const plan = { number: 'mscu 123456-7', supplier: 'Fournisseur Inde', invoice_ref: 'INV-1', currency: 'USD', fx: 600, lines: [{ sku: 'BUF', expected: 1000, cost_unit: 80 }, { sku: 'FOIE', expected: 500, cost_unit: 20 }] };
  const id = await one('select save_container($1)', [JSON.stringify(plan)]);
  await fails(db.query('select save_container($1)', [JSON.stringify(plan)]), /existe déjà/);
  const count = (buf, rooms) => JSON.stringify([
    { sku: 'BUF', received: buf, damaged: 5, lot: 'B1', expiry: '2099-01-01', rooms }, { sku: 'FOIE', received: 500, damaged: 0, lot: 'F1', expiry: '2099-01-01', rooms: [{ room: 'P1', qty: 500 }] }]);
  const take = (l) => one(`select receive_container($1,'ALM2',$2)`, [id, l]);
  // Mauvais rangement : rien n'entre, même la première ligne
  await fails(take(count(990, [{ room: 'G1', qty: 100 }])), /985 cartons à ranger, 100 placés/);
  await fails(take(count(990, [{ room: 'G1', qty: 500 }, { room: 'XX', qty: 485 }])), /Chambre introuvable/);
  assert.equal(await one('select count(*)::int from lots'), 0);
  await take(count(990, [{ room: 'G1', qty: 500 }, { room: 'G2', qty: 485 }]));
  await fails(take(count(990, [])), /déjà reçu/);
  assert.equal(Number(await one('select sum(quantity) from stock_balances')), 1485);
  assert.equal(await one(`select count(*)::int from v_storage_rooms where depot_code='ALM2' and used_cartons>0`), 3);
  // Frais connus plus tard : répartis au poids, puis corrigés sans cumul
  const buy = Number(await one(`select cost_unit_xof from lots where lot_number='B1'`));
  assert.equal(buy, 48000);
  await one(`select set_container_fees($1,'{"fret":"1"}')`, [id]);
  await one(`select set_container_fees($1,'{"fret":"6000000","douane":"4000000"}')`, [id]);
  const rows = (await db.query(`select lot_number n,original_qty q,fees_unit_xof f,cost_unit_xof c from lots order by 1`)).rows;
  assert.ok(Math.abs(rows.reduce((s, r) => s + r.q * r.f, 0) - 10_000_000) < 20);
  assert.deepEqual(rows.map((r) => [r.n, Number(r.q)]), [['B1', 500], ['B1/2', 485], ['F1', 500]]);
  assert.ok(Math.abs(rows[0].f - 2 * rows[2].f) < 0.02 && rows[0].f === rows[1].f);
  assert.equal(Number(rows[0].c), 48000 + Number(rows[0].f));
  // La vente voit le vrai prix de revient : 55 000 couvrait l'achat, plus les frais
  const q = await one(`select sale_quote('Premier Client','[{"product":"BUF","qty":10,"price":55000}]')`);
  assert.equal(Number(q.cost), Math.round(10 * Number(rows[0].c)));
  assert.equal((await one('select pilot_snapshot()')).find((x) => x.lot === 'B1').cost, 48000);
  const sale = await one(`select create_sale('Premier Client','[{"product":"BUF","qty":10}]')`);
  await one(`select record_client_payment('Premier Client',200000,'wave')`);
  assert.equal(Number(await one('select balance_xof from v_client_balances')), sale.total_xof - 200000);
  await db.exec(`update profiles set role='magasinier'`);
  await fails(one(`select set_container_fees($1,'{}')`, [id]), /./);
  console.log('almadies2-db : OK', { fraisParCarton: rows.map((r) => [r.n, Number(r.f)]), facture: sale.total_xof });
} finally { await db.close(); }
