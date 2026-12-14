import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gateway} from '@ai-sdk/gateway';
import handler from '../api/oury';
import {liveRead,liveTool} from '../src/hub/brain/liveTools';
test('Direct — allowlisted read only, cash versus cheques, unsupported periods', async()=>{
  const seen:string[]=[];
  const read=async<T>(name:string,args:Record<string,unknown>)=>{
    seen.push(name);
    return [{method:'especes',amount:100000,day:args.p_start}] as T;
  };
  for(const [name,args] of [['update_sale',{rapport:'caisse'}],[liveTool.name,{rapport:'update_sale'}],[liveTool.name,{rapport:'audit',hier:true}],[liveTool.name,{rapport:'compte'}]] as const){
    assert.match(await liveRead(name,args,read),/non prise en charge/);
  }
  assert.deepEqual(seen,[]);
  const cash=await liveRead(liveTool.name,{rapport:'caisse',hier:true},read);
  assert.match(cash,/Hier/);
  assert.match(cash,/100\s*000/);
  assert.deepEqual(seen,['direction_receipts']);
});

import WebSocket,{WebSocketServer} from 'ws';
import {once} from 'node:events';
import type {AddressInfo} from 'node:net';

test('Direct — authenticate before connecting, strip user token, close both sides', {timeout:7000},async t=>{
  const mock=new WebSocketServer({host:'127.0.0.1',port:0});
  await once(mock,'listening');
  handler.listen(0,'127.0.0.1');
  await once(handler,'listening');
  t.after(()=>{mock.close();handler.close();});
  const host='127.0.0.1:'+(handler.address() as AddressInfo).port;
  let role:string|null=null,connections=0;
  t.mock.method(globalThis,'fetch',async()=>Response.json(role));
  const model=gateway.experimental_realtime('openai/gpt-realtime-mini');
  t.mock.method(Object.getPrototypeOf(model),'getServerWebSocketConfig',async()=>{
    connections++;
    return {url:'ws://127.0.0.1:'+mock.address().port,headers:{}};
  });
  const auth='example.test.session.for.oury';
  function dial(origin='https://'+host){
    const ws=new WebSocket('ws://'+host+'/api/oury',{origin});
    ws.on('open',()=>ws.send(JSON.stringify({type:'session-update',config:{voice:'marin'},auth})));
    return ws;
  }
  await once(dial(),'close');
  role='admin';await once(dial(),'close');
  role='CEO';await once(dial('https://other.test'),'close');
  assert.equal(connections,0);
  mock.on('connection',ws=>ws.on('message',d=>ws.send(d.toString())));
  for(role of ['CEO','Super Admin']){
    const client=dial();
    const [first]=await once(client,'message');
    assert.deepEqual(JSON.parse(first.toString()),{type:'session-update',config:{voice:'marin'}});
    client.send(JSON.stringify({type:'input-audio-append',audio:'aGVsbG8='}));
    assert.equal(JSON.parse((await once(client,'message'))[0].toString()).audio,'aGVsbG8=');
    client.send(JSON.stringify({type:'unapproved'}));
    await once(client,'close');
  }
  assert.equal(connections,2);
});
