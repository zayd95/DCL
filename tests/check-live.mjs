import WebSocket from 'ws';
import {gateway} from '@ai-sdk/gateway';
// Synthetic connectivity test. No microphone or company data.
export async function probe(tools=[]){
  try{
    const {url,headers}=await gateway.experimental_realtime('openai/gpt-realtime-mini').getServerWebSocketConfig();
    await new Promise(resolve=>{
      const ws=new WebSocket(url,{headers});
      const timer=setTimeout(()=>done('timeout'),18000);
      let ended=false;
      function done(state){if(ended)return;ended=true;clearTimeout(timer);console.log('OURY: socket '+state);ws.close();resolve();}
      ws.onopen=()=>ws.send(JSON.stringify({type:'session-update',config:{tools,instructions:'Pour ce test, réponds uniquement Bonjour, comment allez-vous aujourd’hui ? en français.',voice:'marin',outputModalities:['audio'],inputAudioTranscription:{model:'gpt-4o-mini-transcribe'},turnDetection:{type:'server-vad',silenceDurationMs:680}}}));
      let step=0;
      const audio=[];
      const send=event=>ws.send(JSON.stringify(event));
      ws.onmessage=e=>{
        if(ended)return;
        const v=JSON.parse(e.data);
        if(v.type==='session-updated'&&!step){
          step=1;
          send({type:'conversation-item-create',item:{type:'text-message',role:'user',text:'Bonjour'}});
          send({type:'response-create'});
        }
        if(v.type==='audio-delta'&&v.delta){
          if(step===2)return done('two audio turns OK');
          audio.push(v.delta);
        }
        if(v.type==='response-done'&&step===1&&audio.length){
          console.log('OURY: first audio OK');
          step=2;
          for(const data of audio)send({type:'input-audio-append',audio:data});
          send({type:'input-audio-append',audio:Buffer.alloc(48000).toString('base64')});
        }
        if(v.type==='error')done('error '+String(v.message).replace(/[A-Za-z0-9_.-]{20,}/g,'...').slice(0,120));};
      ws.onerror=e=>done('error '+String(e.message).slice(0,65));
      ws.onclose=()=>done('closed');
    });
  }catch(e){console.log('OURY: preflight',e.name,e.statusCode||'unavailable');}
}
