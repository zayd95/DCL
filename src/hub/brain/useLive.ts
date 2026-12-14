import {useRef,useState} from 'react';
import {rpc,supabase} from '../supabase';
import type {Preferences} from './oury';
import type {Phase} from './voice';

export type Link='off'|'connecting'|'online'|'fallback';
export function useLive(update:(phase:Phase,text:string)=>void,
  line:(role:'model'|'user',text:string)=>void, fallback:()=>void){
  const [link,setLink]=useState<Link>('off');
  const current=useRef<{stop:()=>void;interrupt:()=>void}|null>(null);
  const stop=()=>{current.current?.stop();setLink('off');};
  function start(prefs:Preferences,memory:import('./advisor').Memory){
    if(current.current)return;
    const controller=new AbortController();
    const {signal}=controller;
    let media:MediaStream|undefined;
    let call:ReturnType<typeof import('./live').connectLive>|undefined;
    const timer=setTimeout(()=>end(true),18000);
    function end(failed:boolean){
      if(signal.aborted)return;
      controller.abort();
      current.current=null;
      clearTimeout(timer);
      media?.getTracks().forEach(track=>track.stop());
      call?.close();
      update('idle','');
      setLink(failed?'fallback':'off');
      if(failed&&!document.hidden)fallback();
    }
    current.current={stop:()=>end(false),interrupt:()=>call?.interrupt()};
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
      const [stream,setup,mod]=await Promise.all([capture,ticket(),import('./live')]);
      if(signal.aborted)return;
      call=mod.connectLive({memory,stream,setup,prefs,read:rpc,line,end,
        update:(phase,text)=>{
          if(signal.aborted)return;
          clearTimeout(timer);
          setLink('online');
          update(phase,text);
        }});
    }
    void open().catch(()=>end(true));
  }
  return {link,start,stop,interrupt:()=>current.current?.interrupt()};
}
