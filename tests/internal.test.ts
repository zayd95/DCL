import test from 'node:test';
import assert from 'node:assert/strict';
import { internalRequest, internalReply } from '../src/hub/brain/internal';
import type { Lot } from '../src/hub/pilot/model';
const day='2026-12-13';
const lot: Lot={id:'a',lot:'L-01',product:'Test',supplier:'ABC',container:'001',invoice:'F-01',unit:'carton',expiry:null,received:10,stock:4,held:2,cost:100,
 reviews:[{owner:'A',payer:'A',expected:10,fees:0,evidence:'test',by:'x',date:day,revision:1}],
 sales:[{client:'Test',qty:4,amount:500,paid:100,due:'2026-12-10',ref:'V01'}]};
const run=(s:string,lots:Lot[]=[lot])=>internalReply(internalRequest(s)!,async<T>(name:string,args:unknown)=>{
 assert.equal(name,'pilot_snapshot');assert.deepEqual(args,{});return lots as T;
},day);
test('sans pièce et sans confusion avec les autres intentions',async()=>{
 for(const q of ['J’ai pas de documents à joindre','Je n’ai aucun fichier','Contrôle dossier','Vérifie mes dossiers']){
 const r=await run(q);assert.match(r,/400 F échus/);assert.match(r,/confié 2/);assert.doesNotMatch(r,/Recompter/);}
 for(const q of ['Audit','Paye la facture','Cycle conteneur','Analyse ce document'])assert.equal(internalRequest(q),null);
});
test('la sélection exacte conserve les zéros et le type de référence',async()=>{
 for(const q of ['Vérifie le lot L-01','Contrôle dossier A','Analyse la facture F-01','Vérifie le conteneur 001'])assert.match(await run(q),/500 F facturés/);
 for(const q of ['Vérifie le lot F-01','Contrôle dossier L-0','Vérifie le conteneur 1'])assert.match(await run(q),/Aucune correspondance/);
 assert.match(await run('Contrôle dossier',[]),/Aucun lot/);
});
test('aucun faux solde global et écart de stock visible',async()=>{
 const r=await run('Contrôle dossier',[lot,{...lot,id:'b',stock:3,sales:[{...lot.sales[0],paid:null}]}]);
 assert.match(r,/solde incomplet/);assert.doesNotMatch(r,/à recevoir/);assert.match(r,/Recompter/);
});
