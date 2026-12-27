import {useRef,useState} from 'react';
import {supabase} from '../supabase';
import {directAudioError, type Phase} from './voice';

export type Link='off'|'connecting'|'online'|'failed'|'fallback';
/** La voix en direct : une oreille et une bouche. Ce qui est entendu suit le même chemin qu'un message écrit. */
export function useLive(update:(phase:Phase,text:string)=>void,heard:(text:string)=>void,fallback:()=>void){
  const [link,setLink]=useState<Link>('off');
  const current=useRef<{stop:()=>void;interrupt:()=>void;say:(text:string,attente?:number)=>void}|null>(null);
  const stop=()=>{current.current?.stop();setLink('off');};
  function start(){
    if(current.current)return;
    const controller=new AbortController();
    const {signal}=controller;
    let media:MediaStream|undefined;
    let call:ReturnType<typeof import('./live').connectLive>|undefined;
    const timer=setTimeout(()=>end(true),18000);
    function end(failed:boolean, detail?:string){
      if(signal.aborted)return;
      controller.abort();
      current.current=null;
      clearTimeout(timer);
      media?.getTracks().forEach(track=>track.stop());
      call?.close();
      update('idle',failed ? (detail || directAudioError()) : '');
      setLink(failed?'failed':'off');
    }
    current.current={stop:()=>end(false),interrupt:()=>call?.interrupt(),say:(text,attente)=>call?.say(text,attente)};
    setLink('connecting');
    update('waiting','Connexion à OURY…');
    async function ticket(){
      const token=(await supabase.auth.getSession()).data.session?.access_token;
      if(!token)throw Error();
      return token;
    }
    async function open(){
      const capture=navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
        .then(stream=>{
          if(signal.aborted)stream.getTracks().forEach(track=>track.stop());
          else media=stream;
          return stream;
        });
      // Les noms du catalogue aident l'écoute ; sans eux, on écoute quand même
      const catalogue=Promise.race([
        Promise.resolve(supabase.from('products').select('name').eq('active',true).order('name').limit(200)).then(r=>((r.data??[]) as {name:string}[]).map(p=>p.name)),
        new Promise<string[]>(ok=>setTimeout(ok,2500,[])),
      ]).catch(()=>[] as string[]);
      const [stream,setup,mod,produits]=await Promise.all([capture,ticket(),import('./live'),catalogue]);
      if(signal.aborted)return;
      call=mod.connectLive({stream,setup,produits,heard:text=>{if(!signal.aborted)heard(text);},end,
        update:(phase,text)=>{
          if(signal.aborted)return;
          clearTimeout(timer);
          setLink('online');
          update(phase,text);
        }});
    }
    void open().catch(e=>end(true,directAudioError(e)));
  }
  const startFallback=()=>{
    if(link!=='failed'||current.current||document.hidden)return;
    setLink('fallback');
    fallback();
  };
  return {link,start,stop,startFallback,interrupt:()=>current.current?.interrupt(),say:(text:string,attente?:number)=>current.current?.say(text,attente)};
}
