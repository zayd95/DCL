import {OWNER} from './rest-core.mjs';
export const WH='00000000-0000-0000-0000-000000000002', FIN='00000000-0000-0000-0000-000000000003';
/** Almadies 2, neuf : 4 chambres, produits, clients. history=true : quelques semaines d'activité derrière. */
export async function seed(db){
  await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values('${OWNER}','patron@test','{"full_name":"Habib Diallo"}');
insert into direction_pair(owner_id) values('${OWNER}');
insert into auth.users(id,email,raw_user_meta_data) values('${WH}','magasin@test','{"full_name":"Ibou Magasin"}'),('${FIN}','finance@test','{"full_name":"Awa Finance"}');
insert into depots(code,name) values('ALM2','Almadies 2');
insert into storage_units(depot_id,code,name,kind,capacity_tonnes,categories) select id,v.c,v.n,'frozen',v.t,v.k from depots,(values('G1','Grande chambre 1',60,'{viande}'::text[]),('G2','Grande chambre 2',60,'{viande,volaille}'),('M1','Chambre moyenne',30,'{poisson,volaille}'),('P1','Petite chambre',15,'{abats,fromage}')) v(c,n,t,k);
insert into products(sku,name,category,unit_type,unit_weight_kg,default_price_xof,min_stock,lead_time_days) values
('BUF-20','Buffle désossé 20 kg','viande','carton',20,62000,100,45),('FOI-10','Foie de bœuf 10 kg','abats','carton',10,14500,50,45),('CUI-10','Cuisses de poulet 10 kg','volaille','carton',10,15000,150,30),('MOZ-10','Mozzarella 10 kg','fromage','carton',10,38000,20,30),('THI-20','Thiof 20 kg','poisson','carton',20,70000,20,20);
insert into clients(name,phone,type,credit_limit_xof,payment_terms_days) values('Moussa Traders','771234567','grossiste',10000000,7),('Restaurant Le Lagon','772345678','restaurant',3000000,15),('Mor Ndiaye','773456789','detaillant',2000000,0),('Supermarché Bayal','774567890','supermarche',15000000,30),('Fatou Sarr','775678901','grossiste',5000000,7);
insert into app_settings(key,value) values('company_name','OURY DIALLO SARL'),('company_address','Almadies 2, Dakar') on conflict(key) do update set value=excluded.value;`);
  return db;
}
export const as=async(db,uid,fn)=>db.transaction(async tx=>{await tx.query(`select set_config('request.jwt.claims',$1,true)`,[JSON.stringify({sub:uid,role:'authenticated'})]);await tx.exec('set local role authenticated');return fn(tx);});
