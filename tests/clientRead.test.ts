import test from 'node:test';
import assert from 'node:assert/strict';
import { clientRead, type ReadRows } from '../src/hub/brain/clientRead';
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
