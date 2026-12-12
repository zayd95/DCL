import test from 'node:test';
import assert from 'node:assert/strict';
import {summary,type Entry} from '../src/hub/screens/repLedger';
import {analyse,projection} from '../src/hub/pilot/model';
import {decide} from '../src/hub/pilot/decisions';
const account={id:'1',name:'Commercial',ceiling:1000000};
const today='2026-12-12';
const event=(patch:Partial<Entry>)=>({account:'1',held:0,price:0,amount:0,outstanding:0,...patch} as Entry);
test('dette, montant confié et avance par compte',()=>{
 const events=[event({held:20,price:20000,due:today}),event({amount:300000,outstanding:100000,due:'2026-12-11'}),event({amount:-200000}),event({account:'2',amount:-500000})];
 const a=summary(account,events,today);
 assert.equal(a.balance,100000);
 assert.equal(a.room,500000);
 assert.equal(a.late,100000);
 assert.equal(a.check,20);
 assert.equal(summary({...account,id:'2'},events,today).balance,-500000);
});
test('le dépôt-vente explique le stock et alerte sur la DLC sans créer une vente',()=>{
 const lot=analyse({id:'1',lot:'B',unit:'carton',product:'Produit',supplier:null,container:null,invoice:null,received:100,stock:50,held:50,expiry:today,cost:100,sales:[],reviews:[]},today);
 assert.equal(lot.variance,0);
 assert.equal(lot.revenue,0);
 assert.equal(projection(lot,200),null);
 assert.ok(decide([lot],today).items.some(d=>d.kind==='consignment'));
});
