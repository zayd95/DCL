import test from 'node:test';
import assert from 'node:assert/strict';
import {address,briefing,defaults,notebook,personality,preferences,priorityRequest} from '../src/hub/brain/oury';
import {shiftRequest} from '../src/hub/brain/shift';

test('OURY is addressed without renaming a commercial or company',()=>{
  assert.equal(address('Oury Diallo SARL'),'Oury Diallo SARL');
  assert.equal(address('Oury veut 20 cartons'),'Oury veut 20 cartons');
  assert.equal(shiftRequest(address('Oury, combien on a encaissé ?'))?.focus,'caisse');
  assert.ok(priorityRequest(address('Bonjour Oury, fais-moi le point')));
  assert.equal(priorityRequest('Fais un transfert'),false);
});
test('Account-scoped notes persist, search, deduplicate and delete locally',()=>{
  const data=new Map<string,string>();
  const db=()=>({getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{data.set(k,v);},removeItem:(k:string)=>{data.delete(k);}});
  const ask=(q:string,id='a')=>notebook(q,id,db);
  assert.match(ask('Retiens que la réunion de Foire est lundi')!,/retenue/);
  ask('Retiens que la réunion de Foire est lundi');
  assert.match(ask('Mes notes','b')!,/Aucune/);
  assert.match(ask('Mes notes sur reunion')!,/Foire/);
  assert.match(ask('Oublie la note 2')!,/inconnu/);
  assert.match(ask('Retiens que mon mot de passe est test')!,/hors/);
  ask('Oublie la note 1');
  assert.equal(data.size,0);
  assert.equal(ask('Qui me doit de l’argent ?'),null);
  assert.match(notebook('Mes notes','a',()=>{throw Error()})!,/indisponible/);
});
test('Preferences are validated before use in the personality',()=>{
  assert.deepEqual(preferences('invalid'),defaults);
  assert.deepEqual(preferences('{"rate":300,"lang":"fake"}'),defaults);
  assert.match(personality(preferences('{"lang":"ff-SN"}'),true),/Pulaar/);
  assert.match(personality(preferences('{"lang":"wo-SN"}'),true),/Wolof/);
});
test('Briefing on visible lots with no invented facts',async()=>{
  const reply=await briefing(async<T>(name:string)=>{assert.equal(name,'pilot_snapshot');return [] as T;});
  assert.match(String(reply),/aucun lot/);
});
