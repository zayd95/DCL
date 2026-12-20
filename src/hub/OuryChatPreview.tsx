import { useEffect,useRef,useState } from 'react';
import { ArrowUp, Boxes, FileSpreadsheet, Paperclip, RotateCcw, X } from 'lucide-react';
import { applyIntent,format,intentSchema,parseRows,type Line,type State } from './brain/chatPreview';
import './ouryChatPreview.css';

type Message={role:'user'|'oury'; text:string; label?:string; rows?:Line[]; title?:string};
const demo={name:'Inventaire fictif.csv',rows:parseRows([['Lot','Cartons'],['LOT-DEMO-A',7],['LOT-DEMO-B',5]])};
const init=():State=>({last:null,role:new URLSearchParams(location.search).get('profil')==='depot'?'depot':'direction'});
const welcome:Message={role:'oury',text:'Pose-moi une question, joins un inventaire ou parle-moi d’un versement. Tu n’as pas à choisir un mode.'};

async function read(file:File){
  if(!/\.(?:xlsx|csv)$/i.test(file.name)||file.size>2_000_000)throw Error('Choisis un Excel (.xlsx) ou un CSV de 2 Mo maximum.');
  const x=await import('xlsx');
  const csv=/\.csv$/i.test(file.name);
  const book=x.read(csv?(await file.text()).replace(/^\uFEFF/,''):await file.arrayBuffer(),{type:csv?'string':'array',raw:true,sheetRows:5002,cellHTML:false});
  const tabs=book.SheetNames.filter(n=>book.Sheets[n]?.['!ref']);
  if(tabs.length!==1)throw Error('Joins un seul onglet de test avec les colonnes Lot et Cartons.');
  const sheet=book.Sheets[tabs[0]];
  const bounds=x.utils.decode_range(sheet['!fullref']||sheet['!ref']!);
  if(bounds.e.r>=5001||bounds.e.c>=50)throw Error('Limite le fichier à 5 000 lignes et 50 colonnes.');
  const rows=parseRows(x.utils.sheet_to_json<unknown[]>(sheet,{header:1,defval:'',blankrows:false}));
  return {name:file.name.slice(0,120),rows};
}

export default function OuryChatPreview(){
  const [state,setState]=useState(init);
  const [messages,setMessages]=useState<Message[]>([welcome]);
  const [pending,setPending]=useState<State['file']>();
  const [text,setText]=useState('');
  const [busy,setBusy]=useState(false);
  const [reading,setReading]=useState(false);
  const [error,setError]=useState('');
  const [history,setHistory]=useState<{question:string;answer:string}[]>([]);
  const chooser=useRef<HTMLInputElement>(null), end=useRef<HTMLDivElement>(null), lock=useRef(false);
  useEffect(()=>{end.current?.scrollIntoView({block:'end'});},[messages,busy]);
  async function send(question=text,file=pending){
    if(lock.current||reading||(!question.trim()&&!file))return;
    const q=question.trim()||'Que contient cette pièce jointe ?';
    const next={...state,file:file??state.file};
    lock.current=true;setBusy(true);setError('');
    try{
      const res=await fetch('/api/oury-chat-preview',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({text:q,file:!!next.file,attached:!!file,last:state.last,draft:!!state.draft,history}),
        signal:AbortSignal.timeout(16000)});
      if(!res.ok)throw Error(res.status===429?'Trop de demandes. Réessaie dans un instant.':'Le modèle de l’essai est indisponible. Réessaie sans ressaisir ton message.');
      const intent=intentSchema.parse(await res.json());
      const result=applyIntent(next,intent,q);
      setState(result.next);setText('');setPending(undefined);
      if(intent.source==='discussion')setHistory(h=>[...h,{question:q,answer:result.reply}].slice(-3));
      setMessages(m=>[...m,{role:'user',text:q,label:file?'Pièce jointe · '+file.name:undefined},
        {role:'oury',text:result.reply,label:result.label,rows:result.lines,title:result.title}]);
    }catch(e){setError(e instanceof Error && !('issues' in e)?e.message:'La réponse n’a pas pu être vérifiée. Réessaie.');}
    finally{setBusy(false);lock.current=false;}
  }
  return <div className="chat-preview">
    <header><div className="cp-brand"><i aria-hidden="true"/> OURY <small>Préversion privée</small></div>
    <button type="button" aria-label="Nouvelle conversation" title="Nouvelle conversation" disabled={busy||reading} onClick={()=>{setMessages([welcome]);setState(init());setText('');setPending(undefined);setHistory([]);setError('');}}><RotateCcw size={19}/></button></header>
    <main>
      <div className="cp-intro"><div className="cp-label">DEPOTEK · DONNÉES FICTIVES</div><h1>On en parle ?</h1><p>Essai {state.role==='direction'?'direction':'dépôt'}. Ne joins aucune donnée réelle.</p></div>
      <div className="cp-thread" aria-label="Conversation" aria-live="polite">
      {messages.map((m,i)=><article key={i} className={m.role}>
        {m.label&&<div className="cp-source">{m.label}</div>}
        <p>{m.text}</p>
        {m.rows&&<table aria-label={m.title||'Cartons par lot'}><thead><tr><th>Lot</th><th>Cartons</th></tr></thead><tbody>{m.rows.map(r=><tr key={r.lot}><td>{r.lot}</td><td>{format(r.cartons)}</td></tr>)}</tbody></table>}
      </article>)}
      {messages.length===1&&!busy&&<div className="cp-starters">
        <button disabled={reading} onClick={()=>{setPending(demo);setText('Que contient cette pièce jointe ?');}}><FileSpreadsheet size={17}/> Joindre un fichier fictif</button>
        <button disabled={reading} onClick={()=>void send('Combien de cartons sont disponibles à Almadies 2 ?')}><Boxes size={17}/> Stock à Almadies 2</button>
      </div>}
      {busy&&<p className="cp-loading" role="status">OURY réfléchit…</p>}<div ref={end}/>
      </div>
    </main>
    <footer>
      <form onSubmit={e=>{e.preventDefault();void send();}}>
      {error&&<p className="cp-error" role="alert">{error}</p>}
      {pending&&<div className="cp-attachment"><FileSpreadsheet size={17}/><span>{pending.name}</span><button type="button" aria-label="Retirer le fichier" disabled={busy} onClick={()=>setPending(undefined)}><X size={16}/></button></div>}
      <div className="cp-composer">
        <input ref={chooser} type="file" accept=".csv,.xlsx" hidden onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setReading(true);setError('');try{setPending(await read(f));}catch(err){setError(err instanceof Error?err.message:'Fichier illisible.');}finally{setReading(false);}}}/>
        <button type="button" aria-label="Joindre un fichier" disabled={busy||reading} onClick={()=>chooser.current?.click()}><Paperclip size={21}/></button>
        <textarea aria-label="Message à OURY" placeholder={reading?'Lecture du fichier…':'Écrire à OURY…'} value={text} maxLength={700} rows={1} disabled={busy} onChange={e=>setText(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&window.matchMedia('(pointer:fine)').matches){e.preventDefault();void send();}}}/>
        <button type="submit" aria-label="Envoyer" disabled={busy||reading||(!text.trim()&&!pending)}><ArrowUp size={21}/></button>
      </div>
      </form>
    </footer>
  </div>;
}
