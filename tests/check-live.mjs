import WebSocket from 'ws';
import {gateway} from '@ai-sdk/gateway';
// Synthetic connectivity test. No microphone or company data.
export async function probe(){
  try{
    const {url,headers}=await gateway.experimental_realtime('openai/gpt-realtime-mini').getServerWebSocketConfig();
    await new Promise(resolve=>{
      const ws=new WebSocket(url,{headers});
      const timer=setTimeout(()=>done('timeout'),12000);
      let ended=false;
      function done(state){if(ended)return;ended=true;clearTimeout(timer);console.log('OURY: socket '+state);ws.close();resolve();}
      ws.onopen=()=>ws.send(JSON.stringify({type:'session-update',config:{voice:'marin',outputModalities:['audio'],inputAudioTranscription:{model:'gpt-4o-mini-transcribe'},turnDetection:{type:'server-vad',silenceDurationMs:680}}}));
      ws.onmessage=e=>{const v=JSON.parse(e.data);if(v.type==='session-updated')done(v.type);if(v.type==='error')done('error '+String(v.message).replace(/[A-Za-z0-9_.-]{20,}/g,'...').slice(0,120));};
      ws.onerror=e=>done('error '+String(e.message).slice(0,65));
      ws.onclose=()=>done('closed');
    });
  }catch(e){console.log('OURY: preflight',e.name,e.statusCode||'unavailable');}
}
