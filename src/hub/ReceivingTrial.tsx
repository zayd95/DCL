import React, {useEffect,useRef,useState} from 'react';
import { ArrowRight, Box, Check, ClipboardCheck, Plus, Trash2 } from 'lucide-react';
import { createReceivingTrial, fixturesForForm, type CountForm, type DepotStock, type Result } from './receivingTrialDb';
import './theme.css';

import {IntakeChat} from './IntakeChat';
import {type Draft,type DraftLine,emptyLine,checkDraft,receiptSchema} from './brain/intake';
const draftFor=(f:CountForm):Draft=>receiptSchema.parse({...f,lines:f.lines.map(l=>({...l,expected:String(l.expected),received:String(l.received),expiry:l.expiry??''}))});
const fmt=(n:number)=>new Intl.NumberFormat('fr-FR').format(n);
const signed=(n:number)=>n>0?'+'+fmt(n):n<0?'−'+fmt(-n):'0';
const depotName=(code:string)=>code==='ALM2'?'Almadies 2':code==='FOIRE'?'Foire':code;

const cssInput='w-full rounded-xl border border-border-default bg-surface-card h-11 px-3 text-[16px] focus:border-brand outline-none';
function Field({children,label}:{children:React.ReactNode;label:string}){
  return <label className="block min-w-0"><span className="block text-caption text-text-secondary mb-1 font-semibold">{label}</span>{children}</label>;
}
export default function ReceivingTrial(){
  const db=useRef<Awaited<ReturnType<typeof createReceivingTrial>> | undefined>(undefined);
  const inFlight=useRef(false);
  const [loaded,setLoaded]=useState(false),[count,setCount]=useState<Draft>(()=>draftFor(fixturesForForm[0]));
  const [records,setRecords]=useState<Result[]>([]),[stock,setStock]=useState<DepotStock[]>([]);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const [requested,requestDb]=useState(false);
  useEffect(()=>{
    if(!requested)return;
    let cancelled=false;
    let connection:Awaited<ReturnType<typeof createReceivingTrial>>|undefined;
    queueMicrotask(()=>{if(cancelled)return;void createReceivingTrial().then(c=>{connection=c;if(cancelled){void c.close();return;}db.current=c;setLoaded(true);})
      .catch(()=>{if(!cancelled)setError('La base isolée n’a pas démarré. Recharge la page pour réessayer.');});});
    return ()=>{cancelled=true;if(connection)void connection.close();};
  },[requested]);
  const [stage,show]=useState<'start'|'edit'|'review'|'done'>('start');
  const [details,setDetails]=useState(false),[reset,setReset]=useState(0);
  const data=checkDraft(count);
  const restart=()=>{show('start');setReset(x=>x+1);setMessage('');setError('');setDetails(false);};
  const prepare=(draft:Draft)=>{requestDb(true);later(draft);show(checkDraft(draft)?'review':'edit');setDetails(false);};
  async function pdf(){
    try{
     const {jsPDF}=await import('jspdf');const doc=new jsPDF();let y=24;
     const row=(text:string)=>{for(const part of doc.splitTextToSize(text,170)){if(y>275){doc.addPage();y=20;}doc.text(part,18,y);y+=8;}};
     doc.setFontSize(16);row('DEPOTEK / Réception fictive');doc.setFontSize(11);
     row(count.container+' / '+count.bl+' / '+depotName(count.depot));
     for(const l of count.lines)row(l.product+' / '+l.lot+' / DLC '+(l.expiry||'-')+' / '+l.received+' sur '+l.expected+' cartons');
     row('Cartons comptés : '+received+' / Ecart : '+(received-expected));
     doc.save('Essai-'+count.container+'.pdf');
    }catch{setError('PDF indisponible. Réessaie.');}
  }
  const expected=data?.lines.reduce((sum,l)=>sum+l.expected,0)??0;
  const received=data?.lines.reduce((sum,l)=>sum+l.received,0)??0;
  const later=(x:Partial<Draft>)=>{setCount(prev=>({...prev,...x}));setMessage('');setError('');};
  const line=(i:number,x:Partial<DraftLine>)=>later({lines:count.lines.map((l,k)=>k===i?{...l,...x}:l)});
  async function confirm(){
    if(stage!=="review"||!db.current||!data||inFlight.current)return;
    inFlight.current=true;setBusy(true);setError('');setMessage('');
    try{
      const r=await db.current.confirm(data);
      show("done");setRecords(prev=>[r,...prev.filter(x=>x.container!==r.container)]);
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
        <span className="text-caption text-text-secondary">Préversion · données temporaires</span>
      </div>
    </header>

    <IntakeChat sample={()=>draftFor(fixturesForForm[records.length%2])} prepare={prepare} active={stage!=='start'} reset={reset} hideStock={()=>setDetails(false)} stock={()=>setDetails(x=>!x)}>
      {stage!=='start'&&<form className="sheet" onSubmit={e=>{e.preventDefault();if(stage==='edit')show('review');else if(stage==='review')void confirm();}}>
        <fieldset disabled={busy}>
         <h2 className="font-semibold">{stage==='edit'?'Complète le comptage':stage==='done'?'Bon de réception':'À confirmer'}</h2>
         {stage==='edit'?<>
           <p className="text-sm my-3">Vérifie les lignes et la DLC de chaque lot reçu. Le stock reste inchangé.</p>
              <div className="grid sm:grid-cols-3 gap-3">
                <Field label="N° conteneur"><input className={cssInput} value={count.container} onChange={e=>later({container:e.target.value})}/></Field>
                <Field label="B/L (connaissement)"><input className={cssInput} value={count.bl} onChange={e=>later({bl:e.target.value})}/></Field>
                <Field label="Dépôt"><select className={cssInput} value={count.depot} onChange={e=>later({depot:e.target.value as Draft["depot"]})}><option value="">Choisir</option><option value="ALM2">Almadies 2</option><option value="FOIRE">Foire</option></select></Field>
              </div>
              {count.lines.map((l,i)=><section key={i} className="mt-4 pt-3 border-t border-border-default" aria-label={`Lot ${i+1}`}>
                <div className="flex items-center justify-between mb-2"><h2 className="font-semibold text-sm">Lot {i+1}</h2>{count.lines.length>1&&<button type="button" aria-label={`Retirer le lot ${i+1}`} onClick={()=>later({lines:count.lines.filter((_,k)=>k!==i)})}><Trash2 size={16}/></button>}</div>
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <Field label="Produit"><select className={cssInput} value={l.product} onChange={e=>line(i,{product:e.target.value as DraftLine["product"]})}><option value="">Choisir</option><option value="POU">Poulet témoin</option><option value="BOE">Bœuf témoin</option></select></Field>
                  <Field label="N° lot"><input className={cssInput} value={l.lot} onChange={e=>line(i,{lot:e.target.value})}/></Field>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <Field label="Cartons prévus"><input className={cssInput} inputMode="numeric" value={l.expected} onChange={e=>line(i,{expected:e.target.value})}/></Field>
                  <Field label="Cartons comptés"><input className={cssInput} inputMode="numeric" value={l.received} onChange={e=>line(i,{received:e.target.value})}/></Field>
                  <Field label="DLC"><input className={cssInput} type="date" value={l.expiry} onChange={e=>line(i,{expiry:e.target.value})}/></Field>
                </div>
              </section>)}
              {count.lines.length<40&&<button type="button" className="inline-flex items-center mt-3 gap-1 text-brand text-caption font-semibold" onClick={()=>later({lines:[...count.lines,emptyLine()]})}><Plus size={16}/> Ajouter un lot</button>}
         </>:<>
          <p className="text-sm mt-2">{depotName(count.depot)} · {count.container} · {count.bl}</p>
          {count.lines.map(l=><p key={l.product+l.lot} className="mt-3 text-sm"><b>{l.product==='POU'?'Poulet':'Bœuf'} · {l.received} sur {l.expected} cartons</b><br/>{l.lot} · DLC {l.expiry||'—'}</p>)}
         </>}
              {data&&<div className="grid grid-cols-3 bg-surface-subtle rounded-xl p-3 mt-4 gap-2" aria-label="Récapitulatif">
                <div><p className="text-caption text-text-secondary">Prévus</p><strong>{fmt(expected)}</strong></div>
                <div><p className="text-caption text-text-secondary">À entrer</p><strong>{fmt(received)}</strong></div>
                <div><p className="text-caption text-text-secondary">Écart</p><strong className={received===expected?'':'text-amber-800'}>{signed(received-expected)}</strong></div>
              </div>}

         {stage==='edit'&&!data&&<p className="text-sm mt-3">Vérifie le conteneur (4 lettres et 7 chiffres), le B/L, le dépôt et les lots. Indique les quantités en cartons entiers.</p>}
         {stage==='review'&&!loaded&&<p role="status">Ouverture du stock d’essai…</p>}
         {message&&<p role="status" className="mt-3 text-emerald-800">{message}</p>}
         <div className="pills">
           {stage==='done'?<>
             <button type="button" onClick={pdf}>Bon PDF</button>
             <button type="button" onClick={()=>setDetails(!details)}>Voir le stock</button>
             <button className="primary" type="button" onClick={restart}>Nouvelle réception</button>
           </>:<>
             <button className="primary" type="submit" disabled={!data||busy||(stage==='review'&&!loaded)}>{stage==='edit'?'Vérifier':busy?'Enregistrement…':'Confirmer la réception'}</button>
             {stage==='review'&&<button type="button" onClick={()=>show('edit')}>Modifier</button>}
             <button type="button" onClick={restart}>Annuler</button>
           </>}
         </div>
        </fieldset>
      </form>}
      {error&&<p role="alert">{error}</p>}
      {details&&<aside className="space-y-4">
          <section className="p-4 border border-border-default bg-surface-card rounded-2xl" aria-label="Stock des réceptions d’essai">
            <h2 className="font-semibold mb-3">Stock des réceptions d’essai</h2>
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
        </aside>}
    </IntakeChat>
  </main>;
}
