import React, {useLayoutEffect,useRef,useState,useEffect} from 'react';
import {X,Mic,MicOff,SlidersHorizontal,MessageCircle,Check,AudioLines} from 'lucide-react';
import {languages,type Preferences} from '../brain/oury';
import type {Phase} from '../brain/voice';
import './oury.css';

export function Oury({phase,caption,reply,busy,close,chat,toggle,prefs,change,interrupt}:{
  phase:Phase;caption:string;reply:string;busy:boolean;
  close:()=>void;chat:()=>void;toggle:()=>void;interrupt:()=>void;
  prefs:Preferences;change:(p:Preferences)=>void;
}){
  const modal=useRef<HTMLDialogElement>(null);
  const [settings,show]=useState(false);
  const [voices,setVoices]=useState<SpeechSynthesisVoice[]>([]);
  useLayoutEffect(()=>{
    const d=modal.current!;
    const theme=document.querySelector('meta[name="theme-color"]');
    const before=theme?.getAttribute('content');
    theme?.setAttribute('content','#000000');
    d.showModal();
    return ()=>{d.close();if(before) theme?.setAttribute('content',before);};
  },[]);
  useEffect(()=>{
    const synth=window.speechSynthesis;
    if(!synth)return;
    const load=()=>setVoices(synth.getVoices().filter(v=>v.lang.split(/[-_]/)[0]===prefs.lang.split('-')[0]));
    load();synth.addEventListener('voiceschanged',load);
    return ()=>synth.removeEventListener('voiceschanged',load);
  },[prefs.lang]);
  const speaking=phase==='speaking', idle=phase==='idle';
  const status=busy?'Un instant…':speaking?'Toucher pour interrompre':phase==='listening'?'Je t’écoute': 'Toucher pour parler';
  const toggleSettings=()=>{if(!idle) toggle();show(!settings);};
  return <dialog ref={modal} aria-label="Conversation avec OURY" className="oury" data-phase={phase}
    onCancel={e=>{e.preventDefault();if(settings)show(false);else close();}}>
    <div className="oury-wrap">
      <header>
        <button aria-label="Consulter la conversation" onClick={chat}><MessageCircle/></button>
        <strong>OURY</strong>
        <button aria-label={settings?'Terminer les réglages':'Voix et personnalité'} onClick={toggleSettings}>{settings?<Check/>:<SlidersHorizontal/>}</button>
      </header>
      <main>
        <button className="oury-orb" disabled={busy} aria-label={speaking?'Interrompre et reprendre la parole':idle?'Parler à OURY':'Couper le micro'} onClick={speaking?interrupt:toggle}>
          <span/><i/><b/>
        </button>
        <section role="status">
          <div>{status}</div>
          <p key={phase}>{caption || (speaking?reply.replace(/\*\*/g,''):'')}</p>
        </section>
      </main>
      <footer>
        <button onClick={chat}><MessageCircle size={19}/>Écrire à OURY</button>
        <button disabled={busy} aria-label={idle?'Activer le micro':'Mettre en pause'} onClick={toggle}>{idle?<MicOff/>:speaking?<AudioLines/>:<Mic/>}</button>
        <button aria-label="Quitter OURY" onClick={close}><X size={26}/></button>
      </footer>
      {settings && <article>
        <h2>Voix et personnalité</h2>
        <label>Langue<select value={prefs.lang} onChange={e=>change({...prefs,lang:e.target.value as Preferences['lang'],voice:''})}>
          {Object.entries(languages).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
        <label>Voix<select value={prefs.voice} onChange={e=>change({...prefs,voice:e.target.value})}>
          <option value="">Automatique</option>
          {voices.map((v,i)=><option key={i} value={v.voiceURI}>{v.name}</option>)}</select></label>
        <label>Débit<select value={prefs.rate} onChange={e=>change({...prefs,rate:Number(e.target.value)})}>
          <option value={0.85}>Posé</option><option value={1}>Naturel</option><option value={1.15}>Rapide</option></select></label>
        <label>Réponses IA<select value={prefs.style} onChange={e=>change({...prefs,style:e.target.value as Preferences['style']})}>
          <option value="Bref">Directes</option><option value="Détaillé">Détaillées</option></select></label>
        <p>{!voices.length?'Aucune voix correspondante détectée. Essaie le clavier. ':''}Voix de synthèse et reconnaissance selon l’appareil. Wolof et pulaar expérimentaux.</p>
        <p>Dis « Retiens que… » pour garder une note sur cet appareil, « Mes notes » pour les écouter ou « Oublie la note 1 » pour la retirer.</p>
      </article>}
    </div>
  </dialog>;
}
