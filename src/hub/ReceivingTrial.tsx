import React, {useEffect,useRef,useState} from 'react';
import { ArrowRight, Box, Check, ClipboardCheck, Plus, Trash2 } from 'lucide-react';
import { createReceivingTrial, fixturesForForm, type CountForm, type DepotStock, type Result } from './receivingTrialDb';
import './theme.css';

type DraftLine={product:string;lot:string;expected:string;received:string;expiry:string};
type Draft={container:string;bl:string;depot:string;lines:DraftLine[]};
const draftFor=(f:CountForm):Draft=>({...f,lines:f.lines.map(l=>({...l,expected:String(l.expected),received:String(l.received),expiry:l.expiry??''}))});
const emptyLine=():DraftLine=>({product:'POU',lot:'',expected:'',received:'',expiry:''});
const fmt=(n:number)=>new Intl.NumberFormat('fr-FR').format(n);
const signed=(n:number)=>n>0?'+'+fmt(n):n<0?'−'+fmt(-n):'0';
const depotName=(code:string)=>code==='ALM2'?'Almadies 2':code==='FOIRE'?'Foire':code;
const num=(s:string)=>/^\d+$/.test(s.trim())&&Number(s)<=1000000;
const cssInput='w-full rounded-xl border border-border-default bg-surface-card h-11 px-3 text-[16px] focus:border-brand outline-none';
function Field({children,label}:{children:React.ReactNode;label:string}){
  return <label className="block min-w-0"><span className="block text-caption text-text-secondary mb-1 font-semibold">{label}</span>{children}</label>;
}
function toForm(form:Draft):CountForm|null{
  if(!form.container.trim()||!form.bl.trim()||!form.depot||!form.lines.length||
    form.lines.some(x=>!x.product||!x.lot.trim()||!num(x.expected)||!num(x.received)||(Number(x.received)>0&&!x.expiry)))return null;
  return {...form,lines:form.lines.map(l=>({...l,expected:Number(l.expected),received:Number(l.received),expiry:l.expiry||null}))};
}
export default function ReceivingTrial(){
  const db=useRef<Awaited<ReturnType<typeof createReceivingTrial>> | undefined>(undefined);
  const inFlight=useRef(false);
  const [loaded,setLoaded]=useState(false),[count,setCount]=useState<Draft>(()=>draftFor(fixturesForForm[0]));
  const [records,setRecords]=useState<Result[]>([]),[stock,setStock]=useState<DepotStock[]>([]);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  useEffect(()=>{
    let cancelled=false;
    let connection:Awaited<ReturnType<typeof createReceivingTrial>>|undefined;
    queueMicrotask(()=>{if(cancelled)return;void createReceivingTrial().then(c=>{connection=c;if(cancelled){void c.close();return;}db.current=c;setLoaded(true);})
      .catch(()=>{if(!cancelled)setError('La base isolée n’a pas démarré. Recharge la page pour réessayer.');});});
    return ()=>{cancelled=true;if(connection)void connection.close();};
  },[]);
  const data=toForm(count);
  const expected=data?.lines.reduce((sum,l)=>sum+l.expected,0)??0;
  const received=data?.lines.reduce((sum,l)=>sum+l.received,0)??0;
  const later=(x:Partial<Draft>)=>{setCount(prev=>({...prev,...x}));setMessage('');setError('');};
  const line=(i:number,x:Partial<DraftLine>)=>later({lines:count.lines.map((l,k)=>k===i?{...l,...x}:l)});
  async function confirm(){
    if(!db.current||!data||inFlight.current)return;
    inFlight.current=true;setBusy(true);setError('');setMessage('');
    try{
      const r=await db.current.confirm(data);
      setRecords(prev=>[r,...prev.filter(x=>x.container!==r.container)]);
      setMessage(r.duplicate?'Déjà réceptionné. Aucun carton ajouté.':`Réception enregistrée. ${fmt(r.received)} cartons ajoutés au stock.`);
      try{setStock(await db.current.stock());}
      catch{setError('La réception a été enregistrée, mais le stock n’a pas pu être relu.');}
    }catch(e){setError(e instanceof Error?e.message:'Réception impossible.');}
    finally{inFlight.current=false;setBusy(false);}
  }
  return <main className="min-h-dvh bg-surface-subtle text-text-primary">
    <header className="border-b border-border-default bg-surface-card">
      <div className="mx-auto max-w-5xl px-5 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 font-bold tracking-tight"><Box size={19}/> Depotek</div>
        <span className="text-caption text-text-secondary">Préversion privée · données fictives</span>
      </div>
    </header>
    <div className="mx-auto max-w-5xl px-4 md:px-5 pt-5 pb-10">
      <div className="mb-4">
        <p className="text-caption font-semibold text-text-secondary">Opérations / Réception</p>
        <h1 className="text-2xl font-bold tracking-tight">Réception conteneur</h1>
      </div>
      <div className="grid md:grid-cols-[minmax(0,1fr)_280px] gap-4">
        <div>
          <form onSubmit={e=>{e.preventDefault();void confirm();}} className="rounded-2xl border border-border-default bg-surface-card p-4">
            <fieldset disabled={busy}>
              {(!loaded&&!error)&&<p role="status" className="text-caption pb-2 text-text-secondary">Ouverture de la base d’essai…</p>}
              <div className="flex flex-wrap gap-2 mb-4">
                {fixturesForForm.map((f,i)=><button key={f.container} type="button" className="rounded-full border border-border-default px-3 py-1.5 text-caption" onClick={()=>later(draftFor(f))}>Exemple {i+1} · {depotName(f.depot)}</button>)}
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <Field label="N° conteneur"><input className={cssInput} value={count.container} onChange={e=>later({container:e.target.value})}/></Field>
                <Field label="B/L (connaissement)"><input className={cssInput} value={count.bl} onChange={e=>later({bl:e.target.value})}/></Field>
                <Field label="Dépôt"><select className={cssInput} value={count.depot} onChange={e=>later({depot:e.target.value})}><option value="ALM2">Almadies 2</option><option value="FOIRE">Foire</option></select></Field>
              </div>
              {count.lines.map((l,i)=><section key={i} className="mt-4 pt-3 border-t border-border-default" aria-label={`Lot ${i+1}`}>
                <div className="flex items-center justify-between mb-2"><h2 className="font-semibold text-sm">Lot {i+1}</h2>{count.lines.length>1&&<button type="button" aria-label={`Retirer le lot ${i+1}`} onClick={()=>later({lines:count.lines.filter((_,k)=>k!==i)})}><Trash2 size={16}/></button>}</div>
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <Field label="Produit"><select className={cssInput} value={l.product} onChange={e=>line(i,{product:e.target.value})}><option value="POU">Poulet témoin</option><option value="BOE">Bœuf témoin</option></select></Field>
                  <Field label="N° lot"><input className={cssInput} value={l.lot} onChange={e=>line(i,{lot:e.target.value})}/></Field>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <Field label="Cartons prévus"><input className={cssInput} inputMode="numeric" value={l.expected} onChange={e=>line(i,{expected:e.target.value})}/></Field>
                  <Field label="Cartons comptés"><input className={cssInput} inputMode="numeric" value={l.received} onChange={e=>line(i,{received:e.target.value})}/></Field>
                  <Field label="DLC"><input className={cssInput} type="date" value={l.expiry} onChange={e=>line(i,{expiry:e.target.value})}/></Field>
                </div>
              </section>)}
              {count.lines.length<40&&<button type="button" className="inline-flex items-center mt-3 gap-1 text-brand text-caption font-semibold" onClick={()=>later({lines:[...count.lines,emptyLine()]})}><Plus size={16}/> Ajouter un lot</button>}
              {data&&<div className="grid grid-cols-3 bg-surface-subtle rounded-xl p-3 mt-4 gap-2" aria-label="Récapitulatif">
                <div><p className="text-caption text-text-secondary">Prévus</p><strong>{fmt(expected)}</strong></div>
                <div><p className="text-caption text-text-secondary">À entrer</p><strong>{fmt(received)}</strong></div>
                <div><p className="text-caption text-text-secondary">Écart</p><strong className={received===expected?'':'text-amber-800'}>{signed(received-expected)}</strong></div>
              </div>}
              <button type="submit" disabled={!data||!loaded||busy} className="mt-4 w-full flex items-center gap-2 justify-center rounded-xl bg-brand text-white font-semibold px-4 py-2.5 disabled:opacity-50"><ClipboardCheck size={18}/> {busy?'Enregistrement…':'Confirmer la réception'}</button>
              {message&&<p role="status" className="mt-3 flex gap-2 items-start text-emerald-800 text-sm"><Check size={16} className="shrink-0 mt-0.5"/>{message}</p>}
              {error&&<p role="alert" className="mt-3 text-red-800 text-sm">{error}</p>}
            </fieldset>
          </form>
        </div>
        <aside className="space-y-4">
          <section className="p-4 border border-border-default bg-surface-card rounded-2xl" aria-label="Stock d’essai">
            <h2 className="font-semibold mb-3">Stock d’essai</h2>
            {['ALM2','FOIRE'].map(code=><div key={code} className="flex items-center justify-between py-1 text-sm"><span>{depotName(code)}</span><strong>{fmt(stock.find(s=>s.depot_code===code)?.qty??0)} cartons</strong></div>)}
          </section>
          <section className="p-4 border border-border-default bg-surface-card rounded-2xl" aria-label="Réceptions enregistrées">
            <h2 className="font-semibold mb-3">Réceptions enregistrées</h2>
            {!records.length&&<p className="text-caption text-text-secondary">Aucune réception.</p>}
            {records.map(r=><div key={r.container} className="border-t border-border-default py-2 text-sm">
              <p className="font-semibold">{r.container}</p>
              <p className="text-caption text-text-secondary">{r.bl} · {depotName(r.depot)}</p>
              <p className="flex items-center gap-1">{r.expected} <ArrowRight size={13}/> {r.received} cartons · écart {signed(r.difference)}</p>
              {r.lines.map(l=><p key={l.product+'|'+l.lot} className="text-caption text-text-secondary">{l.lot} : {l.received} / {l.expected}</p>)}
            </div>)}
          </section>
        </aside>
      </div>
    </div>
  </main>;
}
