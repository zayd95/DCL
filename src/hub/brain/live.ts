import {Experimental_AbstractRealtimeSession as Session,type Experimental_RealtimeState as State} from 'ai';
import {gateway} from '@ai-sdk/gateway';
import {ecoute} from './ecoute';
import {spoken,type Phase} from './voice';

export function socketOptions(token:string){
  const model=gateway.experimental_realtime('openai/gpt-realtime-mini');
  const serialize=model.serializeClientEvent.bind(model);
  model.serializeClientEvent=event=>event.type==='session-update'?{...event,auth:token}:serialize(event);
  return {model,api:{websocket:'wss://'+window.location.host+'/api/oury'}};
}

/** Mots du métier, nombres et produits de l'entreprise : la transcription les reconnaît mieux. Jamais un nom de client. */
export function vocabulaire(produits:string[]=[]){
  const noms=[...new Set(produits.map(n=>n.replace(/\(.*?\)/g,' ').replace(/\d+([.,]\d+)? ?(kg|g|l|cl|ml|pi[eè]ces?|x)?\b/gi,' ').replace(/\s+/g,' ').trim()).filter(n=>n.length>2))];
  let liste='';
  for(const n of noms){if(liste.length+n.length>900)break;liste+=(liste?', ':'')+n;}
  return 'Dictée d’un grossiste de Dakar : français mêlé de wolof, pulaar et anglais. Facture, encaisse, vends, stock, créances, carton, sac, FCFA. '+
    (liste?`Produits : ${liste}. `:'')+
    // Aucune liste de noms : elle ferait entendre « Bah » pour « Barry »
    'Noms de clients sénégalais et guinéens : personnes, boutiques, restaurants, supermarchés, boucheries. '+
    'Jaayal, jox, ñaata, benn, ñaar, ñett, ñeent, juróom, fukk, téeméer, junni, sappo, noogay, teemedere, gertogal.';
}
/** La voix IA n'est qu'une oreille et une bouche : elle ne répond jamais d'elle-même, OURY décide ailleurs. */
export const CONFIG={
  instructions:'Tu es la voix d’OURY, à Dakar. Tu dis le texte donné, mot pour mot, dès le premier mot : jamais « d’accord », jamais « voici », aucune introduction ni commentaire. Voix chaleureuse et posée. Prononce les noms sénégalais et guinéens naturellement.',
  voice:'marin',outputModalities:['audio' as const],
  providerOptions:{audio:{input:{
    format:{type:'audio/pcm',rate:24000},noise_reduction:{type:'near_field'},
    transcription:{model:'gpt-4o-transcribe',prompt:vocabulaire()},
    turn_detection:{type:'server_vad',threshold:0.5,prefix_padding_ms:400,silence_duration_ms:1500,create_response:false,interrupt_response:true},
  }}},
};

export function connectLive(opts:{
  setup:string;stream:MediaStream;produits?:string[];
  update:(phase:Phase,text:string)=>void;
  /** Phrase entière, silences et hésitations compris */
  heard:(text:string)=>void;
  end:(failed:boolean,detail?:string)=>void;
}){
  let ended=false,started=false,talking=false,responding=false,last='',texte='';
  let idle:ReturnType<typeof setTimeout>;
  const timeout=setTimeout(()=>finish(false),280000);
  const reset=(ms=90000)=>{clearTimeout(idle);idle=setTimeout(()=>finish(false),ms);};
  const oreille=ecoute(phrase=>{
    if(ended)return;
    const cmd=phrase.toLowerCase().replace(/^(?:oury|ouri)[ ,]+/,'').replace(/[.?! ]+$/,'').trim();
    if(/^(?:stop|arrête|arrête le micro|fin de conversation|merci stop|stoppe|doy na)$/.test(cmd))return finish(false);
    if(last&&/^(?:répète|répète la réponse|redis|répétez)$/.test(cmd))return say(last);
    opts.update('waiting',phrase);
    opts.heard(phrase);
  },partiel=>{if(!ended)opts.update('listening',partiel);});
  function finish(failed:boolean){
    if(ended)return;
    ended=true;oreille.stop();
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
        opts.update(talking?'speaking':'listening',texte);
        reset(apres);
      }
    }
  }
  let apres=90000;
  const session=new Direct({
    ...socketOptions(opts.setup),startupTimeoutMs:12000,maxEvents:20,
    sessionConfig:{...CONFIG,providerOptions:{audio:{input:{...CONFIG.providerOptions.audio.input,transcription:{model:'gpt-4o-transcribe',prompt:vocabulaire(opts.produits)}}}}},
    onError:()=>queueMicrotask(()=>finish(true)),
    onEvent:e=>{
      if(ended)return;
      switch(e.type){
        case 'speech-started':texte='';oreille.debut(e.itemId);reset();opts.update('listening','');break;
        case 'speech-stopped':oreille.fin(e.itemId);reset();break;
        case 'input-transcription-completed':oreille.texte(e.itemId,e.transcript);break;
        case 'response-created':responding=true;break;
        case 'response-done':responding=false;if(!talking)opts.update('listening',texte);break;
      }
    }
  });
  opts.stream.getAudioTracks()[0]?.addEventListener('ended',()=>finish(true),{once:true});
  void session.connect().catch(()=>finish(true));
  void session.resumePlayback().catch(()=>finish(true));
  /** attente : micro coupé après ce silence, plus court quand une fiche est à l'écran */
  function say(text:string,attente=90000){
    if(ended)return;
    last=text;apres=attente;reset(attente+30000);
    const plein=spoken(text),court=plein.length>500?plein.slice(0,480).replace(/\s+\S*$/,'')+'. La suite est à l’écran.':plein;
    texte=text.replace(/\*\*/g,'');
    // La personne a repris la parole : on l'écoute, la réponse reste à l'écran
    if(oreille.parle())return opts.update('listening','');
    opts.update('speaking',texte);
    try{session.sendEvent({type:'response-create',options:{modalities:['audio'],instructions:CONFIG.instructions+`\nTon premier mot est « ${court.split(/\s+/)[0]} ». Dis ceci, dans sa langue, puis tais-toi :\n${court}`}});}
    catch{finish(true);}
  }
  return {
    say,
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
