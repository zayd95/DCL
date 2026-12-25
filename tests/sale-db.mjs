// Vente avec le même produit sur plusieurs lignes, sur une base éphémère : node tests/sale-db.mjs
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const dir = 'supabase/migrations/';
const migration = (s) => fs.readFileSync(dir + fs.readdirSync(dir).find((x) => x.endsWith(s + '.sql')), 'utf8')
  .replace('create extension if not exists pgcrypto;', '');
const db = new PGlite();
const one = async (s, p) => Object.values((await db.query(s, p)).rows[0])[0];
const sell = (lines, force = false) => one(`select create_sale('Mor',$1::jsonb,null,null,$2)`, [JSON.stringify(lines), force]);
const quote = (lines) => one(`select sale_quote('Mor',$1::jsonb)`, [JSON.stringify(lines)]);
const stock = async () => Number(await one('select sum(quantity) from stock_balances'));
const invoices = async () => Number(await one('select count(*) from invoices'));
try {
  await db.exec(`create schema auth;create role authenticated;create role anon;create role service_role;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create function auth.role() returns text language sql as $$select 'authenticated'::text$$;`);
  await db.exec(migration('01_core_schema'));
  await db.exec(migration('02_business_logic'));
  await db.exec('create table if not exists tasks(id uuid default gen_random_uuid(),kind text,severity text,title text,body text,dedupe_key text);');
  await db.exec(migration('24_sale_same_product'));
  await db.exec(`insert into auth.users(id) values(auth.uid()) on conflict do nothing;
insert into profiles(id,role) values(auth.uid(),'manager') on conflict(id) do update set role='manager';
insert into depots(code,name) values('ALM','Almadies');
insert into products(sku,name,default_price_xof) values('BUF','Buffle',500);
insert into clients(name,credit_limit_xof) values('Mor',0);
select receive_lot('BUF',5,'L1','ALM',p_expiry_date=>current_date+10,p_cost_unit=>100,p_cost_currency=>'XOF');
select receive_lot('BUF',3,'L2','ALM',p_expiry_date=>current_date+20,p_cost_unit=>200,p_cost_currency=>'XOF');`);

  // 8 en stock, deux lignes de 7 : refusé, même avec dérogation, et rien n'est écrit
  const over = [{ product: 'BUF', qty: 7 }, { product: 'BUF', qty: 7 }];
  const bad = await quote(over);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.lines.map((l) => l.available), [8, 1]);
  await assert.rejects(sell(over), /demandé 14, disponible 8/);
  await assert.rejects(sell(over, true), /demandé 14, disponible 8/);
  assert.deepEqual([await stock(), await invoices()], [8, 0]);

  // Deux prix pour le même produit, total disponible : accepté, facturé = sorti, coût exact
  const fine = [{ product: 'BUF', qty: 4, price: 500 }, { product: 'BUF', qty: 4, price: 450 }];
  const good = await quote(fine);
  assert.equal(good.ok, true);
  assert.equal(Number(good.cost), 4 * 100 + 1 * 100 + 3 * 200);
  const sale = await sell(fine);
  assert.equal(sale.total_xof, 3800);
  assert.equal(sale.picks.reduce((s, p) => s + p.qty, 0), 8);
  assert.equal(Number(await one('select sum(qty*unit_price_xof) from invoice_lines')), 3800);
  assert.equal(await stock(), 0);

  // Une seule ligne : inchangé
  await assert.rejects(sell([{ product: 'BUF', qty: 1 }]), /Stock insuffisant/);
  console.log('sale-db : OK');
} finally {
  await db.close();
}
