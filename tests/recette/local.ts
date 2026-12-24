/// <reference types="vite/client" />
import simulation from "./simulation.sql?raw";
import saleErrorPrivacy from '../../supabase/proposals/sale_error_privacy.sql?raw';
import documentReceipt from '../../supabase/proposals/document_receipt.sql?raw';
// Preview-only transport. No network, no persistent database, no new UI.
import { PGlite } from '@electric-sql/pglite';
import stub from '../../supabase/tests/00_supabase_stub.sql?raw';
const migrations = import.meta.glob('../../supabase/migrations/*.sql',{query:'?raw',import:'default',eager:true}) as Record<string,string>;
const owner='00000000-0000-0000-0000-000000000001';
const worker='00000000-0000-0000-0000-000000000002';
const queryParams=new URLSearchParams(location.search);
const depot=queryParams.has('depot');
const publicDemo=!depot && queryParams.has('demo-catalogue');
const id=depot?worker:owner;
// window.open may copy sessionStorage. Discard only the ephemeral test
// account's memory before the other test role can start the application.
try {
  if (sessionStorage.getItem('recette.owner') !== id) {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith('oury.') || key.startsWith('depotek.assistant.history.'))
        sessionStorage.removeItem(key);
    }
    sessionStorage.setItem('recette.owner',id);
  }
} catch { /* memory-only mode */ }
const session={user:{id},access_token:depot?'disabled':'fixture-isolated-direction'};
const ready=(async()=>{
  const db=new PGlite();
  const logo=document.createElement('canvas');
  logo.width=logo.height=96;
  const ctx=logo.getContext('2d')!;
  ctx.fillStyle='#153157';ctx.fillRect(0,0,96,96);
  ctx.fillStyle='white';ctx.font='bold 27px sans-serif';ctx.fillText('TEST',10,57);
  await db.exec(stub);
  for(const path of Object.keys(migrations).sort())
    await db.exec(migrations[path].replace('create extension if not exists pgcrypto;',''));
  await db.exec(documentReceipt);
  await db.exec(saleErrorPrivacy);
  await db.exec(`
    create function public.seed_demo_identity() returns trigger language plpgsql security definer as $$
    begin
      insert into public.invoice_print_identity values(new.id,'Société Test fictive',(select name from clients where id=new.client_id),'${logo.toDataURL()}');
      return new;
    end $$;
    create trigger seed_demo after insert on invoices for each row execute function public.seed_demo_identity();
    insert into auth.users(id,email) values ('${owner}','qa@example.invalid'),('${worker}','stock@example.invalid');
    insert into depots(code,name,type) values ('ALM2','Almadies 2','frozen'),('FOIRE','Foire','frozen');
    insert into products(name,sku,unit_type) values ('Thon','TH','carton'),('Sole','SO','carton'),('Poulet témoin','POU','carton');
    update profiles set role='magasinier',active=${depot},depot_id=(select id from depots where code='ALM2') where id='${worker}';
    ${depot?'':"insert into direction_pair(owner_id) values ('"+owner+"');"}
    select set_config('request.jwt.claims','{"sub":"${owner}","role":"authenticated"}',false);
    set role authenticated;
    select receive_lot(p_product=>'TH',p_qty=>63,p_lot_number=>'A1',p_depot=>'ALM2',p_expiry_date=>'2099-12-31');
    select receive_lot(p_product=>'SO',p_qty=>41,p_lot_number=>'F1',p_depot=>'FOIRE',p_expiry_date=>'2099-12-31');
    select review_lot(lot_id,0,case when sku='TH' then 'ODS' else 'BOXUS' end,'BOXUS',quantity,0,'Test fictif') from v_stock_lots;
    select rep_post('{"kind":"create","name":"Malick Test"}');
    select rep_post(jsonb_build_object('kind','deposit','account',rep_snapshot()->'accounts'->0->>'id','ref','D1','qty',40,'price',20000,'lot',lot_id,'depot',depot_id,'due','2099-01-01')) from v_stock_lots where sku='TH';
    select rep_post(jsonb_build_object('kind','sold','account',rep_snapshot()->'accounts'->0->>'id','ref','R1','qty',10,'parent',rep_snapshot()->'events'->0->>'id','due','2099-01-01'));
    select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',false);
  `);
  // Reuse the original public demo seed only in this disposable database.
  // The old 3-product fixtures remain intact for existing regression scenarios.
  if(publicDemo) await db.exec('select public.demo_seed();');
  if (!depot && queryParams.has('simulation')) await db.exec(simulation);
  return db;
})();
const allowed=new Set('confirm_document_receipt confirm_operation_once direction_mode rep_snapshot pilot_snapshot operations_day confirm_container_receipt create_client sale_quote create_sale transfer_stock record_client_payment record_payment rep_post direction_receipts demo_status'.split(' '));
const blocked=()=>{throw Error('Indisponible en recette isolée.')};
const name=(s:string)=>/^[a-z_]+$/.test(s)?s:blocked();
function from(table:string){
  const base=name(table);
  const conditions:string[]=[], params:unknown[]=[], orders:string[]=[];
  let single=false, size:number|undefined, signal:AbortSignal|undefined;
  let invoices=false, clients=false, products=false, lots=false;
  const column=(key:string)=>{
    if(key==='invoices.client_id' && invoices)return 'i.client_id';
    if(key==='invoices.status' && invoices)return 'i.status';
    if(key==='invoices.clients.demo' && invoices && clients)return 'c.demo';
    return 'b.'+name(key);
  };
  const compare=(key:string,operator:string,value:unknown)=>{
    conditions.push(column(key)+operator+'$'+params.push(value));
    return query;
  };
  const query={
    select:(fields='*')=>{
      invoices=base==='payments'&&fields.includes('invoices!inner(');
      clients=(base==='invoices'&&fields.includes('clients('))||(invoices&&fields.includes('clients!inner('));
      products=base==='invoice_lines'&&fields.includes('products(');
      lots=base==='invoice_lines'&&fields.includes('lots(');
      return query;
    },
    order:(key:string, options?:{ascending?:boolean})=>{
      orders.push(column(key)+(options?.ascending===false?' desc':' asc'));return query;
    },
    limit:(n:number)=>{if(Number.isSafeInteger(n)&&n>=0)size=n;return query;},
    abortSignal:(value:AbortSignal)=>{signal=value;return query;},
    in:(k:string,values:string[])=>{conditions.push(values.length?column(k)+' in ('+values.map(v=>'$'+params.push(v)).join(',')+')':'false');return query},
    eq:(k:string,v:unknown)=>compare(k,'=',v),
    neq:(k:string,v:unknown)=>compare(k,'<>',v),
    gt:(k:string,v:unknown)=>compare(k,'>',v),
    gte:(k:string,v:unknown)=>compare(k,'>=',v),
    lt:(k:string,v:unknown)=>compare(k,'<',v),
    like:(k:string,v:string)=>compare(k,' like ',v),
    is:(k:string)=>{conditions.push(column(k)+' is null');return query},
    not:(k:string)=>{conditions.push(column(k)+' is not null');return query},
    single:()=>{single=true;return query},maybeSingle:()=>{single=true;return query},
    async then(resolve:(x:unknown)=>void){
      try {
        signal?.throwIfAborted();
        const join=(invoices
          ? ' join invoices i on i.id=b.invoice_id'+(clients?' join clients c on c.id=i.client_id':'')
          : clients?' left join clients c on c.id=b.client_id':'')+
          (products?' left join products p on p.id=b.product_id':'')+
          (lots?' left join lots l on l.id=b.lot_id':'');
        const extra=(invoices
          ? ",jsonb_build_object('number',i.number,'status',i.status,'client_id',i.client_id"+(clients?",'clients',jsonb_build_object('name',c.name,'demo',c.demo)":"")+") as invoices"
          : clients?",jsonb_build_object('name',c.name,'phone',c.phone) as clients":"")+
          (products?",jsonb_build_object('name',p.name,'unit_type',p.unit_type) as products":"")+
          (lots?",jsonb_build_object('lot_number',l.lot_number) as lots":"");
        const sql='select b.*'+extra+' from '+base+' b'+join+
          (conditions.length?' where '+conditions.join(' and '):'')+
          (orders.length?' order by '+orders.join(', '):'')+
          (size===undefined?'':' limit '+size);
        const rows=(await (await ready).query(sql,params)).rows;
        signal?.throwIfAborted();
        resolve({data:single?rows[0]:rows,count:rows.length,error:null});
      } catch(error){resolve({error,data:null})}
    }
  };
  return query;
}
const channel={on:()=>channel,subscribe:()=>channel};
export const supabase={
  auth:{getSession:async()=>{await ready;return {data:{session}}},onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signOut:blocked},
  from,channel:()=>channel,removeChannel(){},functions:{invoke:blocked},storage:{from:blocked},
  async rpc(fn:string,args:Record<string,unknown>){
    if(!allowed.has(fn))return blocked();
    const keys=Object.keys(args);
    const sql='select '+name(fn)+'('+keys.map((k,i)=>name(k)+'=> $'+(i+1)).join(',')+') as result';
    const values=Object.values(args).map(x=>typeof x==='object'?JSON.stringify(x):x);
    const data=(await (await ready).query<{result:unknown}>(sql,values)).rows[0].result;
    return {data,error:null};
  }
};
if(import.meta.env.MODE==='recette') Object.assign(window,{testLedger:ready});
