import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { dealTool, liveRead, liveTool } from '../src/hub/brain/liveTools';
import { operation, operationReply } from '../src/hub/brain/operations';

test('OURY: two independent logistics files, exact accounts, every report and no assistant writes', {timeout: 60000}, async t => {
  const db = new PGlite();
  const sql = (name: string) => readFileSync(new URL('../supabase/' + name, import.meta.url), 'utf8');
  const uid = '00000000-0000-0000-0000-0000000000fe';
  const worker = '00000000-0000-0000-0000-0000000000fd';
  const asUser = (id: string) => db.exec(`reset role; select set_config('request.jwt.claims','{"sub":"${id}","role":"authenticated"}',false); set role authenticated;`);
  const fetchOne = async <T,>(query: string, params: unknown[] = []): Promise<T> =>
    (await db.query<{ data: T }>(query, params)).rows[0].data;
  const allowed = new Set(['pilot_snapshot', 'rep_snapshot', 'direction_receipts', 'operations_day']);
  const reads: string[] = [];
  const read = async <T,>(name: string, args: Record<string, unknown>) => {
    assert.ok(allowed.has(name), 'Only registered read functions can run');
    reads.push(name);
    const params = Object.entries(args);
    return fetchOne<T>(`select ${name}(${params.map(([k], i) => `${k} => $${i+1}`).join(', ')}) as data`, params.map(([, v]) => v));
  };
  try {
    await db.exec(sql('tests/00_supabase_stub.sql'));
    for (const migration of readdirSync(new URL('../supabase/migrations/',import.meta.url)).sort()) {
      try { await db.exec(sql('migrations/' + migration).replace('create extension if not exists pgcrypto;', '')); }
      catch (e) { throw Error(migration + ': ' + (e as Error).message); }
    }
    await db.exec(`
      insert into auth.users(id,email) values ('${uid}','direction@example.invalid'),('${worker}','quai@example.invalid');
      insert into direction_pair(owner_id) values ('${uid}');
      insert into depots(code,name,type) values ('ALM2','Almadies 2','frozen'),('FOIRE','Foire','frozen');
      insert into products(sku,name,unit_type) values ('POU','Poulet témoin','carton'),('BOE','Boeuf témoin','carton');
    `);
    await asUser(uid);
    await db.exec(`
      select create_client('Client Atelier Témoin',null,'grossiste',1000000,15);
      select receive_lot('POU',100,'LOT-QA-A','ALM2',current_date + 60,null,9000,'XOF',null,'Fournisseur fictif','QAAB1234567','PI-QA-A');
      select receive_lot('BOE',50,'LOT-QA-B','ALM2',current_date + 90,null,10000,'XOF',null,'Fournisseur fictif','QAAB1234568','PI-QA-B');
      select review_lot((select id from lots where lot_number='LOT-QA-A'),0,'BOXUS','ODS',102,10000,'BL-QA-A');
      select review_lot((select id from lots where lot_number='LOT-QA-B'),0,'BOXUS','BOXUS',50,0,'BL-QA-B');
      select transfer_stock('POU',30,'ALM2','FOIRE');
      select dispatch_fefo('POU',10,'Client Atelier Témoin','FOIRE',15000,15,true);
      select record_client_payment('Client Atelier Témoin',40000,'especes','CASH-QA-01');
      select record_client_payment('Client Atelier Témoin',20000,'cheque','CHQ-QA-01');
    `);
    const rep = await fetchOne<string>('select rep_post($1::jsonb) as data', [JSON.stringify({kind:'create',name:'Commercial Témoin',ceiling:300000})]);
    await fetchOne('select rep_post($1::jsonb) as data', [JSON.stringify({kind:'opening',account:rep,amount:50000,due:'2026-01-01',ref:'REP-QA-OPEN'})]);
    const hash = () => fetchOne<string>(`select concat_ws('|',
      (select count(*) from stock_movements),(select count(*) from invoices),
      (select count(*) from payments),(select count(*) from rep_events),
      (select sum(qty) from stock_movements),(select sum(amount_xof) from payments)) as data`);
    await db.exec('reset role');
    const before = await hash();
    await asUser(uid);
    const quantity = (lot: string, depot: string) => fetchOne<string>(
      'select quantity::text as data from v_stock_lots where lot_number=$1 and depot_code=$2',[lot,depot]);
    assert.equal(Number(await quantity('LOT-QA-A','ALM2')), 70);
    assert.equal(Number(await quantity('LOT-QA-A','FOIRE')), 20);
    assert.equal(Number(await quantity('LOT-QA-B','ALM2')), 50);
    const balance = await fetchOne<string>(
      "select balance_xof::text as data from v_client_balances where client_name='Client Atelier Témoin'");
    assert.equal(Number(balance), 90000);
    const ask = (rapport: string, extra = {}) => liveRead(liveTool.name, {rapport,...extra}, read);
    const fixtures: Record<string, [RegExp, Record<string, unknown>?]> = {
      direction:[/Lots.*Recouvrement.*Encaissements.*Opportunités/s],
      acheteurs:[/acheteurs|piste|factures|commercial/i,{produit:'Poulet'}],
      marges:[/Marge et DLC/],
      reassort:[/Réassort/],
      exposition:[/Exposition| Capital|capital|créance|recouvrement|commerciaux/i],
      priorites:[/LOT-QA-A|priorit|en premier|écart/i],
      caisse:[/40[\s\u202f]*000.*espèces.*20[\s\u202f]*000/s],
      depot:[/1 transferts/],
      audit:[/contrôle sur 30 jours.*20[\s\u202f]*000/s],
      commerciaux:[/Commercial Témoin.*50[\s\u202f]*000/s],
      compte:[/Commercial Témoin.*50[\s\u202f]*000/s,{reference:'Commercial Témoin'}],
      lot:[/LOT-QA-A.*reçu 100.*vendu 10.*en dépôt 90/s,{reference:'LOT-QA-A'}],
      conteneur:[/QAAB1234567.*Calcul suspendu.*LOT-QA-A/s,{reference:'QAAB1234567'}],
    };
    assert.deepEqual(Object.keys(fixtures).sort(), [...liveTool.parameters.properties.rapport.enum].sort());
    const failures: string[] = [];
    for (const [report,[expected,args]] of Object.entries(fixtures)) {
      const value = await ask(report,args);
      if (!expected.test(value) || /Données indisponibles|Aucun résultat vérifié/.test(value)) failures.push(report+': '+value.slice(0,550));
      else t.diagnostic(report + ': OK');
    }
    assert.deepEqual(failures, []);
    assert.match(await ask('conteneur',{reference:'QAAB1234568'}),/QAAB1234568.*Coût estimé/s);
    assert.doesNotMatch(await ask('lot',{reference:'LOT-QA-A'}),/LOT-QA-B/);
    assert.match(await ask('lot',{reference:'LOT-QA-C'}),/Aucune correspondance exacte/);
    const proposal = await liveRead(dealTool.name,{reprendre:false,reference:'Commercial Témoin',mode:'credit',cartons:10,prix:15000,versement:40000},read);
    assert.match(proposal,/Commercial Témoin.*Simulation uniquement/s);
    assert.match(proposal,/160[\s\u202f]*000/);
    assert.match(await operationReply(operation('Transfert Foire 30 envoyés 28 reçus')!,read),/2 cartons à justifier/);
    // The assistant can synchronize only its own private slots, never those of another user.
    await db.exec("insert into oury_memory(slot,revision,payload) values ('rep',gen_random_uuid(),'{}');");
    assert.equal((await db.query("update oury_memory set payload=null,revision=gen_random_uuid() where slot='rep' returning slot")).rows.length,1);
    await assert.rejects(db.exec("insert into oury_memory(slot,revision,payload) values ('transcript',gen_random_uuid(),'{}')"));
    await assert.rejects(db.exec(`insert into oury_memory(owner_id,slot,revision) values ('${worker}','work',gen_random_uuid())`));
    await asUser(worker);
    assert.equal((await db.query("select * from oury_memory")).rows.length,0);
    await assert.rejects(db.exec("insert into oury_memory(slot,revision) values ('rep',gen_random_uuid())"));
    assert.match(await ask('caisse'),/indisponibles/);
    await db.exec('reset role');
    assert.equal(await hash(), before, 'Read-only assistant did not change stock, invoices, or payments');
    t.diagnostic('Second BL separate; 90 000 FCFA due; cash and cheque distinct; no writes; worker denied finance');
  } finally { await db.close(); }
});
