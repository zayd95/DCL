import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coerceRoute, emptyConversation, focusedTurn, recordConversation, replyForTurn, safeReadQuestion } from '../src/hub/brain/conversation';
test('two containers stay separate across natural follow-ups',()=>{
  let memory=emptyConversation();
  const q='Peux-tu me dire où en sont les conteneurs QAAB1234567 et QAAB1234568 ?';
  const first=focusedTurn(q,memory)!;
  assert.ok('clarify' in first);
  memory=recordConversation(q,memory,first);
  const next=focusedTurn('Le premier',memory)!;
  assert.deepEqual(next,{route:{kind:'conteneur',reference:'QAAB1234567'}});
  memory=recordConversation('Le premier',memory,next);
  assert.deepEqual(focusedTurn('Et l’autre ?',memory),{route:{kind:'conteneur',reference:'QAAB1234568'}});
  assert.equal(focusedTurn('Et l’autre ?',emptyConversation())?.hasOwnProperty('clarify'),true);
});
test('an LLM cannot add a reference or convert a mutation into a read', ()=>{
  assert.equal(safeReadQuestion('Peux-tu enregistrer la réception ?'),false);
  assert.equal(safeReadQuestion('Facture 5 feuilles à Moussa'),false);
  assert.equal(coerceRoute({kind:'lot',reference:'LOT-8'},'Où est le lot LOT-7 ?',null),null);
  assert.equal(coerceRoute({kind:'write'},'Montre-moi le lot LOT-7',null),null);
  assert.deepEqual(coerceRoute({kind:'lot',reference:'LOT-7'},'Où est le lot LOT-7 ?',null),{route:{kind:'lot',reference:'LOT-7'}});
  assert.deepEqual(focusedTurn('Et pour hier ?', {last:{kind:'caisse',yesterday:false},containers:[]}),{route:{kind:'caisse',yesterday:true}});
});
test('a read-only answer uses current DCL results and does not infer physical release', async()=>{
  const reads:string[]=[];
  const result=await replyForTurn({route:{kind:'conteneur',reference:'QAAB1234567'}},async<T>(name:string)=>{
    reads.push(name);
    return [{id:'a',lot:'LOT-QA',product:'Poulet',unit:'carton',received:12,stock:12,cost:100,expiry:null,container:'QAAB1234567',reviews:[{owner:'BOXUS',payer:'ODS',expected:12,fees:0}],sales:[]}] as T;
  });
  assert.deepEqual(reads,['pilot_snapshot']);
  assert.match(result,/QAAB1234567/);
  assert.match(result,/La sortie du port n’est pas confirmée/);
});

test('a follow-up can report each depot without conflating identical lot numbers', async()=>{
  const read=async<T>()=>[{id:'a',lot:'LOT-7',product:'Poulet',unit:'carton',received:100,stock:90,cost:100,expiry:null,reviews:[{owner:'BOXUS',payer:'ODS',expected:100,fees:0}],sales:[]}] as T;
  const row=(lot_id:string,depot_code:string,quantity:number)=>({lot_id,depot_code,quantity,unit_type:'cartons'});
  const request={route:{kind:'lot' as const,reference:'LOT-7'}};
  assert.match(await replyForTurn(request,read,async()=>[row('a','ALM2',70),row('a','FOIRE',20)]),/ALM2 : 70 cartons ; FOIRE : 20 cartons/);
  assert.match(await replyForTurn(request,read,async()=>[row('a','ALM2',70),row('b','FOIRE',20)]),/plusieurs lots/);
});
