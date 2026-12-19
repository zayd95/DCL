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
      insert into direction_pair(owner_id) values ('${owner}');`);
    await login(worker);
    await assert.rejects(confirm('QAAB1234567','BL-A','FOIRE'),/Accès réception requis/);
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
  }finally{await db.close();}
});
