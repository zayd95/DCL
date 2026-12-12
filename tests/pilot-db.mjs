import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
const migration = (s) => {
  let dir = 'supabase/migrations/';
  return fs.readFileSync(
    dir + fs.readdirSync(dir).find((x) => x.endsWith(s + '.sql')),
    'utf8',
  );
};
const run = (s) => db.exec(s);
try {
  await run(`create schema auth; create role authenticated; create role anon; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;`);
  await run(
    migration('core_schema').replace(
      'create extension if not exists pgcrypto;',
      '',
    ),
  );
  await run(
    'alter table profiles add column active boolean default true;' +
      migration('17_team_security_collections').match(
        /create or replace function public.app_role[^]*?\$\$;/,
      )[0] +
      migration('03_security').match(
        /create or replace function public.has_role[^]*?\$\$;/,
      )[0],
  );
  await run(migration('19_pilot'));
  await run(migration('20_decisions'));
  await run(`insert into auth.users values(auth.uid());insert into profiles(id,role) values(auth.uid(),'cfo');
insert into products(name,sku) values('Test','AA');
insert into clients(name) values('Client');
insert into lots(product_id,lot_number,original_qty) select id,unnest(array['A','B']),2 from products;
insert into invoices(client_id,number,total_xof) select id,'FV',6 from clients;
insert into invoice_lines(invoice_id,lot_id,description,qty,unit_price_xof) select i.id,l.id,'test',1,3 from invoices i,lots l;
insert into payments(invoice_id,amount_xof) select id,5 from invoices;
insert into lots(product_id,lot_number,original_qty,owner_client_id) select p.id,'T',2,c.id from products p,clients c;
set role authenticated`);
  const snap = async () =>
    (await db.query('select pilot_snapshot() as lots')).rows[0].lots;
  const lots = await snap();
  assert.equal(lots.length, 2);
  const sale = lots[0].sales[0];
  assert.ok(sale.issued && sale.clientId && lots[0].productId);
  assert.equal(sale.eligible, true);
  assert.equal(sale.settled, false);
  await run(
    "reset role; insert into invoices(client_id,number,due_date,total_xof) select id,'LATE',current_date-1,100 from clients; insert into invoice_lines(invoice_id,lot_id,description,qty,unit_price_xof) select i.id,l.id,'other',1,100 from invoices i,lots l where i.number='LATE' and l.lot_number='T'; set role authenticated",
  );
  assert.equal((await snap())[0].sales[0].eligible, false);
  await run(
    "reset role; update invoices set status='annulee' where number='LATE'; update clients set active=false; set role authenticated",
  );
  assert.equal((await snap())[0].sales[0].uniqueClient, false);
  assert.equal((await snap())[0].sales[0].eligible, false);
  assert.equal(lots[0].sales[0].receipts[0].amount, 5);
  assert.equal(
    lots.reduce((n, l) => n + l.sales[0].paid, 0),
    5,
  );
  const update = `select review_lot('${lots[0].id}',0,'boxus','ods',2,500,'F-1')`;
  await run(update);
  assert.equal(
    (await snap()).find((l) => l.reviews.length).reviews[0].owner,
    'BOXUS',
  );
  await assert.rejects(run(update), /modifié/);
  await assert.rejects(run('delete from lot_reviews'));
  await run(
    "reset role;update profiles set role='manager';set role authenticated",
  );
  await snap();
  await assert.rejects(run(update), /finance/);
  await run(
    "reset role;update profiles set role='magasinier';set role authenticated",
  );
  await assert.rejects(snap(), /refusé/);
  await run(
    "reset role;update profiles set role='admin',active=false;set role authenticated",
  );
  await assert.rejects(snap(), /refusé/);
  console.log('SQL OK');
} catch (e) {
  console.error(e.message, e.position);
  process.exitCode = 1;
} finally {
  await db.close();
}
