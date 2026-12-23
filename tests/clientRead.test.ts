import test from 'node:test';
import assert from 'node:assert/strict';
import { clientRead, recentClient, type ReadRows } from '../src/hub/brain/clientRead';
import type { Meaning } from '../src/hub/brain/meaning';

function request(action:Meaning["action"], name?:string):Meaning {
  const m:Meaning={action, fields:[]};
  if(name)m.fields.push({key:'person',quote:name,value:'literal'});
  return m;
}
const client={id:'a',name:'Awa Test'};
const rows:ReadRows=async(table,_,filters)=>{
  switch(table){
    case 'clients':return [client];
    case 'v_client_balances':return [{balance_xof:41000}];
    case 'invoices':
      assert.equal(filters.client_id,'a');
      return [{id:'one'},{id:'two'}];
    case 'payments':
      assert.deepEqual(filters.invoice_id,['one','two']);
      return [{paid_at:'2026-10-06T10:00:00Z',amount_xof:15000},{paid_at:'2026-10-01T10:00:00Z',amount_xof:10000}];
    case 'stock_movements':
      assert.deepEqual(filters,{invoice_id:['one','two'],type:'exit'});
      return [{lot_id:'x',qty:-1},{lot_id:'y',qty:-2}];
    case 'lots':return [{id:'x',product_id:'p'},{id:'y',product_id:'p'}];
    case 'products':return [{id:'p',name:'Thon',unit_type:'carton'}];
    default:throw Error('Unexpected read');
  }
};
test('Client reads use physical exits and latest receipt across invoices',async()=>{
  const a=await clientRead('Dossier Awa Test',request('client_read','Awa Test'),undefined,rows,true);
  assert.match(a.text,/41.000 F/);
  assert.match(a.text,/Thon · 3 cartons/);
  assert.match(a.text,/06\/10\/2026 · 15.000 F/);
  assert.ok('clientSubject' in a);
  const calls:string[]=[];
  const b=await clientRead('Et son versement ?',request('client_payment_follow'),a.clientSubject,async(...args)=>{
    calls.push(args[0]);
    if(args[0]==='clients')assert.deepEqual(args[2],{id:'a'});
    return rows(...args);
  },true);
  assert.deepEqual(calls,['clients','invoices','payments']);
  assert.match(b.text,/Awa Test/);
  assert.doesNotMatch(b.text,/41.000|Thon/);
});
test('No ungrounded, unrelated or unauthorized lookup',async()=>{
  let calls=0;
  const read:ReadRows=async()=>{calls++;return []};
  await clientRead('Awa Test',request('client_payment_read',client.name),undefined,read,false);
  await clientRead('Et lui ?',request('client_payment_follow'),undefined,read,true);
  await clientRead('Et Paul ?',request('client_payment_follow','Paul'),client,read,true);
  await clientRead('Et Paul ?',request('client_payment_read',client.name),client,read,true);
  await clientRead('Et lui ?',request('vente'),client,read,true);
  assert.equal(calls,0);
});
test('Homonyms and incomplete reads do not return balances',async()=>{
  for(const read of [async()=>[client,{...client,id:'b'}],async()=>{throw Error('refused')}]){
    const result=await clientRead('Awa Test',request('client_read',client.name),undefined,read,true);
    assert.doesNotMatch(result.text,/reste dû/);
    assert.ok(!('clientSubject' in result));
  }
});

test('A short general aside preserves the private subject, another tool or a new chat does not',()=>{
  const a={clientSubject:client};
  const aside={role:'model',discussion:{question:'Pourquoi ?',answer:'Explication'}};
  const user={role:'user'};
  assert.equal(recentClient([a,user,aside,user,aside,aside]),client);
  assert.equal(recentClient([a,aside,aside,aside,aside]),undefined);
  assert.equal(recentClient([a,aside,{role:'model'}]),undefined);
  assert.equal(recentClient([a,{...aside,sources:[{}]}]),undefined);
  assert.equal(recentClient([a,aside,{clientSubject:{id:'b',name:'Binta Test'}}])?.id,'b');
  assert.equal(recentClient([]),undefined);
});

test('Project a payment against a fresh balance, never a cached figure or a new receipt',async()=>{
  const m=request('client_projection');
  m.fields.push({key:'amount',quote:'12 000',value:'literal'});
  const q='Et si elle nous versait encore 12 000 F, quel serait le reste à payer ? Ne prépare rien.';
  const calls:string[]=[];
  let due=41000;
  const read:ReadRows=async(...args)=>{
    calls.push(args[0]);
    return args[0]==='v_client_balances'?[{balance_xof:due}]:rows(...args);
  };
  const a=await clientRead(q,m,client,read,true);
  assert.match(a.text,/29.000 F/);
  assert.match(a.text,/aucun encaissement enregistré/);
  due=8000;
  assert.match((await clientRead(q,m,client,read,true)).text,/dépasserait le solde de 4.000 F/);
  await clientRead(q,m,undefined,read,true);
  await clientRead(q,m,client,read,false);
  await clientRead('Et si elle payait 90 000 F ?',m,client,read,true);
  assert.deepEqual(calls,['clients','v_client_balances','clients','v_client_balances']);
});

test('A verbatim qualifier on a simulated payment preserves the exact numeric boundary',async()=>{
  const text='Et si elle règle 12 000 F seulement ? Simule sans enregistrer.';
  const m=request('client_projection');
  m.fields.push({key:'amount',quote:'12 000 F seulement',value:'literal'});
  assert.match((await clientRead(text,m,client,rows,true)).text,/29.000 F/);
  assert.doesNotMatch((await clientRead('Et si elle règle 112 000 F seulement ?',m,client,rows,true)).text,/29.000 F/);
  assert.doesNotMatch((await clientRead('Et si elle règle 500 F seulement ?',m,client,rows,true)).text,/29.000 F/);
});
