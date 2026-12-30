// Trois sociétés, une application : ODS (viande), BOXUS (foie, fromage), NEXTRADE (contreplaqué). La marchandise désigne la société,
// la facture, la dette, le paiement et la caisse suivent. Sociétés, clients et montants inventés. npx tsx tests/societes-db.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs'; import { randomUUID } from 'node:crypto'; import { PGlite } from '@electric-sql/pglite';
import { prepare } from './lab/prepare.mjs'; import { as } from './lab/seed.mjs'; import { OWNER } from './lab/rest-core.mjs'; import { clientFor, serveAssistant } from './lab/assistant.mjs'; import { demanderSociete, readTools, runReadTool } from '../backend/tools.ts'; import { fixerSocietes } from '../backend/vente.ts';
const D = new URL('../supabase/migrations/', import.meta.url), all = fs.readdirSync(D).filter((f) => f.endsWith('.sql')).sort().map((f) => [f, fs.readFileSync(new URL(f, D), 'utf8')]);
const last = all.findIndex(([f]) => f.includes('_societes')); const db = await prepare(new PGlite(), all.slice(0, last));
const one = async (t, s, p) => Object.values((await t.query(s, p)).rows[0] ?? {})[0]; const U = (u) => (s, p) => as(db, u, (t) => one(t, s, p)); const O = U(OWNER); const V = (s, p) => one(db, s, p);
const J = JSON.stringify, LOGO = (x) => `312|350|data:image/jpeg;base64,${x}`; const an = new Date().getFullYear();
await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values('${OWNER}','patron@test','{"full_name":"Habib"}'); insert into direction_pair(owner_id) values('${OWNER}');`);

// ─── Mise à jour d'une base déjà en service : rien ne bouge ───
await O('select demo_seed()'); await O(`select create_client('Vrai Client','770001122','grossiste',500000000,30)`);
for (const [k, v] of Object.entries({ company_address: '1 rue des Essais', company_phone: '33 000 00 01', company_ninea: '000 0001', company_rccm: 'SN TEST 1', company_logo: LOGO('AAAA') })) await O('select set_setting($1,$2)', [k, v]);
const demoSku = await V(`select sku from v_stock_products where quantity>200 order by quantity desc limit 1`);
const f1 = await O('select create_sale($1,$2)', ['Vrai Client', J([{ product: demoSku, qty: 2 }])]); await O('select close_cash(current_date-1,5000,0,0)');
const SOMMES = [`select md5(string_agg(row(id,number,client_id,issue_date,due_date,status,total_xof,paid_xof,notes,created_at)::text,'|' order by number)) from invoices`, `select md5(string_agg(row(lot_id,depot_id,quantity)::text,'|' order by lot_id,depot_id)) from stock_balances`,
  `select md5(string_agg(row(id,amount_xof,method,paid_at)::text,'|' order by id)) from payments`, `select md5(string_agg(key||value,'|' order by key)) from app_settings`, `select count(*)::text from tasks`];
const photo = () => Promise.all(SOMMES.map((s) => V(s))), avant = await photo(), vues = async () => J([await O(`select jsonb_agg(to_jsonb(x) order by sku) from (select sku,quantity,value_xof,avg_daily_out,needs_reorder from v_stock_products) x`), await O(`select jsonb_agg(to_jsonb(x) order by client_name) from (select client_name,balance_xof,overdue_xof,over_limit from v_client_balances) x`), await O(`select jsonb_agg(to_jsonb(x) order by room_id) from (select room_id,used_tonnes,lots,status,tenant,value_xof from v_storage_rooms) x`), await O('select operations_day()'), await O('select sales_summary(current_date-30,current_date)'), await O('select cash_day()')]);
const vu = await vues(); for (const [f, sql] of all.slice(last)) { try { await db.exec(sql); } catch (e) { throw new Error(f + ' ' + e.message); } }
assert.deepEqual(await photo(), avant, 'numéros, montants, stock et paiements identiques');
const vu2 = JSON.parse(await vues()); delete vu2[5].company; assert.deepEqual(vu2, JSON.parse(vu), 'les écrans montrent la même chose qu’avant');
for (const t of ['invoices', 'lots', 'storage_contracts', 'cash_closings']) assert.equal(await V(`select count(*)::int from ${t} x join companies c on c.id=x.company_id where not c.is_default`), 0); assert.equal(await V(`select count(*)::int from invoices where company<>'ODS' or company_version_id is null`), 0);
const f2 = await O('select create_sale($1,$2)', ['Vrai Client', J([{ product: demoSku, qty: 1 }])]); assert.equal(f2.invoice_number, f1.invoice_number.replace(/\d+$/, (x) => String(Number(x) + 1).padStart(5, '0')), 'une seule société : rien à choisir, la série continue');

// ─── Trois sociétés, un même entrepôt ───
const profil = (nom, n) => ({ company_name: nom, company_address: `${n} rue des Essais`, company_ninea: `000 000${n}`, company_rccm: `SN TEST ${n}`, company_logo: LOGO('B'.repeat(4 * n)) });
await O('select save_company(null,$1,$2)', ['BOXUS', profil('Essai Boxus SARL', 2)]); await O('select save_company(null,$1,$2)', ['NEXTRADE', { company_name: 'Essai Nextrade SUARL' }]);
await O('select demo_purge()');
await db.exec(`insert into depots(code,name) values('ALM','Entrepôt Essai'); insert into storage_units(depot_id,code,name,kind,capacity_tonnes) select id,'C1','Chambre 1','frozen',60 from depots where code='ALM'; insert into storage_units(depot_id,code,name,kind,capacity_tonnes) select id,'C2','Chambre 2','frozen',60 from depots where code='ALM'; insert into storage_units(depot_id,code,name,kind,capacity_tonnes) select id,'S1','Hangar sec','dry',200 from depots where code='ALM';
insert into products(sku,name,category,unit_type,unit_weight_kg,default_price_xof,min_stock,lead_time_days) values('BUF','Viande de buffle 20 kg','viande','carton',20,60000,0,30),('FOIE','Foie de bœuf 10 kg','abats','carton',10,15000,0,30),('FROM','Fromage mozzarella 10 kg','fromage','carton',10,40000,0,30),('CTP','Contreplaqué 18 mm','bois','piece',30,21000,0,60);`);
await O(`select create_client('Moussa Traders','771112233','grossiste',2000000,15)`); await O(`select create_client('Hôtel Essai','772223344','restaurant',0,0)`);
const recoit = (sku, q, lot, ch, cout, soc, u = O) => u(`select receive_lot($1,$2,$3,'ALM',current_date+200,null,$4,'XOF',null,'Fournisseur '||$3,null,null,$5,null,$6)`, [sku, q, lot, cout, ch, soc]);
await assert.rejects(recoit('BUF', 100, 'V1', 'C1', 40000, null), /À quelle société appartient ce lot/); assert.equal(await V('select count(*)::int from lots'), 0, 'pas de lot sans société');
assert.equal((await recoit('BUF', 100, 'V1', 'C1', 40000, 'ODS')).company, 'ODS'); await recoit('FOIE', 200, 'F1', 'C1', 9000, 'BOXUS'); await recoit('FROM', 50, 'M1', 'C2', 28000, 'boxus'); await recoit('CTP', 300, 'P1', 'S1', 12000, 'NEXTRADE');
await assert.rejects(recoit('BUF', 5, 'V1', 'C1', 40000, 'BOXUS'), /existe déjà .* autre société/);
// Conteneur : la société est dite avant l'arrivée, tout ce qui en sort est à elle
const boite = (n, soc, lines) => O('select save_container($1)', [J({ number: n, company: soc, currency: 'XOF', lines, eta: '' })]); await assert.rejects(boite('ESSA1111111', '', [{ sku: 'BUF', expected: 60, cost_unit: 41000 }]), /À quelle société appartient ce conteneur/);
const k = await boite('ESSA1111111', 'ODS', [{ sku: 'BUF', expected: 60, cost_unit: 41000 }]); await O('select receive_container($1,$2,$3)', [k, 'ALM', J([{ sku: 'BUF', received: 60, damaged: 0, lot: 'V2', expiry: `${an + 1}-12-01`, rooms: [{ room: 'C1', qty: 60 }] }])]);
assert.equal(await V(`select string_agg(distinct c.code,',') from lots l join companies c on c.id=l.company_id where container_no='ESSA1111111'`), 'ODS');

// ─── Vendre : la marchandise désigne la société, sans question ───
const vendre = (c, l, x = {}, u = O) => u('select create_sale($1,$2,p_company=>$3,p_force=>$4)', [c, J(l), x.soc ?? null, x.force ?? false]), devis = (c, l, soc = null, u = O) => u('select sale_quote($1,$2,null,$3)', [c, J(l), soc]);
let q = await devis('Hôtel Essai', [{ product: 'FOIE', qty: 10 }]); assert.equal(q.lines[0].company, 'BOXUS'); assert.equal(q.ok, true); assert.deepEqual(q.companies.map((x) => [x.code, x.total]), [['BOXUS', 150000]]);
const b1 = await vendre('Hôtel Essai', [{ product: 'FOIE', qty: 10 }]); assert.equal(b1.invoice_number, `BOXUS-${an}-00001`); assert.equal(b1.company, 'BOXUS');
const o1 = await vendre('Hôtel Essai', [{ product: 'BUF', qty: 5 }]); assert.match(o1.invoice_number, /^FAC-/);
// Commande mêlée : une facture par société, tout ou rien
q = await devis('Hôtel Essai', [{ product: 'BUF', qty: 2 }, { product: 'FROM', qty: 3 }, { product: 'FOIE', qty: 4 }]); assert.deepEqual(q.companies.map((x) => [x.code, x.total]), [['ODS', 120000], ['BOXUS', 180000]]); assert.equal(q.total, 300000); assert.deepEqual(q.lines.map((x) => x.company), ['ODS', 'BOXUS', 'BOXUS']);
const m = await vendre('Hôtel Essai', [{ product: 'BUF', qty: 2 }, { product: 'FROM', qty: 3 }, { product: 'FOIE', qty: 4 }]); assert.deepEqual(m.invoices.map((x) => [x.company, x.total_xof]), [['ODS', 120000], ['BOXUS', 180000]]); assert.equal(m.invoices[1].invoice_number, `BOXUS-${an}-00002`); assert.equal(m.total_xof, 300000);
const n0 = await V('select count(*)::int from invoices'); await assert.rejects(vendre('Hôtel Essai', [{ product: 'BUF', qty: 1 }, { product: 'FROM', qty: 999 }]), /Stock insuffisant pour Fromage/); assert.equal(await V('select count(*)::int from invoices'), n0, 'rien pour ODS si BOXUS manque de stock');
// Profil incomplet : la marchandise est là, la facture attend
q = await devis('Hôtel Essai', [{ product: 'CTP', qty: 5 }]); assert.equal(q.companies[0].ready, false); assert.equal(q.ok, false); await assert.rejects(vendre('Hôtel Essai', [{ product: 'CTP', qty: 5 }]), /profil de NEXTRADE est incomplet/);
await O(`select save_company((select id from companies where code='NEXTRADE'),null,$1)`, [profil('Essai Nextrade SUARL', 3)]); assert.equal((await vendre('Hôtel Essai', [{ product: 'CTP', qty: 5 }])).invoice_number, `NEXTRADE-${an}-00001`);

// ─── Le même produit chez deux sociétés : la personne choisit, et le lot le plus ancien ne traverse jamais ───
await as(db, OWNER, (t) => t.query(`select receive_lot('FOIE',30,'F0','ALM',current_date+20,null,8000,'XOF',null,null,null,null,'C2',null,'ODS')`)); // périme avant celui de BOXUS
q = await devis('Hôtel Essai', [{ product: 'FOIE', qty: 40 }]); assert.equal(q.ok, false); assert.equal(q.lines[0].company, null); assert.deepEqual(q.lines[0].choices, [{ company: 'BOXUS', available: 186 }, { company: 'ODS', available: 30 }]);
await assert.rejects(vendre('Hôtel Essai', [{ product: 'FOIE', qty: 40 }]), /en stock chez BOXUS et ODS : dites de quelle société/);
await assert.rejects(vendre('Hôtel Essai', [{ product: 'FOIE', qty: 40, company: 'ODS' }]), /Stock insuffisant/, 'ODS n’emprunte pas à BOXUS');
const s40 = await vendre('Hôtel Essai', [{ product: 'FOIE', qty: 40, company: 'BOXUS' }]); assert.deepEqual(s40.picks.map((x) => x.lot_number), ['F1']); assert.equal((await vendre('Hôtel Essai', [{ product: 'FOIE', qty: 1 }], { soc: 'ODS' })).company, 'ODS');
q = await devis('Hôtel Essai', [{ product: 'FROM', qty: 1 }], 'ODS'); assert.match(q.lines[0].note, /n'est pas en stock chez ODS/); assert.deepEqual(q.lines[0].choices.map((x) => x.company), ['BOXUS']); await assert.rejects(vendre('Hôtel Essai', [{ product: 'FROM', qty: 1 }], { soc: 'ODS' }), /pas en stock chez ODS/);
await assert.rejects(db.query(`insert into invoice_lines(invoice_id,lot_id,qty,unit_price_xof) select (select id from invoices where number=$1),(select id from lots where lot_number='F1'),1,1`, [o1.invoice_number]), /que la marchandise de sa société/);
await assert.rejects(O(`select transfer_stock('FOIE',5,'ALM','ALM2')`), /introuvable|Dépôt/); await db.exec(`insert into depots(code,name) values('ALM2','Entrepôt Deux')`); await assert.rejects(O(`select transfer_stock('FOIE',5,'ALM','ALM2')`), /plusieurs sociétés/); assert.deepEqual((await O(`select transfer_stock('FOIE',5,'ALM','ALM2',null,'BOXUS')`)).picks.map((x) => x.lot_number), ['F1']);

// ─── Crédit, dettes et paiements : chacun chez soi ───
await vendre('Moussa Traders', [{ product: 'BUF', qty: 30 }]); await vendre('Moussa Traders', [{ product: 'FROM', qty: 20 }]); // 1 800 000 chez ODS, 800 000 chez BOXUS, limite 2 000 000 par société
let bal = await O(`select to_jsonb(b) from v_client_balances b where client_name='Moussa Traders'`); assert.deepEqual(bal.companies.map((x) => [x.code, x.balance_xof]), [['BOXUS', 800000], ['ODS', 1800000]]); assert.equal(bal.balance_xof, 2600000); assert.equal(bal.over_limit, false);
await assert.rejects(vendre('Moussa Traders', [{ product: 'BUF', qty: 4 }]), /limite de crédit/); await vendre('Moussa Traders', [{ product: 'FOIE', qty: 10, company: 'BOXUS' }]);
const paie = (a, soc) => O(`select record_client_payment('Moussa Traders',$1,'especes',null,$2)`, [a, soc]);
await assert.rejects(paie(100000, null), /doit à BOXUS \(950 000 FCFA\) et ODS \(1 800 000 FCFA\) : dites quelle société/); await assert.rejects(paie(1000000, 'BOXUS'), /dépasse l'encours/);
const p = await paie(300000, 'BOXUS'); assert.ok(p.allocations.every((x) => x.invoice_number.startsWith('BOXUS-'))); assert.equal(p.remaining_balance_xof, 650000);
// ─── Caisse ───
let c = await O('select cash_day()'); assert.deepEqual(c.companies.map((x) => [x.company, x.cash_in]), [['ODS', 0], ['BOXUS', 300000], ['NEXTRADE', 0]]);
await assert.rejects(O('select close_cash(current_date,300000)'), /À quelle société appartient cette caisse/); assert.equal((await O(`select close_cash(current_date,300000,0,0,null,null,'BOXUS')`)).difference_xof, 0); assert.equal((await O(`select close_cash(current_date,6000,null,0,null,null,'ODS')`)).opening_xof, 5000);
assert.equal(await V(`select c.code from tasks t join companies c on c.id=t.company_id where dedupe_key='ecart:'||current_date`), 'ODS');

// ─── ODS vend à BOXUS : une vraie facture entre deux sociétés, pas un changement de logo ───
const nomB = await V(`select name from clients where company_id=(select id from companies where code='BOXUS')`); assert.equal(nomB, 'Essai Boxus SARL');
const g0 = await O('select group_view()'); q = await devis(nomB, [{ product: 'BUF', qty: 50, price: 45000 }]); assert.equal(q.to_company, 'BOXUS'); assert.equal(q.lines[0].company, 'ODS');
const inter = await vendre(nomB, [{ product: 'BUF', qty: 50, price: 45000 }]); assert.match(inter.invoice_number, /^FAC-/); assert.equal(inter.to_company, 'BOXUS'); assert.equal(inter.total_xof, 2250000);
const lotB = (await db.query(`select l.*,c.code from lots l join companies c on c.id=l.company_id where l.invoice_ref=$1 order by lot_number`, [inter.invoice_number])).rows; assert.ok(lotB.every((l) => l.code === 'BOXUS' && Number(l.cost_unit_xof) === 45000 && /-BOXUS$/.test(l.lot_number) && l.expiry_date)); assert.equal(lotB.reduce((s, l) => s + Number(l.original_qty), 0), 50);
await assert.rejects(vendre(nomB, [{ product: 'FOIE', qty: 1, company: 'BOXUS' }]), /elle-même/);
// BOXUS revend : sa facture, son prix de revient ; le lot dit d'où il vient
await assert.rejects(vendre('Hôtel Essai', [{ product: 'BUF', qty: 10 }]), /BOXUS et ODS/); const rev = await vendre('Hôtel Essai', [{ product: 'BUF', qty: 10, price: 65000, company: 'BOXUS' }]); assert.match(rev.invoice_number, /^BOXUS-/); assert.ok(rev.picks.every((x) => /-BOXUS$/.test(x.lot_number)));
// Vue groupe : le total laisse de côté ce que les sociétés se vendent et se doivent
const g = await O('select group_view()'), de = (x, k) => x.companies.find((y) => y.code === k); assert.equal(de(g, 'ODS').due_xof - de(g0, 'ODS').due_xof, 2250000); assert.equal(g.total.due_xof - g0.total.due_xof, 650000); assert.equal(g.total.sales_xof - g0.total.sales_xof, 650000); assert.deepEqual(g.between, [{ from: 'BOXUS', to: 'ODS', balance_xof: 2250000, invoices: 1 }]);
assert.equal(g0.total.stock_xof - g.total.stock_xof, rev.picks.reduce((x, y) => x + y.qty, 0) * 40000, 'le stock du groupe reste au coût d’origine'); assert.equal(de(g, 'BOXUS').cash_xof, 300000);
const jour = await O('select operations_day()'), somme = await O('select sales_summary(current_date,current_date)'); assert.equal(jour.sales_xof, Number(g.total.sales_xof)); assert.equal(somme.revenue_xof, jour.sales_xof); assert.equal(Number(somme.margin_xof), Number(jour.margin_xof));
// Payer ODS : entre dans sa caisse, sort de celle de BOXUS, le groupe ne bouge pas
await O('select cancel_payment(id,$1) from payments limit 0', ['x']); await O(`select record_payment($1,250000,'virement')`, [inter.invoice_number]); c = await O('select cash_day()'); const v3 = (x) => c.companies.find((y) => y.company === x).by_method.virement ?? 0; assert.deepEqual([v3('ODS'), v3('BOXUS')], [250000, -250000]);
await assert.rejects(O(`select cancel_sale((select id from invoices where number=$1),'erreur')`, [inter.invoice_number]), /encaissements/); await O(`select cancel_payment((select p.id from payments p join invoices i on i.id=p.invoice_id where i.number=$1),'erreur')`, [inter.invoice_number]); await assert.rejects(O(`select cancel_sale((select id from invoices where number=$1),'erreur')`, [inter.invoice_number]), /BOXUS a déjà vendu une partie/);
await O(`select cancel_sale((select id from invoices where number=$1),'erreur')`, [rev.invoice_number]); const st = () => V(`select string_agg(c.code||s,',' order by c.code) from (select company_id,sum(quantity)::int::text s from stock_balances b join lots l on l.id=b.lot_id where product_id=(select id from products where sku='BUF') group by 1) x join companies c on c.id=x.company_id`);
assert.equal(await V(`select count(*)::int from tasks where title like 'Perte déclarée%'`), 0); const av = await st(); await O(`select cancel_sale((select id from invoices where number=$1),'erreur')`, [inter.invoice_number]); assert.equal(av, 'BOXUS50,ODS73'); assert.equal(await st(), 'BOXUS0,ODS123');

// ─── Corriger un lot reçu sous la mauvaise société ───
await recoit('FROM', 5, 'M9', 'C2', 28000, 'ODS'); const lot = (n) => V('select id from lots where lot_number=$1', [n]); await O('select set_lot_company($1,$2)', [await lot('M9'), 'BOXUS']); assert.equal(await V(`select c.code from lots l join companies c on c.id=l.company_id where lot_number='M9'`), 'BOXUS'); await assert.rejects(O('select set_lot_company($1,$2)', [await lot('F1'), 'ODS']), /déjà été facturé/); await assert.rejects(O('select set_lot_company($1,$2)', [await lot('V2'), 'BOXUS']), /vient d'un conteneur/);
// Dossier du lot : propriétaire = société du lot, payeur libre
await O(`select review_lot($1,0,'BOXUS','ODS',100,0,'preuve')`, [await lot('M9')]); await assert.rejects(O(`select review_lot($1,0,'ODS','ODS',100,0,'preuve')`, [await lot('M1')]), /Ce lot est à BOXUS/);

// ─── Réimpression : l'en-tête d'origine, quoi qu'on change ensuite ───
const s = clientFor(db, OWNER), lire = async (n) => { const { data, error } = await s.from('invoices').select('number,company,company_versions(profile)').eq('number', n).maybeSingle(); assert.equal(error, null); return data; };
const papier = J((await lire(f1.invoice_number)).company_versions.profile); assert.match(papier, /OURY DIALLO SARL/);
for (const [k2, v] of [['company_name', 'Autre Nom SARL'], ['company_address', 'Autre adresse'], ['company_logo', LOGO('CCCC')]]) await O('select set_setting($1,$2)', [k2, v]);
assert.equal(J((await lire(f1.invoice_number)).company_versions.profile), papier); assert.equal((await lire(b1.invoice_number)).company_versions.profile.company_name, 'Essai Boxus SARL'); assert.equal((await lire((await vendre('Hôtel Essai', [{ product: 'BUF', qty: 1 }])).invoice_number)).company_versions.profile.company_name, 'Autre Nom SARL');
await assert.rejects(db.query(`update invoices set company='BOXUS' where number=$1`, [f1.invoice_number]), /ne change pas/);
// Ce qui manquait s'ajoute, ce qui figurait ne bouge jamais
const ods = (x) => O('select save_company((select id from companies where is_default),null,$1)', [x]); await ods({ company_ninea: '' }); const inc = (await vendre('Hôtel Essai', [{ product: 'BUF', qty: 1 }])).invoice_number; await ods({ company_ninea: '9', company_phone: '33 9' }); const e = (await lire(inc)).company_versions.profile; assert.deepEqual([e.company_ninea, e.company_phone], ['9', '33 000 00 01']); assert.equal(J((await lire(f1.invoice_number)).company_versions.profile), papier);
assert.equal(await V(`select value from app_settings where key='company_ninea'`), '9');
for (const [x, y, re] of [['FAC', { company_name: 'x' }, /Nom court/], ['A B', { company_name: 'x' }, /Nom court/], ['ODS', { company_name: 'x' }, /existe déjà/], ['NEUF', {}, /Raison sociale/], ['NEUF', { company_name: 'x', stores: 'y' }, /non modifiable/], ['NEUF', { company_name: 'x', company_logo: 'y' }, /Logo refusé/]]) await assert.rejects(O('select save_company(null,$1,$2)', [x, y]), re);
await assert.rejects(O(`select save_company((select id from companies where code='BOXUS'),'AUTRE','{}')`), /ne change plus/);

// ─── Location : la société est dite, le loyer suivant la garde ───
await assert.rejects(O(`select rent_room('Moussa Traders','S1','mensuel',300000,p_depot=>'ALM')`), /cette location|contient/); await db.exec(`insert into storage_units(depot_id,code,name,kind,capacity_tonnes) select id,'L1','Chambre louée','frozen',5 from depots where code='ALM2'`);
await assert.rejects(O(`select rent_room('Moussa Traders','L1','mensuel',300000)`), /À quelle société appartient cette location/); assert.match((await O(`select rent_room('Moussa Traders','L1','mensuel',300000,p_company=>'BOXUS')`)).invoices[0].invoice_number, /^BOXUS-/);
assert.match((await O(`select bill_storage((current_date + interval '1 month')::date)`)).invoices.at(-1).invoice_number, /^BOXUS-/);

// ─── Le moteur relance au nom de la bonne société, une alerte par société ───
await db.exec(`update invoices set due_date=current_date-3, issue_date=current_date-9 where client_id=(select id from clients where name='Moussa Traders')`); await V('select engine_scan()');
// Le contreplaqué n'a pas de date limite : ni alerte, ni « à saisir » dans le stock
assert.equal((await db.query(`select count(*)::int n from tasks t join lots l on t.dedupe_key='dlc:'||l.id join products p on p.id=l.product_id where p.sku='CTP'`)).rows[0].n, 0);
assert.deepEqual((await db.query(`select distinct fefo_status from v_stock_lots where sku='CTP'`)).rows.map((x) => x.fefo_status), ['OK']);
const rel = (await db.query(`select c.code,t.link,t.body from tasks t join companies c on c.id=t.company_id where title='Relancer Moussa Traders' and status='ouverte' order by 1`)).rows; assert.deepEqual(rel.map((x) => x.code), ['BOXUS', 'ODS']); assert.match(rel[0].link, /Essai%20Boxus%20SARL/); assert.match(rel[1].body, /1 800 000/); await V('select engine_scan()'); assert.equal(await V(`select count(*)::int from tasks where title='Relancer Moussa Traders'`), 2); await V('select generate_alerts()');

// ─── OURY : la vraie fonction du serveur ───
const assistant = await serveAssistant(db), fait = async (tool, args) => { const id = randomUUID(); const x = await s.from('assistant_actions').insert({ id, user_id: OWNER, tool, summary: 'x', args }); assert.equal(x.error, null); return assistant(OWNER, { action_id: id, decision: 'confirm' }); };
let r = await fait('vente', { client: 'Hôtel Essai', lignes: [{ produit: 'BUF', quantite: 1 }, { produit: 'FROM', quantite: 1 }] }); assert.equal(r.ok, true, r.reply); assert.match(r.reply, /FAC-\d{4}-\d{5}[\s\S]*BOXUS-\d{4}-\d{5}/);
// Le groupe entier se tient : numéro, en-tête, lot et société toujours d'accord
assert.equal(await V(`select count(*)::int from invoices i join company_versions v on v.id=i.company_version_id join companies c on c.id=i.company_id where v.company_id<>i.company_id or i.company<>c.code or (i.number like c.code||'-%')=c.is_default and i.number !~ '^DEMO'`), 0);
assert.equal(await V(`select count(*)::int from invoice_lines x join lots l on l.id=x.lot_id join invoices i on i.id=x.invoice_id where l.company_id<>i.company_id`), 0);

// ─── L'équipe : une personne chez BOXUS, une chez ODS et BOXUS, une nouvelle nulle part ───
const AWA = '00000000-0000-0000-0000-0000000000a1', BIN = '00000000-0000-0000-0000-0000000000b2', NEW = '00000000-0000-0000-0000-0000000000c3', CFO = '00000000-0000-0000-0000-0000000000d4', MAG = '00000000-0000-0000-0000-0000000000e5';
for (const [u, n, role] of [[AWA, 'Awa', 'manager'], [BIN, 'Binta', 'manager'], [NEW, 'Nouvelle', 'magasinier'], [CFO, 'Fatou', 'cfo'], [MAG, 'Modou', 'magasinier']]) await db.query(`insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)`, [u, n + '@test', J({ full_name: n })]).then(() => O('select admin_set_user($1,$2,true)', [u, role === 'manager' ? 'cfo' : role]));
// Le rôle le plus large après le patron : ce qui arrête Awa et Binta est la société, pas le rôle
await db.exec(`alter table profiles disable trigger user; update profiles set role='manager' where full_name in ('Awa','Binta'); alter table profiles enable trigger user`); await O('select set_member_companies($1,$2)', [MAG, ['BOXUS']]);
assert.deepEqual(await O('select set_member_companies($1,$2)', [AWA, ['BOXUS']]), ['BOXUS']); await O('select set_member_companies($1,$2)', [BIN, ['ODS', 'BOXUS']]); await O('select set_member_companies($1,$2)', [CFO, ['BOXUS']]);
await assert.rejects(U(AWA)('select set_member_companies($1,$2)', [AWA, ['ODS', 'BOXUS', 'NEXTRADE']]), /Super Admin|non autorisé|Réservé|droits|admin/i); await assert.rejects(as(db, AWA, (t) => t.query(`insert into company_members select $1,id from companies on conflict do nothing`, [AWA])), /permission|policy|violates/);
// Ce qui n'appartient qu'aux autres
await O(`select create_client('Client Secret Bois','779990001','grossiste',9000000,30)`); await vendre('Client Secret Bois', [{ product: 'CTP', qty: 7 }]); await O(`select create_client('Client Secret Viande','779990002','grossiste',9000000,30)`); await vendre('Client Secret Viande', [{ product: 'BUF', qty: 3 }], {}); await O(`select record_client_payment('Client Secret Viande',1000,'wave','REF-SECRET-ODS')`);
await O(`select save_container($1)`, [J({ number: 'SECR2222222', company: 'NEXTRADE', currency: 'XOF', lines: [{ sku: 'CTP', expected: 10, cost_unit: 1 }], eta: '' })]); await db.exec(`update invoices set due_date=current_date-5 where client_id in (select id from clients where name like 'Client Secret%')`); await V('select engine_scan()'); await V('select generate_alerts()'); assert.equal(await V(`select count(*)::int from tasks where title like 'Perte déclarée%'`), 0, 'une vente annulée n’est pas une perte');
const BOIS = ['Client Secret Bois', 'NEXTRADE-', 'SECR2222222', 'Contreplaqué', '779990001'], VIANDE = ['Client Secret Viande', 'FAC-', 'REF-SECRET-ODS', '779990002', 'V1"', 'V2"', '"F0"', 'ESSA1111111'];
const objets = (await db.query(`select c.relname n from pg_class c where relnamespace='public'::regnamespace and relkind in ('r','v') and relname not like 'vu\\_%' and has_any_column_privilege('authenticated',c.oid,'select') order by 1`)).rows.map((r) => r.n);
async function toutLire(u) { const out = [];
  for (const n of objets) { const cols = (await db.query(`select column_name c from information_schema.columns where table_schema='public' and table_name=$1 and has_column_privilege('authenticated',$2::regclass,column_name,'select')`, [n, 'public.' + n])).rows.map((r) => `"${r.c}"`).join(',');
    const rows = await as(db, u, (t) => t.query(`select coalesce(json_agg(x),'[]')::text j from (select ${cols} from public."${n}") x`)).then((r) => r.rows[0].j).catch((e2) => { throw new Error(n + ' : ' + e2.message); }); out.push([n, rows]); }
  for (const f of ['operations_day()', 'sales_summary(current_date-60,current_date)', 'daily_briefing()', 'cash_day()', 'rep_snapshot()', 'pilot_snapshot()', 'pilot_direct_snapshot()', `sale_quote(null,'[{"product":"CTP","qty":1},{"product":"BUF","qty":1},{"product":"FOIE","qty":1}]')`, `sale_quote('Client Secret Bois','[{"product":"FOIE","qty":1}]')`]) out.push([f, await U(u)(`select ${f}::text`).catch((e2) => 'REFUS ' + e2.message)]);
  const c2 = clientFor(db, u); for (const t of readTools) for (const a of [{}, { recherche: 'secret', client: 'Client Secret', produit: 'buffle', numero: o1.invoice_number, date_debut: `${an}-01-01`, date_fin: `${an + 1}-12-31` }]) out.push(['OURY ' + t.name, J(await runReadTool(c2, t.name, { date_debut: `${an}-01-01`, date_fin: `${an + 1}-12-31`, ...a }).catch((e2) => 'REFUS ' + e2.message))]);
  return out; }
// La référence de la facture qu'ODS a faite à BOXUS est aussi celle de l'achat de BOXUS
const fuites = (lu, mots) => lu.map(([n, x]) => [n, n.startsWith('sale_quote') ? String(x).replace(/introuvable : "[^"]*"/, '') : String(x).replaceAll(inter.invoice_number, 'ACHAT')]).flatMap(([n, t]) => mots.filter((x) => String(t).includes(x)).map((x) => `${n} : ${x}`));
const patron = await toutLire(OWNER); for (const x of [...BOIS, ...VIANDE]) assert.ok(patron.some(([, t]) => String(t).includes(x)), 'le contrôle voit bien ' + x);
const awa = await toutLire(AWA), bin = await toutLire(BIN), neuve = await toutLire(NEW);
for (const lu of [awa, await toutLire(CFO), await toutLire(MAG)]) assert.deepEqual(fuites(lu, [...BOIS, ...VIANDE]), []); assert.ok(awa.some(([n, t]) => n === 'invoices' && t.includes('BOXUS-'))); assert.ok(awa.some(([n, t]) => n === 'v_stock_lots' && t.includes('F1')));
assert.deepEqual(fuites(bin, BOIS), []); for (const x of ['BOXUS-', 'FAC-', 'Client Secret Viande']) assert.ok(bin.some(([n, t]) => n === 'v_receivables' && t.includes(x)), 'Binta voit ' + x);
assert.deepEqual(fuites(neuve, [...BOIS, ...VIANDE, 'BOXUS-', '"F1"', 'Hôtel Essai']), [], 'une personne nouvelle ne voit rien avant d’être ajoutée');
const chez = (lu) => J([...new Set(JSON.parse(lu.find(([n]) => n === 'companies')[1]).map((x) => x.code))].sort()); assert.equal(chez(awa), '["BOXUS"]'); assert.equal(chez(bin), '["BOXUS","ODS"]');
// Le PDF d'une autre société : ni la facture, ni l'en-tête
const lireU = async (u, n) => (await clientFor(db, u).from('invoices').select('number,company_versions(profile),invoice_lines(description)').eq('number', n).maybeSingle()).data;
assert.equal(await lireU(AWA, o1.invoice_number), null); assert.ok((await lireU(AWA, b1.invoice_number)).company_versions.profile); assert.ok(await lireU(BIN, o1.invoice_number)); assert.equal((await as(db, AWA, (t) => t.query('select 1 from company_versions v join companies c on c.id=v.company_id where c.is_default'))).rows.length, 0);
// Écrire chez les autres : refusé, par l'écran comme par la base
const a = U(AWA), lotO = await lot('V1'), facO = await V('select id from invoices where number=$1', [o1.invoice_number]);
for (const [q2, p2] of [[`select create_sale('Hôtel Essai','[{"product":"BUF","qty":1}]')`], [`select create_sale('Hôtel Essai','[{"product":"FOIE","qty":1}]',p_company=>'ODS')`], [`select receive_lot('FOIE',1,'X1','ALM',p_company=>'ODS')`], [`select record_payment($1,1000,'especes')`, [o1.invoice_number]], [`select record_client_payment('Moussa Traders',1000,'especes',null,'ODS')`], [`select record_client_payment('Client Secret Viande',1000,'especes')`],
  ['select cancel_sale($1,$2)', [facO, 'x']], [`select adjust_stock('BUF','V1',0,'vol','ALM')`], [`select move_lot('BUF','V1','C2','ALM')`], [`select update_lot_info('BUF','V1',current_date)`], [`select transfer_stock('BUF',1,'ALM','ALM2')`], [`select close_cash(current_date,0,0,0,null,null,'ODS')`], [`select cash_day(current_date,'ODS')`], ['select group_view()'], ['select set_lot_company($1,$2)', [lotO, 'BOXUS']], [`select save_company(null,'PIRATE','{"company_name":"x"}')`],
  [`select save_container($1)`, [J({ number: 'ABCD1234567', company: 'ODS', currency: 'XOF', lines: [{ sku: 'BUF', expected: 1, cost_unit: 1 }], eta: '' })]], [`select decide_task((select id from tasks where company_id=(select id from companies where code='ODS') limit 1),'refuser')`]]) await assert.rejects(a(q2, p2), undefined, 'refusé : ' + q2);
for (const q2 of [`update lots set company_id=(select id from companies where code='BOXUS')`, `update invoices set total_xof=0`, `delete from invoices`, `update tasks set status='refusee' where title like '%Secret%'`]) { const avant2 = await V(`select md5(string_agg(x::text,'' order by x::text)) from (select id,company_id,total_xof::text s from invoices union all select id,company_id,lot_number from lots union all select id,company_id,status::text from tasks) x`); await as(db, AWA, (t) => t.query(q2)).catch(() => undefined); assert.equal(await V(`select md5(string_agg(x::text,'' order by x::text)) from (select id,company_id,total_xof::text s from invoices union all select id,company_id,lot_number from lots union all select id,company_id,status::text from tasks) x`), avant2, q2); }
// Une seule société : rien à préciser. Deux : la base demande
assert.equal((await a(`select receive_lot('FROM',4,'AWA1','ALM',current_date+99,null,20000,'XOF')`)).company, 'BOXUS'); assert.match((await vendre('Hôtel Essai', [{ product: 'FOIE', qty: 1 }], {}, a)).invoice_number, /^BOXUS-/, 'pour elle, le foie n’est que chez BOXUS'); await assert.rejects(U(BIN)(`select receive_lot('FROM',4,'BIN1','ALM')`), /quelle société/);
// Créer un client qu'une autre société a déjà : pas de doublon, et rien n'est révélé
assert.equal((await a(`select create_client('Client Secret Viande')`)).name, 'Client Secret Viande'); assert.equal(await V(`select count(*)::int from clients where name='Client Secret Viande'`), 1); assert.equal(await a(`select balance_xof from v_client_balances where client_name='Client Secret Viande'`), 0);
// Alertes, téléphone, Telegram et briefing : seulement ses sociétés
const gens = async (cond) => (await db.query(`select distinct p.full_name n from task_people((select array_agg(t.id) from tasks t left join companies c on c.id=t.company_id where ${cond})) x join profiles p on p.id=x.user_id order by 1`)).rows.map((r) => r.n);
assert.deepEqual(await gens(`c.code='NEXTRADE'`), ['Habib']); assert.ok(!(await gens(`c.code='ODS'`)).includes('Awa')); assert.ok((await gens(`c.code='ODS'`)).includes('Binta')); assert.ok((await gens(`c.code='BOXUS'`)).includes('Awa'));
await db.exec(`delete from app_settings where key='point_sent_on'`); const points = await V('select morning_points()'); if (points.length) { const pour = (u) => J(points.filter((x) => x.user_id === u)); for (const x of BOIS) assert.ok(!pour(AWA).includes(x) && !pour(BIN).includes(x)); assert.ok(!pour(AWA).includes('Secret')); }
const bA = await V('select daily_briefing_for($1)', [AWA]), bO = await V('select daily_briefing_for($1)', [OWNER]); assert.ok(Number(bA.receivables?.total_xof ?? bA.stock?.value_xof ?? 0) < Number(bO.receivables?.total_xof ?? bO.stock?.value_xof ?? 1)); assert.ok(!/Secret|FAC-|NEXTRADE/.test(J(bA)));
assert.deepEqual((await as(db, BIN, (t) => t.query('select full_name,companies from team()'))).rows.filter((r) => r.companies?.includes('NEXTRADE')), []);
// OURY pour Awa : la vente par la vraie fonction du serveur s'arrête à sa société
const faitA = async (tool, args) => { const id = randomUUID(); await clientFor(db, AWA).from('assistant_actions').insert({ id, user_id: AWA, tool, summary: 'x', args }); return assistant(AWA, { action_id: id, decision: 'confirm' }); };
assert.notEqual((await faitA('vente', { client: 'Hôtel Essai', lignes: [{ produit: 'BUF', quantite: 1 }] })).ok, true); assert.equal((await faitA('vente', { client: 'Hôtel Essai', lignes: [{ produit: 'FROM', quantite: 1 }] })).ok, true);
// Retirer une société ferme tout de suite
await O('select set_member_companies($1,$2)', [BIN, ['ODS']]); assert.equal(await U(BIN)(`select count(*)::int from invoices where company='BOXUS'`), 0);

// ─── OURY demande la société, elle ne la devine pas ───
const S = (await s.from('companies').select('code,name,is_default,ready').order('code')).data, demande = async (tool, args, ...dits) => { const ops = [{ tool, args }]; fixerSocietes(ops, S, dits); return { ...ops[0].args, q: await demanderSociete(s, ops, S) }; };
let d = await demande('reception_lot', { produit: 'FOIE', quantite: 10, societe: 'BOXUS' }, 'reçois 10 foie de bœuf'); assert.equal(d.societe, undefined, 'devinée par le modèle : écartée'); assert.deepEqual(d.q.choix, ['BOXUS', 'NEXTRADE', 'ODS']);
d = await demande('reception_lot', { produit: 'FOIE', quantite: 10 }, 'BOXUS', 'reçois 10 foie'); assert.equal(d.societe, 'BOXUS'); assert.equal(d.q, undefined); d = await demande('reception_lot', { produit: 'CTP', quantite: 9, societe: 'Nextrade' }, 'reçois 9 contreplaqué pour next trade'); assert.equal(d.societe, 'NEXTRADE');
d = await demande('encaissement_client', { client: 'Moussa Traders', montant_fcfa: 50000 }, 'Moussa a payé 50 000'); assert.match(d.q.question, /BOXUS .* et ODS/); assert.deepEqual(d.q.choix, ['BOXUS', 'ODS']); d = await demande('encaissement_client', { client: 'Client Secret Bois', montant_fcfa: 5 }, 'Secret Bois a payé 5'); assert.equal(d.q, undefined, 'une seule dette : rien à demander');
d = await demande('transfert', { produit: 'FOIE', quantite: 1, depot_depart: 'ALM', depot_arrivee: 'ALM2' }, 'transfère 1 foie'); assert.deepEqual([...d.q.choix].sort(), ['BOXUS', 'ODS']);
// Paiement annoncé avec une commande mêlée
r = await fait('vente', { client: 'Hôtel Essai', lignes: [{ produit: 'BUF', quantite: 1 }, { produit: 'FROM', quantite: 1 }], paye_fcfa: 100000, mode_paiement: 'especes' }); assert.match(r.reply, /facture payée/); assert.equal(await V(`select count(*)::int from invoices where status='payee' and client_id=(select id from clients where name='Hôtel Essai')`), 2);
r = await fait('vente', { client: 'Hôtel Essai', lignes: [{ produit: 'BUF', quantite: 1 }, { produit: 'FROM', quantite: 1 }], paye_fcfa: 10000 }); assert.match(r.reply, /2 factures[\s\S]*dis quelle société/); r = await fait('vente', { client: 'Hôtel Essai', lignes: [{ produit: 'BUF', quantite: 1 }, { produit: 'FROM', quantite: 1 }], paye_fcfa: 10000, paye_societe: 'BOXUS' }); assert.match(r.reply, /10 000 FCFA encaissés, reste 90 000/);
// Vue groupe : la démo et le vendu sans facture se lisent à part, sans changer les montants
{ const av = await O('select group_view()'), m = de(av, 'BOXUS');
  assert.deepEqual([m.demo.stock_xof, m.demo.due_xof, m.unbilled.qty, m.unbilled.xof], [0, 0, 0, 0]);
  await db.exec(`alter table products disable trigger user; alter table clients disable trigger user; alter table stock_movements disable trigger user; update products set demo=true where sku='FOIE'; update clients set demo=true where name='Moussa Traders';
    insert into stock_movements(lot_id,depot_id,type,qty,reason) select b.lot_id,b.depot_id,'adjustment',-12,'Vente sans facture : 12 × 21 000 = 252 000 F. Note : « x »' from stock_balances b join lots l on l.id=b.lot_id where l.lot_number='F1' limit 1;
    insert into stock_movements(lot_id,depot_id,type,qty,reason) select b.lot_id,b.depot_id,'adjustment',-1,'Inventaire' from stock_balances b join lots l on l.id=b.lot_id where l.lot_number='F1' limit 1`);
  const ap = await O('select group_view()'), n = de(ap, 'BOXUS'); assert.deepEqual([Number(n.unbilled.qty), n.unbilled.xof], [12, 252000]); assert.equal(de(ap, 'ODS').unbilled.xof, 0);
  assert.ok(n.demo.stock_xof > 0 && n.demo.stock_xof <= n.stock_xof); assert.equal(n.demo.due_xof, Number(await V(`select coalesce(sum(total_xof-paid_xof),0) from invoices where status in ('emise','partielle') and client_id=(select id from clients where name='Moussa Traders') and company_id=(select id from companies where code='BOXUS')`))); assert.equal(n.due_xof, m.due_xof); assert.equal(ap.total.due_xof, av.total.due_xof); }
console.log('societes-db : OK', objets.length, 'tables et vues relues par personne');
