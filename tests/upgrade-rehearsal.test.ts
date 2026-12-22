import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';

const base = new URL('../supabase/', import.meta.url);
const sql = (path: string) => readFileSync(new URL(path, base), 'utf8');
const migrations = readdirSync(new URL('migrations/', base)).filter(f=>f.endsWith('.sql')).sort();
const owner = '00000000-0000-0000-0000-000000000001';
const worker = '00000000-0000-0000-0000-000000000002';
const ceo = '00000000-0000-0000-0000-000000000003';
const login = (id: string) => `reset role; select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',false); set role authenticated;`;
const basket = (price: number) => JSON.stringify([{product:'QA',qty:1,price}]);
const upgrade = migrations.filter(f=>/^2026121900002[456]_/.test(f)).map(f=>sql('migrations/'+f)).join('\n')
  + '\n' + sql('proposals/document_receipt.sql');

test('Rehearse an upgrade over existing memory and restore a populated sandbox', {timeout:90000}, async () => {
  let db = new PGlite();
  const one = async (q: string) => (await db.query(q)).rows[0];
  const quote = () => one(`select sale_quote('Test Direct','${basket(11000)}','FOIRE') as q`);
  const state = () => one(`select
    (select count(*)::int from invoices) invoices,
    (select sum(amount_xof)::int from payments) paid,
    (select sum(balance_xof)::int from v_receivables) due,
    (select sum(quantity)::int from v_stock_lots where sku='QA') stock,
    (select payload->>'data' from oury_memory where slot='work') draft`);
  try {
    await db.exec(sql('tests/00_supabase_stub.sql'));
    // Reproduce the observed schema through 022 plus the existing 023 table.
    for (const f of migrations.filter(f=>f.startsWith('202611') || f.startsWith('20261212') || f.startsWith('20261219000023_')))
      await db.exec(sql('migrations/'+f).replace('create extension if not exists pgcrypto;',''));
    await db.exec(`
      insert into auth.users(id,email) values ('${owner}','owner@example.invalid'),('${worker}','warehouse@example.invalid'),('${ceo}','ceo@example.invalid');
      insert into products(sku,name,unit_type) values ('QA','Produit fictif','carton');
      insert into depots(code,name,type) values ('FOIRE','Foire','frozen');
      update profiles set role='manager',active=true where id='${ceo}';
      update profiles set role='magasinier',depot_id=(select id from depots where code='FOIRE') where id='${worker}';
      insert into direction_pair(owner_id,ceo_id) values ('${owner}','${ceo}');
      ${login(owner)}
      insert into oury_memory(slot,revision,payload) values ('work',gen_random_uuid(),'{"data":"test-only"}');
      select receive_lot('QA',20,'PRE','FOIRE','2099-10-01',p_cost_unit=>9000);
      select create_client('Test Direct',null,'grossiste',80000,15);
      select create_sale('Test Direct','[{"product":"QA","qty":5,"price":15000}]','FOIRE');
      select record_client_payment('Test Direct',5000,'especes','PAY-QA');
    `);
    const before = {invoices:1,paid:5000,due:70000,stock:15,draft:'test-only'};
    assert.deepEqual(await state(),before);
    await db.exec(login(ceo));
    assert.deepEqual((await db.query('select * from oury_memory')).rows,[]);
    await db.exec('reset role');
    await assert.rejects(db.exec(`update profiles set active=true where id='${worker}'`),/binôme|Super Admin/);
    await db.exec('reset role; checkpoint;');
    const snapshot = await db.dumpDataDir();
    await db.exec('begin;'+upgrade+'\nrollback;');
    assert.deepEqual(await one("select to_regclass('public.confirmed_operations') as ops"),{ops:null});
    await db.exec(login(owner));
    assert.deepEqual(await state(),before);
    await db.exec('reset role; begin;'+upgrade+'\ncommit;');
    await db.exec(login(owner));
    assert.deepEqual(await state(),before);
    const doc = `select confirm_document_receipt('TEST-DOC','FOIRE','[{"product":"QA","lot":"NEXT","expected":100,"received":98,"expiry":"2099-10-01"}]')->>'duplicate' as duplicate`;
    assert.deepEqual(await one(doc),{duplicate:'false'});
    assert.deepEqual(await one(doc),{duplicate:'true'});
    assert.deepEqual(await state(),{...before,stock:113});
    // Exercise the previous read API after upgrade, without reversing new data.
    assert.equal((await quote() as {q:{balance:number}}).q.balance,70000);
    await db.exec('reset role');
    const upgraded = await db.dumpDataDir();
    for(const [image,expected] of [[snapshot,before],[upgraded,{...before,stock:113}]] as const){
      await db.close();
      db=new PGlite({loadDataDir:image});
      await db.exec(login(owner));
      assert.deepEqual(await state(),expected);
    }
    assert.deepEqual(await one(doc),{duplicate:'true'});
    // Different, hypothetical access configuration in the disposable copy only.
    await db.exec(`reset role; begin; delete from direction_pair; update profiles set active=true where id='${worker}'; ${login(worker)}`);
    const {q}=await quote() as {q:Record<string,unknown>};
    assert.equal(q.balance,undefined);
    assert.doesNotMatch(JSON.stringify(q),/70000|80000|9000|margin|overdue|unit_cost/);
    const sale = (price:number) => db.query("select create_sale('Test Direct',$1::jsonb,'FOIRE')",[basket(price)]);
    await db.exec('savepoint rejected_sale');
    await assert.rejects(sale(11000),/encours 70000/);
    await db.exec('rollback to rejected_sale');
    await assert.rejects(sale(5000),/prix de revient 9000/);
    console.log('Reproduced balance and unit-cost disclosures on rejected synthetic sales.');
    await db.exec('rollback; reset role; begin;'+sql('proposals/sale_error_privacy.sql')+'\ncommit;');
    await db.exec(login(owner));
    await assert.rejects(sale(11000),/encours 70000/);
    await assert.rejects(sale(5000),/prix de revient 9000/);
    assert.deepEqual(await state(),{...before,stock:113});
    await db.exec(`reset role; begin; delete from direction_pair; update profiles set active=true where id='${worker}'; ${login(worker)}`);
    const blocked = async (op:()=>Promise<unknown>, expected:RegExp) => {
      await db.exec('savepoint rejection');
      await assert.rejects(op(),err=>{
        assert.match(String(err),expected);
        assert.doesNotMatch(String(err),/70000|80000|9000|encours|revient/);
        return true;
      });
      await db.exec('rollback to rejection; release savepoint rejection');
    };
    const once=(price:number)=>db.query("select confirm_operation_once($1,'sale',$2::jsonb)",[
      crypto.randomUUID(),JSON.stringify({client:'Test Direct',depot:'FOIRE',lines:JSON.parse(basket(price))})]);
    for(const price of [11000,5000]){
      await blocked(()=>sale(price),/Vente refusée/);
      await blocked(()=>once(price),/Vente refusée/);
    }
    await blocked(()=>db.query("select create_sale_internal('Test Direct',$1::jsonb,'FOIRE')",[basket(11000)]),/permission denied/i);
    await blocked(()=>db.query("select create_sale('Test Direct',$1::jsonb,'FOIRE',null,true)",[basket(11000)]),/réservée|refusée/);
    await db.exec('reset role');
    assert.deepEqual(await one('select count(*)::int n from confirmed_operations'),{n:0});
    await db.exec(login(owner));
    assert.deepEqual(await state(),{...before,stock:113,draft:null});
    await db.exec(login(worker));
    const success=await once(9500);
    assert.doesNotMatch(JSON.stringify(success.rows),/balance|margin|cost|credit_limit|overdue/);
    assert.equal((success.rows[0] as {confirm_operation_once:{total_xof:number}}).confirm_operation_once.total_xof,9500);
    await db.exec('rollback;'+login(owner));
    assert.deepEqual(await state(),{...before,stock:113});

  } finally { await db.close(); }
});
