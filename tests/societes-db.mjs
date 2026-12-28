// Trois sociétés, une application : ODS (viande), BOXUS (foie, fromage), NEXTRADE (contreplaqué). La marchandise désigne la société,
// la facture, la dette, le paiement et la caisse suivent. Sociétés, clients et montants inventés. npx tsx tests/societes-db.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs'; import { randomUUID } from 'node:crypto'; import { PGlite } from '@electric-sql/pglite';
import { prepare } from './lab/prepare.mjs'; import { as } from './lab/seed.mjs'; import { OWNER } from './lab/rest-core.mjs'; import { clientFor, serveAssistant } from './lab/assistant.mjs';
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
const av = await st(); await O(`select cancel_sale((select id from invoices where number=$1),'erreur')`, [inter.invoice_number]); assert.equal(av, 'BOXUS50,ODS73'); assert.equal(await st(), 'BOXUS0,ODS123');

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
const rel = (await db.query(`select c.code,t.link,t.body from tasks t join companies c on c.id=t.company_id where title='Relancer Moussa Traders' and status='ouverte' order by 1`)).rows; assert.deepEqual(rel.map((x) => x.code), ['BOXUS', 'ODS']); assert.match(rel[0].link, /Essai%20Boxus%20SARL/); assert.match(rel[1].body, /1 800 000/); await V('select engine_scan()'); assert.equal(await V(`select count(*)::int from tasks where title='Relancer Moussa Traders'`), 2); await V('select generate_alerts()');

// ─── OURY : la vraie fonction du serveur ───
const assistant = await serveAssistant(db), fait = async (tool, args) => { const id = randomUUID(); const x = await s.from('assistant_actions').insert({ id, user_id: OWNER, tool, summary: 'x', args }); assert.equal(x.error, null); return assistant(OWNER, { action_id: id, decision: 'confirm' }); };
let r = await fait('vente', { client: 'Hôtel Essai', lignes: [{ produit: 'BUF', quantite: 1 }, { produit: 'FROM', quantite: 1 }] }); assert.equal(r.ok, true, r.reply); assert.match(r.reply, /FAC-\d{4}-\d{5}[\s\S]*BOXUS-\d{4}-\d{5}/);
// Le groupe entier se tient : numéro, en-tête, lot et société toujours d'accord
assert.equal(await V(`select count(*)::int from invoices i join company_versions v on v.id=i.company_version_id join companies c on c.id=i.company_id where v.company_id<>i.company_id or i.company<>c.code or (i.number like c.code||'-%')=c.is_default and i.number !~ '^DEMO'`), 0);
assert.equal(await V(`select count(*)::int from invoice_lines x join lots l on l.id=x.lot_id join invoices i on i.id=x.invoice_id where l.company_id<>i.company_id`), 0); console.log('societes-db : OK');
