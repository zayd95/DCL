import assert from 'node:assert/strict';
// Une vraie première journée, avec les droits de chacun : node tests/first-day-db.mjs
import {make} from './lab/db.mjs'; import {seed,as,WH,FIN} from './lab/seed.mjs'; import {OWNER} from './lab/rest-core.mjs';
const log=(...a)=>process.env.DEBUG&&console.log(...a);
const db=await seed(await make()); const q=async(t,s,p)=>(await t.query(s,p)).rows; const one=async(t,s,p)=>Object.values((await q(t,s,p))[0])[0];
const O=(f)=>as(db,OWNER,f),W=(f)=>as(db,WH,f),F=(f)=>as(db,FIN,f);
const fails=async(p,re)=>{try{await p}catch(e){if(!re.test(e.message))throw new Error('autre erreur: '+e.message);return}throw new Error('aurait dû échouer '+re)};
// équipe
await fails(W(t=>q(t,'select * from v_stock_products').then(r=>{assert.equal(r.length,0);throw Error('vide')})),/vide/);
await fails(O(t=>q(t,`select admin_set_user('${WH}','manager',true)`)),/Magasinier ou Finance/);
await O(t=>q(t,`select admin_set_user('${WH}','magasinier',true)`)); await O(t=>q(t,`select admin_set_user('${FIN}','cfo',true)`));
log('taches equipe',await q(db,`select title,status from tasks`));
await fails(W(t=>q(t,`update profiles set role='admin' where id='${WH}'`)),/permission denied/);
await fails(F(t=>q(t,`select admin_set_user('${WH}','cfo',true)`)),/./);
// conteneur
const soon=(await one(db,'select (current_date+1)::text'));
const id=await O(t=>one(t,`select save_container($1::jsonb)`,[JSON.stringify({number:'MSCU1234567',supplier:'Allana',currency:'USD',fx:'600',eta:soon,lines:[{sku:'BUF-20',expected:1300,cost_unit:68},{sku:'FOI-10',expected:400,cost_unit:14}]})]));
log('scan',await one(db,'select engine_scan()')); log(await q(db,`select kind,severity,title,body,dedupe_key from tasks where status='ouverte'`));
let vc=(await W(t=>q(t,'select * from v_containers')))[0]; assert.equal(JSON.stringify(vc).includes('cost_unit'),false); assert.equal(vc.fx_rate_to_xof,null); log(vc.lines);
await W(t=>q(t,'select * from containers').then(r=>assert.equal(r.length,0)));
await W(t=>q(t,`select receive_container($1,'ALM2',$2::jsonb)`,[id,JSON.stringify([{sku:'BUF-20',received:1290,damaged:5,lot:'B1',expiry:'2027-10-01',rooms:[{room:'G1',qty:900},{room:'G2',qty:385}]},{sku:'FOI-10',received:400,damaged:0,lot:'F1',expiry:'2027-01-05',rooms:[{room:'P1',qty:400}]}])]));
await F(t=>q(t,`select set_container_fees($1,'{"fret":"3000000","douane":"6000000"}')`,[id]));
const wl=await W(t=>q(t,'select lot_number,quantity,value_xof,cost_unit_xof from v_stock_lots order by 1')); log('magasinier',wl); assert(wl.every(r=>r.value_xof===null&&r.cost_unit_xof===null));
log('patron',await O(t=>q(t,'select lot_number,quantity,value_xof,cost_unit_xof from v_stock_lots order by 1')));
await fails(W(t=>q(t,'select cost_unit from lots')),/permission/); await fails(W(t=>q(t,'select credit_limit_xof from clients')),/permission/);
assert.equal((await W(t=>q(t,'select credit_limit_xof from v_clients')))[0].credit_limit_xof,null); assert.equal((await W(t=>q(t,'select * from v_client_balances'))).length,0);
await fails(W(t=>q(t,'select * from sale_quote_internal(null,null)')),/permission|function/);
// ventes
const sale=(c,l,f=false)=>[`select create_sale($1,$2::jsonb,null,null,$3)`,[c,JSON.stringify(l),f]];
for(const as of [O,W]){const z=await as(t=>one(t,`select sale_quote(null,'[{"product":"BUF-20","qty":0}]')`));if(z.ok||!z.lines[0].warnings.includes('Quantité à saisir'))throw new Error(JSON.stringify(z));}
log('devis magasinier',await W(t=>one(t,`select sale_quote('Moussa Traders','[{"product":"BUF-20","qty":10,"price":20000}]')`)));
await fails(W(t=>q(t,...sale('Moussa Traders',[{product:'BUF-20',qty:10,price:20000}]))),/validé par la direction$/);
await fails(W(t=>q(t,...sale('Mor Ndiaye',[{product:'BUF-20',qty:100}]))),/crédit de ce client/);
await fails(O(t=>q(t,...sale('Mor Ndiaye',[{product:'BUF-20',qty:100}]))),/encours 0 \+ cette facture 6 200 000 > limite 2 000 000/);
await fails(W(t=>q(t,...sale('Mor Ndiaye',[{product:'BUF-20',qty:9000}]))),/demandé 9 000, disponible 1 285/);
await fails(W(t=>q(t,`select dispatch_fefo('BUF-20',10,'Moussa Traders',null,20000)`)),/validé par la direction$/);
log(await W(t=>one(t,...sale('Moussa Traders',[{product:'BUF-20',qty:20},{product:'FOI-10',qty:30}]))));
// caisse
await F(t=>q(t,`select record_client_payment('Moussa Traders',500000,'especes')`)); await F(t=>q(t,`select record_client_payment('Moussa Traders',200000,'wave')`));
await fails(W(t=>q(t,'select cash_day()')),/./); log('caisse',await F(t=>one(t,'select cash_day()')));
await fails(F(t=>q(t,'select close_cash(current_date,450000,100000,50000)')),/Précisez/);
log(await F(t=>one(t,`select close_cash(current_date,545000,100000,50000,'Carburant')`)));
log(await q(db,`select title,body from tasks where kind='caisse'`));
log(await F(t=>one(t,`select close_cash(current_date,550000,100000,50000,'Carburant')`))); log(await q(db,`select status from tasks where kind='caisse'`), await one(db,'select history from cash_closings'));
// corriger une erreur
const before=async()=>[Number(await one(db,'select sum(quantity) from stock_balances')),Number(await one(db,`select coalesce(sum(balance_xof),0) from v_receivables`))]; const b0=await before();
const bad=await W(t=>one(t,...sale('Moussa Traders',[{product:'BUF-20',qty:7}]))); const badId=await one(db,'select id from invoices where number=$1',[bad.invoice_number]);
await fails(W(t=>q(t,`select cancel_sale($1,'erreur')`,[badId])),/./); await fails(O(t=>q(t,`select cancel_sale($1,' ')`,[badId])),/pourquoi/);
await F(t=>q(t,`select record_payment($1,10000,'wave')`,[bad.invoice_number])); await fails(O(t=>q(t,`select cancel_sale($1,'erreur')`,[badId])),/encaissements/);
const pay=await one(db,'select id from payments where invoice_id=$1',[badId]); await F(t=>q(t,`select cancel_payment($1,'mauvais client')`,[pay]));
await O(t=>q(t,`select cancel_sale($1,'erreur de quantité')`,[badId])); assert.deepEqual(await before(),b0); await fails(O(t=>q(t,`select cancel_sale($1,'x')`,[badId])),/déjà annulée/);
await fails(F(t=>q(t,`select cancel_payment(id,'x') from payments where method='especes' limit 1`)),/clôturée/);
assert.equal(Number(await one(db,'select count(*) from cancellations')),2); log((await O(t=>one(t,'select operations_day()'))).journal.slice(0,5));
await fails(W(t=>q(t,'select refresh_alerts()').then(()=>{throw new Error('ok')})),/^ok$/);
// moteur : doublons, mise à jour, fermeture
await db.exec(`insert into tasks(kind,title,body,dedupe_key) select 'reappro','x','y','reappro:'||id||':2026-01' from products where sku='CUI-10'`);
await one(db,'select engine_scan()'); await one(db,'select engine_scan()');
log(await q(db,`select kind,severity,title,body,dedupe_key,status from tasks order by status,kind`));
log('point',await one(db,'select morning_point()'),await one(db,'select morning_point()'));
await W(t=>q(t,`select log_error('Stock','boom')`)); await W(t=>q(t,'select * from app_errors').then(r=>assert.equal(r.length,0))); assert.equal((await O(t=>q(t,'select * from app_errors'))).length,1);
// sauvegarde -> base neuve
await fails(F(t=>q(t,'select backup_snapshot()')),/./); const snap=await O(t=>one(t,'select backup_snapshot()'));
log('sauvegarde',JSON.stringify(snap).length,Object.keys(snap.tables).length);
const d2=await make();
await fails(d2.query('select restore_snapshot($1)',[JSON.stringify(snap)]),/Recréez/);
await d2.query(`insert into auth.users(id,email) select id,email from jsonb_to_recordset($1::jsonb) u(id uuid,email text)`,[JSON.stringify(snap.users)]);
await fails(db.query('select restore_snapshot($1)',[JSON.stringify(snap)]),/déjà/);
await d2.query('select restore_snapshot($1)',[JSON.stringify(snap)]);
const snap2=await as(d2,OWNER,t=>one(t,'select backup_snapshot()'));
const norm=s=>JSON.stringify(Object.fromEntries(Object.entries(s.tables).map(([k,v])=>[k,v.map(x=>JSON.stringify(x)).sort()]))); assert.equal(norm(snap),norm(snap2)); 
await as(d2,WH,t=>q(t,...sale('Moussa Traders',[{product:'BUF-20',qty:5}]))); assert.equal(Number(await one(d2,'select sum(quantity) from stock_balances')),Number(await one(db,'select sum(quantity) from stock_balances'))-5);
// démo avec conteneur
await O(t=>q(t,'select demo_seed()')); const dep=await one(db,'select code from depots where demo limit 1');
const id2=await O(async t=>one(t,`select save_container($1::jsonb)`,[JSON.stringify({number:'TEST0000001',currency:'XOF',lines:[{sku:(await q(t,'select sku from products where demo limit 1'))[0].sku,expected:5,cost_unit:10000}]})]));
const room=await q(db,`select u.code,u.categories,p.category from storage_units u join depots d on d.id=u.depot_id,containers c join products p on p.sku=c.lines->0->>'sku' where d.code=$1 and c.id=$2 and p.category=any(u.categories)`,[dep,id2]);
const rn=room[0]?.code; const sku=await one(db,`select lines->0->>'sku' from containers where id=$1`,[id2]);
if(rn) await O(t=>q(t,`select receive_container($1,$2,$3::jsonb)`,[id2,dep,JSON.stringify([{sku,received:5,rooms:[{room:rn,qty:5}]}])]));
await O(t=>q(t,'select demo_purge()')); log('purge ok', await q(db,'select number,status from containers'));
console.log('first-day-db : OK');
