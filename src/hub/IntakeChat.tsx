import React,{useEffect,useRef,useState} from 'react';
import {ArrowUp,Camera,Mic,Square,PackageOpen,Boxes,ScanLine} from 'lucide-react';
import {blank,parseReceipt,receiptSchema,type Draft} from './brain/intake';
import {prepareFile} from './attach';
import './intake.css';

const ai=new URLSearchParams(location.search).get('reception-essai')==='ia';
type Progress=(s:string)=>void;
async function extract(body:Record<string,string>,progress:Progress,echo:Progress){
 const {supabase}=await import('./supabase');
 const token=(await supabase.auth.getSession()).data.session?.access_token;
 if(!token)throw Error('Ouvre Depotek avec ton compte Direction sur cette préversion pour activer l’IA.');
 const response=await fetch('/api/oury-intake',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(32000)});
 if(!response.ok||!response.body)throw Error(response.status===429?'Patiente une minute avant de réessayer.':'Lecture IA indisponible. Vérifie ton accès Direction.');
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
 let pending='';
 while(true){
  const {done,value}=await reader.read();if(done)break;
  pending+=value;
  const parts=pending.split('\n');pending=parts.pop()!;
  for(const part of parts){
    const event=JSON.parse(part);
    if(event.progress)progress(event.progress);
    if(event.transcript)echo(event.transcript);
    if(event.draft)return receiptSchema.parse(event.draft);
  }
 }
 throw Error('Lecture interrompue. Réessaie ou complète la fiche.');
}
async function barcode(file:File){
 const Detector=(window as any).BarcodeDetector;if(!Detector)return '';
 const bitmap=await createImageBitmap(file);
 try{
  const codes=await new Detector().detect(bitmap);
  return codes.length===1?String(codes[0].rawValue).trim().toUpperCase():'';
 }finally{bitmap.close();}
}
export function IntakeChat({sample,prepare,stock,children,active,reset}:{
 sample:()=>Draft;prepare:(d:Draft)=>void;stock:()=>void;children:React.ReactNode;active:boolean;reset:number
}){
 const [text,setText]=useState(''),[echo,setEcho]=useState(''),[error,setError]=useState('');
 const [progress,setProgress]=useState(''),[listening,setListening]=useState(false);
 const picker=useRef<HTMLInputElement>(null),stop=useRef<()=>void>(null),alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;stop.current?.()};},[]);
 useEffect(()=>{setEcho('');setError('');},[reset]);
 async function read(source:string|File|Blob){
  setError('');setProgress('Préparation de la réception…');
  try{
   if(typeof source==='string'){
    setEcho(source);
    if(/^(?:voir (?:le )?)?stock\s*\??$/i.test(source)){stock();setText('');return;}
    prepare(ai?await extract({text:source},setProgress,setEcho):parseReceipt(source));
   }else if(source instanceof File){
    setEcho(source.name);setProgress('Lecture du bon…');
    const f=await prepareFile(source);
    if(f.kind!=='image'&&f.kind!=='pdf')throw Error('Choisis une photo ou un PDF.');
    const code=f.kind==='image'?await barcode(source).catch(()=>''):'';
    let d:Draft;
    if(ai&&f.kind==='image')d=await extract({image:f.data},setProgress,setEcho);
    else{
      const {transcribe}=await import('./brain/reader');
      const raw=(await transcribe([{...f,name:'Bon'}],setProgress)).split('**Bon**').pop()!;
      if(raw.includes('Extrait tronqué'))throw Error('Document trop long. Envoie un seul bon.');
      d=parseReceipt(raw,true);
    }
    if(/^[A-Z]{4}\d{7}$/.test(code)){
      if(d.container&&d.container!==code)throw Error('Le code-barres et le numéro lu diffèrent. Vérifie le conteneur.');
      d.container=code;
    }
    prepare(d);
   }else{
    if(!source.size||source.size>2600000)throw Error('Enregistre une note courte et audible.');
    const data=await new Promise<string>((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(source)});
    prepare(await extract({audio:data},setProgress,t=>{setEcho(t);setText(t)}));
   }
   setText('');
  }catch(e){setError(e instanceof Error?e.message:'Lecture impossible. Réessaie.');}
  finally{setProgress('');}
 }
 async function mic(){
  if(listening){stop.current?.();return;}
  setError('');
  try{
    if(ai){
      setProgress('Ouverture du micro…');
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      const close=()=>stream.getTracks().forEach(t=>t.stop());
      if(!alive.current){close();return;}
      try{
        const recorder=new MediaRecorder(stream),chunks:Blob[]=[];
        recorder.ondataavailable=e=>chunks.push(e.data);
        const end=()=>{if(recorder.state!=='inactive')recorder.stop();close()};
        const timer=setTimeout(end,45000);
        recorder.onstop=()=>{clearTimeout(timer);close();stop.current=null;setListening(false);if(alive.current)void read(new Blob(chunks,{type:recorder.mimeType}))};
        stop.current=end;recorder.start();setListening(true);
      }catch(e){close();throw e}
    }else{
      const w=window as any,Speech=w.SpeechRecognition||w.webkitSpeechRecognition;
      if(!Speech)throw Error();
      const recognition=new Speech();recognition.lang='fr-FR';
      let phrase='';
      recognition.onresult=(e:any)=>{phrase=e.results[0][0].transcript};
      recognition.onerror=()=>{phrase='';setError('Je n’ai pas entendu. Réessaie ou utilise le clavier.')};
      recognition.onend=()=>{stop.current=null;setListening(false);if(alive.current&&phrase)void read(phrase)};
      stop.current=()=>recognition.stop();setListening(true);recognition.start();
    }
  }catch{setListening(false);stop.current=null;setError('Micro indisponible. Vérifie les autorisations ou utilise la dictée du clavier.');}
  finally{setProgress('')}
 }
 return <div className="intake">
  <div className="identity"><i/> OURY <small>{ai?'IA · Direction':'Essai local'}</small></div>
  {!active&&!progress&&<><h1>On décharge quoi aujourd’hui ?</h1>
   <p>Montre-moi le bon ou dicte le comptage. Je prépare la réception, tu confirmes.</p>
   <div className="pills">
    <button disabled={listening} onClick={()=>picker.current?.click()}><ScanLine/>Scanner un bon</button>
    <button disabled={listening} onClick={()=>{setError('');setEcho('100 cartons de poulet prévus, 98 comptés à Almadies 2.');prepare(sample())}}><PackageOpen/>Essayer un exemple</button>
    <button disabled={listening} onClick={stock}><Boxes/>Voir le stock</button>
   </div></>}
  {echo&&<div className="bubble">{echo}</div>}
  {progress&&<div className="reading" role="status">{progress}</div>}
  {children}
  <input hidden ref={picker} type="file" accept="image/*,application/pdf" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void read(f)}}/>
  {error&&<p role="alert">{error}</p>}
  {!active&&<><form className="compose" onSubmit={e=>{e.preventDefault();if(text.trim()&&!progress&&!listening)void read(text.trim())}}>
   <button type="button" disabled={!!progress||listening} aria-label="Joindre une photo ou un PDF" onClick={()=>picker.current?.click()}><Camera/></button>
   <input aria-label="Message à OURY" disabled={!!progress||listening} value={text} onChange={e=>setText(e.target.value)} placeholder={listening?'Je t’écoute…':'Écrire à OURY'}/>
   {text.trim()?<button disabled={!!progress} aria-label="Envoyer"><ArrowUp/></button>:<button type="button" disabled={!!progress} aria-label={listening?'Arrêter':'Dicter'} onClick={mic}>{listening?<Square/>:<Mic/>}</button>}
  </form><small>{ai?'Photos, texte et voix traités par IA · PDF lu localement':'Photo et PDF sur cet appareil · dictée du navigateur'}</small>
  <button className="manual" disabled={listening||!!progress} onClick={()=>{setEcho('');setError('');prepare(blank())}}>Saisie manuelle</button></>}
 </div>
}
