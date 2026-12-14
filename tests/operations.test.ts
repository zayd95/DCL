import test from 'node:test';
import assert from 'node:assert/strict';
import { operation, operationReply } from '../src/hub/brain/operations';
import { commercialReply, salesQuestion } from '../src/hub/pilot/commercial';
import type { Lot } from '../src/hub/pilot/model';

const run = async (text:string, lots:Lot[]=[]) =>
  (await operationReply(operation(text)!, async <T>(fn:string)=>{
    assert.equal(fn,'pilot_snapshot');
    return lots as T;
  })).replaceAll(' ','');
test('Caisse en espèces, retrait pour dépôt et comptage',async()=>{
  assert.match(await run('Caisse fond 100 000 ventes 850 000 dépenses 15 000 banque 300 000 compté 630 000'),/635000 F.*\nManque 5000 F/);
  assert.match(await run('Caisse fond 0 ventes 100 dépenses 0 banque 0 compté 101'),/Excédent 1 F/);
  assert.match(await run('Caisse fond 0 ventes 0 dépenses 0 banque 0 compté 0'),/équilibrée/);
});
test('Transferts dans les deux sens et écarts',async()=>{
  assert.match(await run('Transfert Foire 200 envoyés 196 reçus'),/4 cartons à justifier/);
  assert.match(await run('Transfert vers Almadies 2 200 envoyés 202 reçus'),/2 cartons en surplus/);
});
test('Prix et entrées ambiguës',async()=>{
  assert.match(await run('Remise 200 cartons de 21 000 à 19 500'),/-300000 F/);
  assert.match(await run('Remise 0 cartons de 21 à 19'),/Vérifie/);
  assert.match(await run('Remise 200 cartons de 21 à 19 euros'),/Simulations/);
  assert.equal(operation('Vends 200 cartons'),null);
  assert.match(await run('Règles métier'),/dépôt-vente/);
});
const lot:Lot={id:'a',lot:'A',container:'ABC01',supplier:null,invoice:null,expiry:null,product:'A',unit:'carton',stock:2,received:10,cost:100,
  reviews:[{owner:'A',payer:'A',fees:50,expected:10,by:'test',revision:1,date:'2026-01-01',evidence:'test'}],
  sales:[{ref:'FV',client:'Test',qty:8,amount:1100,paid:800,due:'2026-01-01'}]};
test('Coût et règlements par conteneur mixte, hors autres conteneurs',async()=>{
  const r=await run('Capital conteneur abc01',[lot,{...lot,id:'b',lot:'B',cost:200},{...lot,container:'ABC011'}]);
  assert.match(r,/3100 F.*1600 F/);
  assert.match(r,/1500 F restent/);
  assert.match(r,/600 F/);
});
test('Calcul suspendu sur écart, coût inconnu ou propriétaire différent',async()=>{
  for(const change of [{stock:1},{cost:null},{sales:[{...lot.sales[0],paid:null}]}])
    assert.match(await run('Capital conteneur ABC01',[{...lot,...change}]),/suspendu/);
  assert.match(await run('Capital conteneur ABC01',[lot,{...lot,reviews:[]}]),/Propriétaires/);
});
test('Versement partiel, dette antérieure, plafond et chèque',async()=>{
  const ask=async(s:string)=>(await commercialReply(salesQuestion(s)!,async<T>(fn:string)=>{
    assert.equal(fn,'rep_snapshot');
    return {accounts:[{id:'a',name:'Moussa',ceiling:600000}],events:[{account:'a',amount:100000,held:0,price:0,method:'cheque'}]} as T;
  })).replaceAll(' ','');
  const r=await ask('Moussa veut 50 cartons à 19 500, il verse 500 000 aujourd’hui et le reste vendredi');
  assert.match(r,/575000 F/);
  assert.match(r,/25000 F/);
  assert.match(r,/Crédit à suspendre/);
  assert.match(r,/compensation/);
  assert.match(await ask('Moussa veut 1 carton à 100, il verse 200'),/Versement à vérifier/);
});
test('Simulation sans compte · aucun solde présumé', async()=>{
  const q=salesQuestion('Awa veut 50 cartons à 19500, elle verse 500000')!;
  const r=await commercialReply(q,async<T>()=>({accounts:[],events:[]}) as T);
  assert.match(r.replaceAll(' ',''),/475000 F/);
  assert.match(r,/hors compte/);
});
