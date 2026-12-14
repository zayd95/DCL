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

// Opt-in preview test using a fictional commercial. No production RPC.
export async function advisorProbe(brain,defaults){
  const {url,headers}=await gateway.experimental_realtime('openai/gpt-realtime-mini').getServerWebSocketConfig();
  await new Promise(resolve=>{
    const ws=new WebSocket(url,{headers});
    let ended=false,called=false,answer='',pending=false;
    const timer=setTimeout(()=>finish('timeout'),20000);
    const send=x=>ws.send(JSON.stringify(x));
    function finish(s){if(ended)return;ended=true;clearTimeout(timer);console.log('OURY advisor '+s);ws.close();resolve();}
    ws.onopen=()=>send({type:'session-update',config:{tools:brain.toolsForVoice,instructions:brain.liveInstructions(defaults),voice:'marin',outputModalities:['audio']}});
    ws.onmessage=async e=>{
      try{
        const v=JSON.parse(e.data);
        if(v.type==='error')return finish('provider error');
        if(v.type==='session-updated'){
          send({type:'conversation-item-create',item:{type:'text-message',role:'user',text:'Dis, le commercial Moussa Fall veut sortir cinquante cartons à crédit à quinze mille francs pièce. Sa dette commence à la sortie. Il met cent mille francs sur la table. Vérifie son compte et calcule combien il peut prendre sous son plafond et combien il faut rajouter pour les cinquante.'}});
          send({type:'response-create'});
        }
        if(v.type==='function-call-arguments-done'){
          const args=JSON.parse(v.arguments);
          console.log('OURY advisor tool '+v.name+' '+JSON.stringify(args).slice(0,220));
          const result=await brain.liveRead(v.name,args,async name=>{
            if(name!=='rep_snapshot')throw Error();
            return {accounts:[{id:'fixture',name:'Moussa Fall',ceiling:500000}],events:[],stock:[]};
          });
          called=called||/40 cartons/.test(result)&&/150\s000 F de plus/.test(result);
          pending=true;
          send({type:'conversation-item-create',item:{type:'function-call-output',callId:v.callId,name:v.name,output:JSON.stringify(result)}});
        }
        if(v.type==='audio-transcript-done')answer+=v.transcript;
        if(v.type==='response-done'){
          if(pending){pending=false;send({type:'response-create'});}
          else finish('simulation='+called+' reply='+answer.replace(/[\r\n]/g,' ').slice(0,370));
        }
      }catch{finish('error');}
    };
    ws.onerror=()=>finish('socket failure');
    ws.onclose=()=>finish('closed');
  });
}
