import test from 'node:test';
import assert from 'node:assert/strict';
import { reminderDraft } from '../src/hub/brain/reminder';
import { clientRead,type ReadRows } from '../src/hub/brain/clientRead';

test('Only the overdue portion is requested. Internal client label stays out of WhatsApp',()=>{
  const result=reminderDraft('Client QA',41000,12000);
  assert.match(result.reminder!,/12.000 F CFA/);
  assert.doesNotMatch(result.reminder!,/41.000|Client QA|Depotek/);
  assert.match(result.text,/41.000/);
  assert.match(reminderDraft('A',41000,0,true).reminder!,/41,000 CFA/);
  assert.doesNotMatch(reminderDraft('A',41000,0).reminder!,/retard|échéance/);
});
test('No reminder on a paid account or invalid register',()=>{
  for(const pair of [[0,0],[1000,1100],[null,0],[100,-10],[500,'']]){
    assert.equal(reminderDraft('Test',...pair as [unknown,unknown]).reminder,undefined);
  }
});
test('An unnamed reminder rereads only the authorized account and honors intervening payment',async()=>{
  const subject={id:'qa',name:'Awa Test'};
  let calls=0, balance=41000;
  const read:ReadRows=async(table,columns,filters)=>{
    calls++;
    if(table==='clients'){
      assert.deepEqual(filters,{id:'qa'});
      return [subject];
    }
    assert.equal(table,'v_client_balances');
    assert.equal(columns,'balance_xof,overdue_xof');
    assert.deepEqual(filters,{client_id:'qa'});
    return [{balance_xof:balance,overdue_xof:0}];
  };
  const run=(allowed=true)=>clientRead('Prépare-lui une relance WhatsApp',{action:'client_reminder_follow',fields:[]},subject,read,allowed);
  await run(false);
  assert.equal(calls,0);
  const res=await run();
  assert.ok('reminder' in res && res.reminder?.includes('41'));
  balance=0;
  assert.match((await run()).text,/soldé/);
  assert.equal(calls,4);
});
