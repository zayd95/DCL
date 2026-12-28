// Plusieurs sociétés : mise à jour sans toucher aux factures existantes, puis chaque facture garde la société qui l'a émise.
// Le cas à l'origine de ce fichier : réimprimer une facture ODS après être passé à BOXUS. Coordonnées inventées. npx tsx tests/societes-db.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs'; import { randomUUID } from 'node:crypto'; import { PGlite } from '@electric-sql/pglite';
import { prepare } from './lab/prepare.mjs'; import { as, WH } from './lab/seed.mjs'; import { OWNER } from './lab/rest-core.mjs'; import { clientFor, serveAssistant } from './lab/assistant.mjs';
const D = new URL('../supabase/migrations/', import.meta.url), all = fs.readdirSync(D).filter((f) => f.endsWith('.sql')).sort().map((f) => [f, fs.readFileSync(new URL(f, D), 'utf8')]);
const last = all.findIndex(([f]) => f.includes('_societes')); const db = await prepare(new PGlite(), all.slice(0, last));
const one = async (t, s, p) => Object.values((await t.query(s, p)).rows[0] ?? {})[0]; const O = (s, p) => as(db, OWNER, (t) => one(t, s, p)); const V = (s, p) => one(db, s, p);
await db.exec(`insert into auth.users(id,email,raw_user_meta_data) values('${OWNER}','patron@test','{"full_name":"Habib"}'),('${WH}','m@test','{"full_name":"Ibou"}'); insert into direction_pair(owner_id) values('${OWNER}');`);
await O('select demo_seed()'); await O(`select admin_set_user('${WH}','magasinier',true)`); await O(`select create_client('Vrai Client','770001122','grossiste',500000000,30)`);
const LOGO = (x) => `312|350|data:image/jpeg;base64,${x}`;
for (const [k, v] of Object.entries({ company_address: '1 rue des Essais', company_phone: '33 000 00 01', company_ninea: '000 0001', company_rccm: 'SN TEST 1', company_logo: LOGO('AAAA'), invoice_color: '#00547f,#44a334' })) await O('select set_setting($1,$2)', [k, v]);
const sku = await V(`select sku from v_stock_products where quantity>200 order by quantity desc limit 1`), C = 'Vrai Client';
const vendre = (client, company, q = 2) => O(`select create_sale($1,$2${company === undefined ? '' : ',p_company=>$3'})`, [client, JSON.stringify([{ product: sku, qty: q }]), ...(company === undefined ? [] : [company])]);
const f1 = await vendre(C);

// ─── La mise à jour ───
const photo = () => V(`select md5(string_agg(i::text,'|' order by number)) from (select id,number,kind,client_id,issue_date,due_date,status,total_xof,paid_xof,notes,created_at from invoices) i`);
const avant = await photo(), reglages = await V(`select md5(string_agg(key||value,'|' order by key)) from app_settings`);
await db.exec(all[last][1]);
assert.equal(await photo(), avant, 'numéros, montants, dates et statuts identiques'); assert.equal(await V(`select md5(string_agg(key||value,'|' order by key)) from app_settings`), reglages);
assert.equal(await V(`select count(*)::int from invoices where company is distinct from 'ODS' or company_version_id is null`), 0, 'toutes les factures existantes sont à ODS'); assert.equal(await V('select count(*)::int from company_versions'), 1);
const suite = (n) => n.replace(/\d+$/, (x) => String(Number(x) + 1).padStart(5, '0')), nom = (n) => V(`select v.profile->>'company_name' from invoices i join company_versions v on v.id=i.company_version_id where number=$1`, [n]);

// ─── ODS : rien ne change, même pour l'application déjà ouverte, qui n'envoie pas de société ───
const f2 = await vendre(C); assert.equal(f2.invoice_number, suite(f1.invoice_number)); assert.equal(await nom(f2.invoice_number), 'OURY DIALLO SARL');

// ─── Ajouter BOXUS : incomplet, il ne facture pas ; complété, il a sa série ───
const boxus = await O('select save_company(null,$1,$2)', ['boxus', { company_name: 'BOXUS ESSAI' }]);
await assert.rejects(vendre(C, 'BOXUS'), /profil de BOXUS est incomplet/);
await O('select save_company($1,null,$2)', [boxus, { company_address: '2 rue des Essais', company_ninea: '000 0002', company_rccm: 'SN TEST 2', company_logo: LOGO('BBBB'), invoice_template: 'moderne' }]);
const an = new Date().getFullYear(), b1 = await vendre(C, 'BOXUS'), b2 = await vendre(C, 'boxus essai'), f3 = await vendre(C, null);
assert.deepEqual([b1.invoice_number, b2.invoice_number], [`BOXUS-${an}-00001`, `BOXUS-${an}-00002`]); assert.equal(f3.invoice_number, suite(f2.invoice_number), 'BOXUS ne fait pas de trou dans la série ODS');
assert.equal(await nom(b1.invoice_number), 'BOXUS ESSAI'); assert.equal(await V('select company from invoices where number=$1', [b1.invoice_number]), 'BOXUS');
await assert.rejects(vendre(C, 'NEXTRADE'), /Société introuvable/);

// ─── Le cas de départ : on remplace ODS par BOXUS dans les réglages ; l'ancienne facture ODS se réimprime en ODS ───
const { createClient: _ } = await import('@supabase/supabase-js'); const s = clientFor(db, OWNER);
const lire = async (n) => { const { data, error } = await s.from('invoices').select('number,company,company_versions(profile)').eq('number', n).maybeSingle(); assert.equal(error, null); return data; };
const papier = JSON.stringify((await lire(f1.invoice_number)).company_versions.profile);
for (const [k, v] of [['company_name', 'BOXUS PARTOUT'], ['company_address', 'Autre adresse'], ['company_logo', LOGO('CCCC')]]) await O('select set_setting($1,$2)', [k, v]);
assert.equal(JSON.stringify((await lire(f1.invoice_number)).company_versions.profile), papier, 'en-tête, coordonnées et logo d’origine'); assert.match(papier, /OURY DIALLO SARL.*|AAAA/);
const f4 = await vendre(C); assert.equal(await nom(f4.invoice_number), 'BOXUS PARTOUT'); assert.equal(await nom(f3.invoice_number), 'OURY DIALLO SARL');
await O('select save_company((select id from companies where is_default),null,$1)', [{ company_name: 'OURY DIALLO SARL', company_address: '1 rue des Essais', company_logo: LOGO('AAAA') }]);
assert.equal(await V(`select value from app_settings where key='company_name'`), 'OURY DIALLO SARL', 'les réglages suivent la société par défaut');
await assert.rejects(db.query(`update invoices set company='BOXUS' where number=$1`, [f1.invoice_number]), /ne change pas/);
// Même contenu : même version, pas une copie du logo par facture
assert.equal(await V('select company_version_id from invoices where number=$1', [(await vendre(C)).invoice_number]), await V('select company_version_id from invoices where number=$1', [f1.invoice_number]));

// ─── Ce qui manquait sur une facture s'y ajoute quand on le remplit ; ce qui y figurait ne bouge jamais ───
const ods = (p) => O('select save_company((select id from companies where is_default),null,$1)', [p]);
await ods({ company_ninea: '', company_logo: '' }); const inc = (await vendre(C)).invoice_number, tel = async (n) => (await lire(n)).company_versions.profile;
await ods({ company_ninea: '000 0009', company_logo: LOGO('DDDD'), company_phone: '33 999 99 99' }); let e = await tel(inc); assert.deepEqual([e.company_ninea, e.company_logo, e.company_phone], ['000 0009', LOGO('DDDD'), '33 000 00 01']);
await ods({ company_ninea: '000 0001', company_logo: LOGO('AAAA'), company_phone: '33 000 00 01' }); e = await tel(inc); assert.equal(e.company_ninea, '000 0009'); assert.equal(JSON.stringify(await tel(f1.invoice_number)), papier);

// ─── Démonstration, sortie simple, location et loyer du mois suivant ───
const demo = await V('select name from clients where demo order by credit_limit_xof desc limit 1'); const d = await vendre(demo, 'BOXUS', 1); assert.match(d.invoice_number, /^DEMO-/); assert.equal(await nom(d.invoice_number), 'BOXUS ESSAI');
const sortie = await O(`select dispatch_fefo($1,1,$2,p_company=>'BOXUS')`, [sku, C]); assert.equal(sortie.invoice_number, `BOXUS-${an}-00003`);
await db.exec(`insert into depots(code,name) values('LOC','Essai location'); insert into storage_units(depot_id,code,name,kind,capacity_tonnes) select id,'L1','Chambre L1','frozen',5 from depots where code='LOC'; insert into storage_units(depot_id,code,name,kind,capacity_tonnes) select id,'L2','Chambre L2','frozen',5 from depots where code='LOC'`);
const loc = await O(`select rent_room($1,'L1','mensuel',300000,p_depot=>'LOC',p_company=>'BOXUS')`, [C]); assert.equal(loc.invoices.at(-1).invoice_number, `BOXUS-${an}-00004`);
const loc2 = await O(`select rent_room($1,'L2','mensuel',100000,p_depot=>'LOC')`, [C]); assert.match(loc2.invoices.at(-1).invoice_number, /^STO-/);
const mois = await O(`select bill_storage((current_date + interval '1 month')::date)`); const siens = mois.invoices.filter((x) => x.client === C).map((x) => x.invoice_number.replace(/-.*/, '')).sort(); assert.deepEqual(siens, ['BOXUS', 'STO'], 'chaque loyer au nom de la société du contrat');

// ─── Droits et noms refusés ───
await assert.rejects(as(db, WH, (t) => t.query(`select save_company(null,'PIRATE','{"company_name":"x"}')`))); await assert.rejects(as(db, OWNER, (t) => t.query(`update companies set code='X1'`))); await assert.rejects(as(db, OWNER, (t) => t.query(`update company_versions set profile='{}'`)));
await assert.rejects(O(`select use_company('BOXUS')`)); await assert.rejects(O('select company_version($1)', [boxus]));
for (const [c, p, re] of [['FAC', { company_name: 'x' }, /Nom court/], ['A B', { company_name: 'x' }, /Nom court/], ['ODS', { company_name: 'x' }, /existe déjà/], ['NEUF', {}, /Raison sociale/], ['NEUF', { company_name: 'x', stores: 'y' }, /non modifiable/], ['NEUF', { company_name: 'x', company_logo: 'y' }, /Logo refusé/]]) await assert.rejects(O('select save_company(null,$1,$2)', [c, p]), re);
await assert.rejects(O(`select save_company($1,'AUTRE','{}')`, [boxus]), /ne change plus/); await assert.rejects(O(`select save_company((select id from companies where is_default),null,'{}',false)`), /par défaut/);
const magasin = await as(db, WH, (t) => one(t, `select create_sale($1,$2,p_company=>'BOXUS')`, [C, JSON.stringify([{ product: sku, qty: 1 }])])); assert.match(magasin.invoice_number, /^BOXUS-/);
await O(`select save_company($1,null,'{}',false)`, [boxus]); await assert.rejects(vendre(C, 'BOXUS'), /introuvable/); assert.equal(await nom(b1.invoice_number), 'BOXUS ESSAI', 'retirée, ses factures restent'); await O(`select save_company($1,null,'{}',true)`, [boxus]);

// ─── Relance : au nom des sociétés à qui le client doit ───
assert.equal(await O(`select client_firms(id) from clients where name=$1`, [C]), 'BOXUS ESSAI et BOXUS PARTOUT et OURY DIALLO SARL');
await db.exec(`update invoices set due_date=current_date-3, issue_date=current_date-9 where client_id=(select id from clients where name='${C}')`);
assert.match(await V(`select link from engine_findings() where title='Relancer ${C}'`), /BOXUS%20ESSAI/);

// ─── Par OURY : la vraie fonction du serveur enregistre au nom de la bonne société ───
const assistant = await serveAssistant(db); const id = randomUUID();
await s.from('assistant_actions').insert({ id, user_id: OWNER, tool: 'vente', summary: 'x', args: { client: C, societe: 'BOXUS', lignes: [{ produit: sku, quantite: 3 }] } });
const r = await assistant(OWNER, { action_id: id, decision: 'confirm' }); assert.equal(r.ok, true, r.reply); assert.match(r.reply, new RegExp(`Facture BOXUS-${an}-\\d{5}`));
assert.equal(await V(`select count(*)::int from invoices i join company_versions v on v.id=i.company_version_id join companies c on c.id=v.company_id where i.company<>c.code or (i.number like 'BOXUS-%' and c.code<>'BOXUS') or (i.number ~ '^(FAC|STO)-' and not c.is_default)`), 0, 'numéro et en-tête toujours d’accord');
console.log('societes-db : OK');
