import {Experimental_AbstractRealtimeSession as Session, type Experimental_RealtimeState as State} from 'ai';
import {gateway} from '@ai-sdk/gateway';
import type {Preferences} from './oury';
import {liveInstructions,toolsForVoice,dealTool,liveRead} from './liveTools';
import type {Phase} from './voice';

export function socketOptions(token:string){
  const model=gateway.experimental_realtime('openai/gpt-realtime-mini');
  const serialize=model.serializeClientEvent.bind(model);
  model.serializeClientEvent=event=>event.type==='session-update'?{...event,auth:token}:serialize(event);
  return {model,api:{websocket:'wss://'+window.location.host+'/api/oury'}};
}

export function connectLive(opts:{
  memory:import('./advisor').Memory;setup:string;stream:MediaStream;prefs:Preferences;
  read:Parameters<typeof liveRead>[2];
  update:(phase:Phase,text:string)=>void;
  line:(role:'user'|'model',text:string)=>void;
  end:(failed:boolean)=>void;
}){
  let calculation='',turn=0;
  let ended=false,started=false,answer='',talking=false,responding=false;
  let idle:ReturnType<typeof setTimeout>;
  const timeout=setTimeout(()=>finish(false),280000);
  const reset=()=>{clearTimeout(idle);idle=setTimeout(()=>finish(false),90000);};
  function finish(failed:boolean){
    if(ended)return;
    ended=true;
    clearTimeout(timeout);clearTimeout(idle);
    opts.stream.getTracks().forEach(track=>track.stop());
    session.disconnect();
    opts.end(failed);
  }
  class Direct extends Session {
    protected setState<K extends keyof State>(key:K,value:State[K]){
      if(ended)return;
      if(key==='status'){
        if(value==='error'||value==='disconnected')queueMicrotask(()=>finish(true));
        if(value==='connected'&&!started){
          started=true;
          queueMicrotask(()=>{
            if(ended)return;
            try{
              this.startAudioCapture(opts.stream);
              opts.update('listening','');
              reset();
            }catch{finish(true);}
          });
        }
      }
      if(key==='isPlaying'){
        talking=!!value;
        opts.update(talking?'speaking':'listening',calculation||answer);
        reset();
      }
    }
  }
  const session=new Direct({
    ...socketOptions(opts.setup),startupTimeoutMs:12000,maxEvents:20,
    sessionConfig:{
      instructions:liveInstructions(opts.prefs),voice:'marin',outputModalities:['audio'],
      inputAudioTranscription:{model:'gpt-4o-mini-transcribe'},
      turnDetection:{type:'server-vad',silenceDurationMs:680,prefixPaddingMs:350},
      tools:toolsForVoice,
    },
    onToolCall:async({toolCall})=>{
      if(ended)return;
      const current=turn;
      const result=await liveRead(toolCall.toolName,toolCall.args,opts.read,{
        get:opts.memory.get,
        save:deal=>{if(!ended&&current===turn)opts.memory.save(deal);},
        clear:opts.memory.clear,
      });
      if(ended||current!==turn)return;
      if(toolCall.toolName===dealTool.name){
        calculation='Simulation · '+result;
        opts.line('model',calculation);
        opts.update('waiting',calculation);
      }
      return result;
    },
    onError:()=>queueMicrotask(()=>finish(true)),
    onEvent:e=>{
      if(ended)return;
      switch(e.type){
        case 'speech-started':turn++;calculation='';answer='';reset();opts.update('listening','');break;
        case 'speech-stopped':reset();opts.update('waiting','');break;
        case 'input-transcription-completed':
          if(e.transcript)opts.line('user',e.transcript);
          if(/^(?:(?:oury|ouri)[, ]+)?(?:stop|arrête le micro|fin de conversation|doy na)[.!? ]*$/i.test(e.transcript.trim()))finish(false);
          break;
        case 'response-created':responding=true;answer='';break;
        case 'audio-transcript-delta':answer+=e.delta;opts.update('speaking',calculation||answer);break;
        case 'audio-transcript-done':
          answer=e.transcript||answer;
          if(answer)opts.line('model',answer);
          break;
        case 'response-done':responding=false;if(!talking)opts.update('listening',calculation||answer);break;
      }
    }
  });
  opts.stream.getAudioTracks()[0]?.addEventListener('ended',()=>finish(true),{once:true});
  void session.connect().catch(()=>finish(true));
  void session.resumePlayback().catch(()=>finish(true));
  return {
    close:()=>finish(false),
    interrupt:()=>{
      if(ended)return;
      session.stopPlayback();
      try{if(responding)session.cancelResponse();}catch{/* already complete */}
      void session.resumePlayback().catch(()=>finish(true));
      opts.update('listening','');
    }
  };
}
