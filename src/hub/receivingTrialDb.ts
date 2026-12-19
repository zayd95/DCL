import { PGlite } from '@electric-sql/pglite';
import stub from '../../supabase/tests/00_supabase_stub.sql?raw';

const fixtures=import.meta.glob<string>('../../supabase/migrations/*.sql',{query:'?raw',import:'default',eager:true});
export type CountLine={product:string;lot:string;expected:number;received:number;expiry:string|null};
export type CountForm={container:string;bl:string;depot:string;lines:CountLine[]};
export type Result={container:string;bl:string;depot:string;received:number;expected:number;difference:number;duplicate:boolean;lines:Array<{product:string;lot:string;expected:number;received:number;difference:number}>};
export type DepotStock={depot_code:string;qty:number};
export const fixturesForForm:CountForm[]=[
  {container:'QAAB1234567',bl:'BL-DEMO-A',depot:'ALM2',lines:[{product:'POU',lot:'LOT-DEMO-A',expected:100,received:98,expiry:'2027-12-31'}]},
  {container:'QAAB1234568',bl:'BL-DEMO-B',depot:'FOIRE',lines:[{product:'BOE',lot:'LOT-DEMO-B',expected:50,received:50,expiry:'2027-12-31'}]},
];
export async function createReceivingTrial(){
  const db=new PGlite();
  try{
    await db.exec(stub);
    for(const key of Object.keys(fixtures).sort())await db.exec(fixtures[key].replace('create extension if not exists pgcrypto;', ''));
    const uid='00000000-0000-0000-0000-0000000000ee';
    await db.exec(`
      insert into auth.users(id,email) values ('${uid}','reception@example.invalid');
      insert into direction_pair(owner_id) values ('${uid}');
      insert into depots(code,name,type) values ('ALM2','Almadies 2','frozen'),('FOIRE','Foire','frozen');
      insert into products(sku,name,unit_type) values ('POU','Poulet témoin','carton'),('BOE','Bœuf témoin','carton');
      select set_config('request.jwt.claims','{"sub":"${uid}","role":"authenticated"}',false);
      set role authenticated;
    `);
    return {
      async confirm(input:CountForm){
        const result=await db.query<{data:Result}>('select confirm_container_receipt($1,$2,$3,$4::jsonb) as data',[input.container,input.bl,input.depot,JSON.stringify(input.lines)]);
        return result.rows[0].data;
      },
      async stock(){
        const s=await db.query<DepotStock>("select depot_code,sum(quantity)::int as qty from v_stock_lots where sku in ('POU','BOE') group by depot_code order by depot_code");
        return s.rows;
      },
      close:()=>db.close(),
    };
  }catch(e){await db.close();throw e;}
}
