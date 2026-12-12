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
  await run('reset role');
  await run(migration('21_commerciaux'));
  await run(`insert into depots(code,name) values('D','Dakar');
  insert into stock_movements(lot_id,depot_id,type,qty) select l.id,d.id,'entry',100 from lots l,depots d where l.lot_number='A';
  set role authenticated`);
  const rep = async () =>
    (await db.query('select rep_snapshot() as s')).rows[0].s;
  const post = async (p) =>
    (await db.query('select rep_post($1::jsonb) as id', [JSON.stringify(p)]))
      .rows[0].id;
  const account = await post({
    kind: 'create',
    name: 'Commercial test',
    ceiling: 10000,
  });
  const other = await post({ kind: 'create', name: 'Autre' });
  const { lot, depot } = (await rep()).stock[0];
  const due = '2099-02-01';
  const base = {
    account,
    lot,
    depot,
    due,
    price: 100,
    qty: 50,
    ref: 'D1',
    kind: 'deposit',
  };
  const op = (changes) => post({ ...base, ...changes });
  await op({});
  const parent = (await rep()).events[0].id;
  const findLot = async () => (await snap()).find((l) => l.id === lot);
  assert.equal((await findLot()).held, 50);
  assert.equal((await findLot()).sales.length, 1);
  await assert.rejects(op({ ref: 'd1' }), /déjà/);
  await assert.rejects(op({ kind: 'sold', parent, account: other, ref: 'X' }));
  await assert.rejects(
    op({ kind: 'sold', parent, qty: 51, ref: 'X' }),
    /insuffisant/,
  );
  await assert.rejects(op({ kind: 'credit', price: 101, ref: 'X' }), /Plafond/);
  await op({ kind: 'cash', amount: 1500, method: 'wave', ref: 'P1' });
  await op({ kind: 'sold', qty: 20, parent, ref: 'S1', price: 1 });
  assert.equal((await findLot()).stock, 50);
  assert.equal((await rep()).events[0].balance, 500);
  await op({ kind: 'return', parent, qty: 10, ref: 'R1' });
  await op({ kind: 'credit', qty: 10, ref: 'C1' });
  await op({ kind: 'cash', amount: 800, method: 'especes', ref: 'P2' });
  const a = await findLot();
  assert.equal(a.held, 20);
  assert.equal(a.stock, 50);
  assert.deepEqual(
    a.sales.filter((s) => s.commercial).map((s) => [s.amount, s.paid]),
    [
      [2000, 2000],
      [1000, 300],
    ],
  );
  assert.equal((await rep()).events[0].balance, 700);
  await op({ kind: 'cash', amount: 900, method: 'wave', ref: 'P3' });
  assert.equal((await rep()).events[0].balance, -200);
  await assert.rejects(
    op({ kind: 'credit', qty: 2, due: '2000-01-01', ref: 'X' }),
    /Échéance/,
  );
  assert.equal((await findLot()).stock, 50);
  await op({
    account: other,
    kind: 'opening',
    amount: 1250,
    due: '2020-01-01',
  });
  await assert.rejects(
    op({ account: other, kind: 'advance', amount: 150, ref: 'D2' }),
    /Ouverture/,
  );
  assert.equal((await rep()).events[0].outstanding, 1250);
  await assert.rejects(run('select * from rep_events'));
  await run(
    "reset role;update profiles set role='magasinier';set role authenticated",
  );
  await assert.rejects(rep(), /refusé/);
  await assert.rejects(op({ ref: 'Z' }), /refusé/);
  await run("reset role;update profiles set role='cfo';set role authenticated");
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
  await run('reset role');
  await run(migration('22_direction'));
  const access = async () =>
    (await db.query('select direction_mode() as mode')).rows[0].mode;
  const journal = async () =>
    (
      await db.query(
        'select direction_receipts(current_date,current_date) as list',
      )
    ).rows[0].list;
  const ceo = '00000000-0000-0000-0000-000000000002';
  const staff = '00000000-0000-0000-0000-000000000003';
  await run(`update profiles set active=true;
    insert into auth.users values ('${ceo}'),('${staff}');
    insert into profiles(id,role,active) values ('${ceo}','manager',true),('${staff}','cfo',true);`);
  const assign = `insert into direction_pair(owner_id,ceo_id) values(auth.uid(),'${ceo}')`;
  await assert.rejects(run(assign), /Profils actifs/);
  await run(
    `update profiles set active=false where id='${staff}'; set role authenticated`,
  );
  await assert.rejects(journal(), /refusé/);
  await assert.rejects(run(assign));
  const solo = 'insert into direction_pair(owner_id) values(auth.uid())';
  await run('reset role');
  await assert.rejects(run(solo), /Profils actifs/);
  await run(
    `update profiles set active=false where id='${ceo}'; ` +
      solo +
      '; set role authenticated',
  );
  assert.equal(await access(), 'Super Admin');
  assert.equal((await journal()).length, 4);
  await run('reset role');
  await assert.rejects(
    run(`update profiles set active=true where id='${staff}'`),
    /binôme/,
  );
  await assert.rejects(
    run("update profiles set role='manager' where id=auth.uid()"),
    /binôme/,
  );
  await run(
    `delete from direction_pair; update profiles set active=true where id='${ceo}';` +
      assign +
      '; set role authenticated',
  );
  assert.equal(await access(), 'Super Admin');
  assert.equal((await journal()).length, 4);
  await assert.rejects(
    run('select direction_receipts(current_date-93,current_date)'),
    /Période/,
  );
  await run('reset role');
  await assert.rejects(
    run('update profiles set active=false where id=auth.uid()'),
    /binôme/,
  );
  await assert.rejects(
    run(`update profiles set active=true where id='${staff}'`),
    /binôme/,
  );
  await run(`update profiles set active=false where id='${ceo}'; update profiles set active=true where id='${ceo}';
    create or replace function auth.uid() returns uuid language sql as $$select '${ceo}'::uuid$$; set role authenticated`);
  assert.equal(await access(), 'CEO');
  assert.equal((await journal()).length, 4);
  await run('reset role');
  await assert.rejects(
    run("update profiles set role='admin' where id=auth.uid()"),
    /Super Admin/,
  );
  await assert.rejects(
    run("update profiles set active=false where role='admin'"),
    /Super Admin/,
  );
  console.log('SQL OK');
} catch (e) {
  console.error(e.message, e.position);
  process.exitCode = 1;
} finally {
  await db.close();
}
