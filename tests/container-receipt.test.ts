import { PGlite } from '@electric-sql/pglite';
import { readFileSync,readdirSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

test('container receipt writes the actual count once and separates both bills and depots',{timeout:60000},async()=>{
  const db=new PGlite();
  const sql=(x:string)=>readFileSync(new URL('../supabase/'+x,import.meta.url),'utf8');
  const owner='00000000-0000-0000-0000-0000000000ce',worker='00000000-0000-0000-0000-0000000000cd';
  const login=(id:string)=>db.exec(`reset role; select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',false); set role authenticated;`);
  const line={product:'POU',lot:'LOT-A',expected:100,received:98,expiry:'2099-12-31'};
  type Out={duplicate:boolean;received:number;difference:number;bl:string;lines:Array<{lot_id:string|null}>};
  const confirm=async(c:string,bl:string,depot:string,lines=[line])=>(await db.query<{d:Out}>(
    'select confirm_container_receipt($1,$2,$3,$4::jsonb) as d',[c,bl,depot,JSON.stringify(lines)]
  )).rows[0].d;
  const sum=async()=> (await db.query<{n:number}>("select coalesce(sum(quantity),0)::int as n from v_stock_lots where sku in ('POU','BOE')")).rows[0].n;
  try{
    await db.exec(sql('tests/00_supabase_stub.sql'));
    for(const p of readdirSync(new URL('../supabase/migrations/',import.meta.url)).sort())await db.exec(sql('migrations/'+p).replace('create extension if not exists pgcrypto;',''));
    await db.exec(`insert into auth.users(id,email) values ('${owner}','qa@example.invalid'),('${worker}','worker@example.invalid');
      insert into products(sku,name,unit_type) values('POU','Poulet témoin','carton'),('BOE','Bœuf témoin','carton');
      insert into depots(code,name,type) values('ALM2','Almadies 2','frozen'),('FOIRE','Foire','frozen');
      update profiles set role='magasinier',depot_id=(select id from depots where code='ALM2') where id='${worker}';
      update profiles set active=true where id='${worker}';`);
    await login(worker);
    await assert.rejects(confirm('QAAB1234567','BL-A','FOIRE'),/Dépôt non attribué/);
    await assert.rejects(db.query('select * from container_receipts'),/permission denied/i);
    await login(owner);
    const a=await confirm('qaab 1234567','bl-a','ALM2');
    assert.equal(a.received,98);assert.equal(a.difference,-2);assert.equal(a.duplicate,false);
    const dup=await confirm('QAAB1234567','BL-A','ALM2');
    assert.equal(dup.duplicate,true);assert.equal(dup.lines[0].lot_id,a.lines[0].lot_id);
    await assert.rejects(confirm('QAAB1234567','BL-DIFF','ALM2'),/déjà réceptionné/);
    assert.equal(await sum(),98);
    await assert.rejects(confirm('QAAB1234568','BL-B','FOIRE',[
      {...line,lot:'LOT-B',expected:50,received:50},{...line,product:'ZZZ',lot:'BAD'}
    ]),/SKU carton introuvable/);
    assert.equal(await sum(),98,'invalid second line rolls back all changes');
    const b=await confirm('QAAB1234568','BL-B','FOIRE',[{...line,product:'BOE',lot:'LOT-B',expected:50,received:50},{...line,lot:'LOT-ABSENT',expected:2,received:0}]);
    assert.equal(b.bl,'BL-B');assert.equal(b.received,50);assert.equal(b.difference,-2);
    assert.equal(b.lines.find(x=>x.lot_id===null)?.lot_id,null);
    assert.equal(await sum(),148);
    const byDepot=await db.query("select depot_code,quantity::int as qty from v_stock_lots where sku in ('POU','BOE') order by depot_code");
    assert.deepEqual(byDepot.rows,[{depot_code:'ALM2',qty:98},{depot_code:'FOIRE',qty:50}]);
    await assert.rejects(confirm('QAAB1234569','BL-C','ALM2',[{...line,expected:0,received:2}]),/code lot existe/);
    await db.query("select transfer_stock('POU',25,'ALM2','FOIRE')");
    await db.query("select create_client('Client QA')");
    const basket=JSON.stringify([{product:'POU',qty:10,price:12000}]);
    const sale=(await db.query<{sale:{invoice_number:string,total_xof:number}}>("select create_sale('Client QA',$1::jsonb,'FOIRE') sale",[basket])).rows[0].sale;
    assert.equal(sale.total_xof,120000);
    await db.query("select record_payment($1,50000,'especes','QA')",[sale.invoice_number]);
    const state=async()=> (await db.query(`select depot_code,quantity::int as qty,lot_number from v_stock_lots where sku='POU' order by depot_code`)).rows;
    assert.deepEqual(await state(),[{depot_code:'ALM2',qty:73,lot_number:'LOT-A'},{depot_code:'FOIRE',qty:15,lot_number:'LOT-A'}]);
    const metrics=(await db.query<{sale:number,paid:number,balance:number,rows:number}>(`select (operations_day()->>'sales_xof')::int sale,(operations_day()->>'payments_xof')::int paid,
      (select balance_xof::int from v_receivables where client_name='Client QA') balance,
      (select count(*)::int from stock_movements where lot_id=$1) as rows`,[a.lines[0].lot_id])).rows[0];
    console.log('Registres',metrics);
    assert.deepEqual(metrics,{sale:120000,paid:50000,balance:70000,rows:4});
    await login(worker);
    await assert.rejects(db.query('select rep_snapshot()'),/Accès refusé/);
    assert.equal((await db.query('select * from oury_memory')).rows.length,0);
    const quote=(await db.query<{balance:string}>("select sale_quote('Client QA',$1::jsonb,'FOIRE')->>'balance' balance",[basket])).rows[0];
    assert.equal(quote.balance,null,'Un magasinier ne doit pas recevoir le solde client');
    await assert.rejects(db.query("select sale_quote_internal('Client QA',$1::jsonb,'FOIRE')",[basket]),/permission denied/);
  }finally{await db.close();}
});
