import test from 'node:test';
import assert from 'node:assert/strict';
import {direction,offer,revision,scenarioMemory,simulate} from '../src/hub/brain/advisor';
import {liveRead,dealTool} from '../src/hub/brain/liveTools';
import type {Snapshot,Entry} from '../src/hub/screens/repLedger';

const book=(amount=0):Snapshot=>({
  accounts:[{id:'m',name:'Moussa Fall',ceiling:500000}],
  events:[{account:'m',amount,held:0,price:0,outstanding:0} as Entry],
  stock:[{lot:'l',depot:'d',qty:41,label:'Poulet · LOT · CONT · Foire'}]
});
const deal={name:'Moussa Fall',mode:'credit' as const,qty:50,price:15000,upfront:100000,product:'poulet',site:'foire'};
function tab(){
  const map=new Map<string,string>();
  return ()=>({getItem:(k:string)=>map.get(k)||null,setItem:(k:string,v:string)=>map.set(k,v),removeItem:(k:string)=>map.delete(k)});
}
test('Contre-offre crédit et contrainte de stock',()=>{
 const text=simulate(deal,book()).replace(/\s/g,' ');
 assert.match(text,/250 000 F au total/);
 assert.match(text,/150 000 F de plus/);
 assert.match(text,/40 cartons sous/);
 assert.match(text,/manque 9/);
});
test('Avance utilisée une seule fois, chèque et dette distincts',()=>{
 const b=book(-150000);
 assert.match(simulate(deal,b),/Exposition nette 500\s000/);
 b.events[0].method='cheque';
 assert.match(simulate(deal,b),/compensation/);
 assert.doesNotMatch(simulate(deal,b),/cartons couverts/);
 assert.match(simulate(deal,book(1)),/suspendre/);
});
test('Dépôt-vente séparé et aucune dette immédiate',()=>{
 const d={...deal,mode:'depot' as const,upfront:0};
 assert.match(simulate(d,book()),/0 F dus et 750\s000 F de marchandise/);
 assert.match(simulate({...d,upfront:1},book()),/avance sur le compte/);
});
test('Voix vers chat, relecture fraîche, onglet et utilisateur isolés, oubli',async()=>{
 const store=tab(),m=scenarioMemory('a',store);
 let reads=0;
 const read=async<T>(name:string)=>{assert.equal(name,'rep_snapshot');return book(reads++?20000:0) as T;};
 const args={rapport:'simulation',reference:deal.name,cartons:50,prix:15000,versement:100000,mode:'credit'};
 await liveRead(dealTool.name,args,read,m);
 const resumed=scenarioMemory('a',store);
 assert.equal(scenarioMemory('b',store).get(),undefined);
 const edit=revision('Et s’il paie 300 000 ?',resumed);
 assert.match(await offer(edit!,read,resumed),/470\s000 F dus/);
 assert.equal(reads,2);
 assert.equal(revision('Et si il verse 1,5 million ?',resumed),undefined);
 assert.match(await offer({reprendre:true,reference:'Autre'},read,resumed),/Autre commercial/);
 assert.equal(resumed.get(),undefined);
});
test('Brief global avec panne partielle et une lecture par source',async()=>{
 const calls:string[]=[];
 const result=await direction(async<T>(n:string)=>{calls.push(n);if(n==='direction_receipts')throw Error();return (n==='rep_snapshot'?book():[]) as T;});
 assert.equal(calls.length,3);
 assert.match(result,/Indisponible/);
 assert.match(result,/Aucun lot/);
});
test('Un nom réattribué ne permet pas de reprendre le dossier, une valeur négative reste invalide',async()=>{
 const m=scenarioMemory('a',tab());
 const data=book();
 const read=async<T>()=>data as T;
 await offer({reference:deal.name,cartons:50,prix:15000,mode:'credit'},read,m);
 assert.equal(revision('Et si il verse -5000 ?',m),undefined);
 data.accounts[0].id='different';
 assert.match(await offer({reprendre:true},read,m),/ne correspond plus/);
 assert.equal(m.get(),undefined);
});
test('Expiration après trente minutes sans sauvegarde de soldes',async t=>{
 const store=tab(),m=scenarioMemory('a',store);
 let now=1000;
 t.mock.method(Date,'now',()=>now);
 await offer({reference:deal.name,cartons:50,prix:15000,mode:'credit'},async<T>()=>book(129874) as T,m);
 assert.ok(m.get());
 assert.doesNotMatch(store().getItem('oury.scenario.a')!,/129874/);
 now+=1800001;
 assert.equal(m.get(),undefined);
 assert.equal(store().getItem('oury.scenario.a'),null);
});
test('Aucun dépôt supposé avec un produit non spécifié',async()=>{
 const m=scenarioMemory('fixture',tab());
 const result=await liveRead(dealTool.name,{reference:deal.name,reprendre:false,cartons:50,prix:15000,versement:100000,mode:'credit',produit:'Non spécifié',site:'Almadies 2'},async<T>()=>book() as T,m);
 assert.match(result,/Stock non vérifié/);
 assert.equal(m.get()?.site,undefined);
 assert.match(result,/40 cartons/);
});
