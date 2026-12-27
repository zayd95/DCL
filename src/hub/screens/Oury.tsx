import React, {useLayoutEffect,useRef,useState,useEffect} from 'react';
import {X,Mic,MicOff,SlidersHorizontal,MessageCircle,Check,ArrowUp} from 'lucide-react';
import {languages,type Preferences} from '../brain/oury';
import type {Phase} from '../brain/voice';
import './oury.css';

export function Oury({phase,caption,reply,busy,close,chat,toggle,prefs,change,advance,manual,setManual,link,eligible,directAudio,startFallback}:{
  phase:Phase;caption:string;reply:string;busy:boolean;
  close:()=>void;chat:()=>void;toggle:()=>void;advance:()=>void;manual:boolean;setManual:(value:boolean,browser:boolean)=>void;
  link:import('../brain/useLive').Link;eligible:boolean;directAudio:boolean;
  startFallback:()=>void;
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
  const live=link==='online'||link==='connecting';
  const ready=!live && (phase==='review'||(phase==='listening'&&!!caption));
  const status=link==='failed'?'Direct indisponible':ready?'Toucher pour envoyer':link==='connecting'?'Connexion…':busy||phase==='waiting'?'Un instant…':speaking?'Toucher pour interrompre':phase==='listening'?'Je t’écoute': 'Toucher pour parler';
  const toggleSettings=()=>{if(!idle) toggle();show(!settings);};
  return <dialog ref={modal} aria-label="Conversation avec OURY" className="oury" data-phase={phase}
    onCancel={e=>{e.preventDefault();if(settings)show(false);else close();}}>
    <div className="oury-wrap">
      <header>
        <button aria-label="Consulter la conversation" onClick={chat}><MessageCircle/></button>
        <strong>OURY{link==='online'?' · Direct':link==='fallback'?' · Secours':''}</strong>
        <button aria-label={settings?'Terminer les réglages':'Voix et personnalité'} onClick={toggleSettings}>{settings?<Check/>:<SlidersHorizontal/>}</button>
      </header>
      <main>
        <button className="oury-orb" disabled={busy} aria-label={ready?'Envoyer le message':speaking?'Interrompre et reprendre la parole':idle?'Parler à OURY':live?'Suspendre le direct':'Relancer le micro'} onClick={advance}>
          <span className="oury-light"><em/><i/><b/></span>
        </button>
        <section role="status">
          <div>{status}</div>
          <p key={phase}>{link==='connecting'?'Voix IA · OpenAI via Vercel':caption || (idle&&directAudio?'Voix IA · OpenAI via Vercel':!busy && reply ? reply.replace(/\*\*/g,''):'')}</p>
          {link==='failed' && <button className="oury-fallback" onClick={startFallback}>Utiliser la voix de l’appareil</button>}
        </section>
      </main>
      <footer>
        <button onClick={chat}><MessageCircle size={19}/>Écrire à OURY</button>
        <button disabled={busy} aria-label={ready?'Envoyer la transcription':speaking?'Reprendre la parole':idle?'Activer le micro':'Mettre en pause'}
          className={ready?'oury-send':''} onClick={ready||speaking?advance:toggle}>
          {ready?<ArrowUp/>:idle||speaking?<Mic/>:<MicOff/>}</button>
        <button aria-label="Quitter OURY" onClick={close}><X size={26}/></button>
      </footer>
      {settings && <article>
        <h2>Voix et personnalité</h2>
        <label>Envoi vocal<select value={manual?'manual':directAudio?'live':'auto'} onChange={e=>setManual(e.target.value==='manual',e.target.value==='auto')}>
          {eligible&&<option value="live">Conversation en direct</option>}
          <option value="auto">Automatique</option><option value="manual">Après relecture</option></select></label>
        <label>Langue<select value={prefs.lang} onChange={e=>change({...prefs,lang:e.target.value as Preferences['lang'],voice:''})}>
          {Object.entries(languages).map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>
        {!directAudio&&<><label>Voix<select value={prefs.voice} onChange={e=>change({...prefs,voice:e.target.value})}>
          <option value="">Automatique</option>
          {voices.map((v,i)=><option key={i} value={v.voiceURI}>{v.name}</option>)}</select></label>
        <label>Débit<select value={prefs.rate} onChange={e=>change({...prefs,rate:Number(e.target.value)})}>
          <option value={0.85}>Posé</option><option value={1}>Naturel</option><option value={1.15}>Rapide</option></select></label></>}
        <label>Réponses IA<select value={prefs.style} onChange={e=>change({...prefs,style:e.target.value as Preferences['style']})}>
          <option value="Bref">Directes</option><option value="Détaillé">Détaillées</option></select></label>
        {directAudio?<p>Ta voix et les réponses lues passent par OpenAI via Vercel. Prends ton temps : OURY attend la fin de ta phrase et tu peux te corriger. Rien n’est enregistré sans toucher l’écran. Tu peux l’interrompre en parlant. Wolof et pulaar expérimentaux. Si la connexion échoue, choisis la voix de l’appareil ou le clavier.</p>:<><p>Après relecture, vérifie la transcription puis touche la flèche pour l’envoyer. Touche le micro pour le message suivant.</p>
        <p>{!voices.length?'Aucune voix correspondante détectée. Essaie le clavier. ':''}Voix de synthèse et reconnaissance selon l’appareil. Wolof et pulaar expérimentaux.</p>
        <p>Dis « Retiens que… » pour garder une note sur cet appareil, « Mes notes » pour les écouter ou « Oublie la note 1 » pour la retirer.</p></>}
      </article>}
    </div>
  </dialog>;
}
