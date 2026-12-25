import {alarmStart,downloadAlarm} from '../brain/reminderCalendar';
import { accountEnabled, useBusinessMemory } from './useBusinessMemory';
import { bindReminder, memoryCommand, matching, describe } from '../brain/businessMemory';
import { DirectionReview } from './DirectionReview';
import { privateStorage } from '../brain/privateStorage';
import {DeliveryReview} from './DeliveryReview';
import {readDelivery, readingSummary, deliveryIntent, type Reading} from '../brain/delivery';
import {pdfRequest, registeredInvoice} from '../brain/registeredInvoice';
import type {Knowledge, Discussion} from '../brain/discussion';
import {useUnderstanding} from './useUnderstanding';
import {useRepDesk} from './useRepDesk';
import type {RepAnswer} from '../brain/repDesk';
import {negotiation} from '../brain/negotiation';
import {useWork} from './useWork';
import {norm,missing,titles,type Feedback,type Work} from '../brain/work';
import {continuity,countCorrection,countInput} from '../brain/continuity';
import { OuryStart } from './OuryStart';
import { StockLab, type Job } from '../StockLab';
import { stockQuestion, periodOf } from '../brain/stockQuestion';
import { readSheet } from '../brain/studyFiles';
import { fileStock } from '../brain/inventory';
import type { Source } from '../brain/stockStudy';
import {scenarioMemory,offer,revision} from '../brain/advisor';
import {useLive} from '../brain/useLive';
import { emptyConversation, focusedTurn, recordConversation, replyForTurn, type Location } from '../brain/conversation';
import { Oury } from './Oury';
import { address, briefing, notebook, personality, preferences, priorityRequest, type Preferences } from '../brain/oury';
import { VoiceSession, spoken, type Phase } from '../brain/voice';
import { shiftRequest, shiftReply, followUp, countStep } from '../brain/shift';
import { operation, operationReply } from '../brain/operations';
import { internalRequest, internalReply } from '../brain/internal';
import { asksTrade, tradeFiles, tradeGuide } from '../brain/trade';
import { inspectFiles } from '../brain/documents';
import { runAgents } from '../brain/agents';
import { understand, guidance, explainError, localRead, refersToFile, bilingual } from '../brain/language';
import React, { useEffect, useRef, useState } from 'react';
import { Sheet, Mic, ArrowUp, Check, X, Paperclip, Copy, Volume2, RotateCcw, Square } from 'lucide-react';
import { Document } from '../icons';
import { supabase, rpc, type Profile, canSeeFinance } from '../supabase';
import { prepareFile, MAX_TOTAL, type Attachment } from '../attach';
import { useDocPicker } from '../ui';
import { commercialReply, salesQuestion } from '../pilot/commercial';
import { asksAudit, audit, compareFiles } from '../pilot/chatControl';
import { cx as cn } from '../cx';

type FileMeta = Pick<Attachment, 'name' | 'kind' | 'preview'>;
type Msg = Knowledge & { memoryList?:boolean; alarm?:{due:string;text:string}; clientSubject?:{id:string;name:string}; edition?:string; briefHistory?:import('../brain/brief').Brief[]; reminder?:string; reading?:Reading; documentExchange?:Discussion; documentTurn?:boolean; invoiceNumber?:string; source?:'file'|'stock'; study?:Job; rep?:RepAnswer; work?:Work;  privateCheck?: boolean; role: 'user' | 'model'; text: string; files?: FileMeta[]; action?: { id: string; summary: string; state?: 'done' } };

export function Assistant({ profile, startVoice, direct=false, active=true, onExit, previewDocuments=false }: {
  profile: Profile; startVoice?:React.MutableRefObject<(()=>void)|null>;
  direct?:boolean; active?:boolean; onExit?:()=>void; previewDocuments?:boolean;
}) {
  const desk=useWork(profile,active);
  const finance = canSeeFinance(profile.role);
  const persistent=__RECEPTION_PREVIEW__||accountEnabled;
  const journal=useBusinessMemory(desk.scope,persistent&&!!profile.direction&&finance,active,profile.id);
  const reps=useRepDesk(profile,desk.scope,active);
  const offers=React.useMemo(()=>negotiation(desk.scope),[desk.scope]);
  const saved=React.useMemo(()=>continuity(desk.scope),[desk.scope]);
  const memory=React.useMemo(()=>scenarioMemory(desk.scope,privateStorage,7*86400000),[desk.scope,reps.version]);
  const prefsKey = 'oury.preferences.' + profile.id;
  const [panel,showPanel] = useState(direct);
  const [prefs,setPrefs] = useState(()=> {
    try { return preferences(localStorage.getItem(prefsKey)); } catch { return preferences(null); }
  });
  const [manual,setManual]=useState(()=>{
    try{return localStorage.getItem(prefsKey+'.manual')==='true';}catch{return false;}
  });
  const prefsRef=useRef(prefs);
  const updatePrefs=(next:Preferences)=>{
    prefsRef.current=next;
    setPrefs(next);
    if(voice.current) voice.current.prefs=next;
    try { localStorage.setItem(prefsKey, JSON.stringify(next)); } catch { setCaption('Réglages temporaires.'); }
  };
  const priorities = useRef<string[]>([]);
  const STORAGE_KEY = 'depotek.assistant.history.'+desk.scope;
  const [landing,showHome]=useState(true);
  const sheet=useRef<Source | undefined>(undefined);
  const [reading,setReading]=useState<Reading>();
  const [reviewReading,setReviewReading]=useState<Reading>();
  const [issue,setIssue]=useState('');
  const page=useRef<HTMLDivElement>(null);
  const home=()=>{showHome(true);setIssue('');page.current?.scrollTo(0,0);};
  const showThread=()=>{showHome(false);setIssue('');requestAnimationFrame(()=>endRef.current?.scrollIntoView());};
  const [messages, setMessages] = useState<Msg[]>(() => {
    try { return JSON.parse(privateStorage().getItem(STORAGE_KEY) || '[]'); } catch { return []; }
  });
  const [input, setInput] = useState('');
  const [partial,showPartial]=useState('');
  const [interpreting,echo]=useState('');
  const [stage, setStage] = useState('');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [caption, setCaption] = useState('');
  const listening = phase !== 'idle';
  const voice = useRef<VoiceSession | null>(null);
  const turn = useRef<(s:string)=>void>(()=>{});

  const context = useRef<{focus?:'caisse'|'depot';sale?:string}>({});
  const conversation = useRef(emptyConversation());
  useEffect(()=>{conversation.current=saved.topic.get()??emptyConversation();},[saved]);
  const remember=(value:ReturnType<typeof emptyConversation>)=>{
    conversation.current=value;
    saved.topic.put(value);
  };
  const [classic,setClassic]=useState(()=>{
    try{return localStorage.getItem(prefsKey+'.classic')==='true';}catch{return false;}
  });
  const directAudio=!!profile.direction && !manual && !classic && !sheet.current && !reading;
  const understandTurn=useUnderstanding(profile,desk,reps,messages,prefs,sheet);
  const live=useLive((next,text)=>{setPhase(next);setCaption(text);},
    (role,text)=>{showThread();setMessages(prev=>[...prev,{role,text,privateCheck:true}]);},
    ()=>voice.current?.start(),
    async (text,valid,general)=>{
      const command=persistent&&memoryCommand(address(text));
      if(command&&valid()){
        const answer=await journal.run(bindReminder(command,messages.at(-1)?.clientSubject?.name));
        if(!valid())return '';
        showThread();
        setMessages(prev=>[...prev,{role:'model',text:answer,privateCheck:true}]);
        return answer;
      }
      const inferred=await understandTurn(text,valid,true,undefined,general);
      if(!valid())return '';
      if(inferred){
        showThread();
        setMessages(prev=>[...prev,{role:'model',...inferred,privateCheck:true}]);
        return inferred.text;
      }
      if(general)return 'Je n’ai pas pu vérifier la réponse. Ne modifie aucun dossier.';
      if(reps.matches(text)&&(!desk.focused()||/commercial/i.test(text))){
        const rep=await reps.turn(text,valid);
        if(!valid())return '';
        if(rep.plan)desk.pause();
        showThread();
        setMessages(prev=>[...prev,{role:'model',text:rep.text,rep,privateCheck:true}]);
        return rep.text;
      }
      const result=desk.turn(text);
      if(!result)return '';
      showThread();
      setMessages(prev=>[...prev,{role:'model',...result,privateCheck:true}]);
      return result.text;
    });
  const stop = () => {
    live.stop();
    priorities.current=[];
    voice.current?.stop();
    context.current = {};
  };
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const [copied, setCopied] = useState<number | null>(null);
  // Pièces jointes : préparées tout de suite (photo réduite, Excel → tableau), envoyées avec le message
  useEffect(()=>{
    if(!finance)return;
    const issued=(event:Event)=>{
      const data=(event as CustomEvent).detail;
      if(data?.scope!==desk.scope || !/^FAC-\d{4}-\d{5}$/.test(data?.number))return;
      showThread();
      setMessages(m=>[...m,{role:'model',text:'Depotek · Facture '+data.number,privateCheck:true,invoiceNumber:data.number}]);
    };
    window.addEventListener('oury:invoice',issued);
    return ()=>window.removeEventListener('oury:invoice',issued);
  },[finance,desk.scope]);
  const [pending, setPending] = useState<Attachment[]>([]);
  const [preparing, setPreparing] = useState(0);
  // Contenu des fichiers déjà envoyés (en mémoire seulement) : l'assistant peut répondre aux questions de suite
  const sentFiles = useRef<Map<number, Attachment[]>>(new Map());
  const addFile = async (file: File) => {
    setIssue('');setPreparing((n) => n + 1);
    try {
      const a = await prepareFile(file);
      if(a.kind==='table') {
        try { a.inventory = await readSheet(file); }
        catch(err){ a.inventoryError=err instanceof Error?err.message:'Lecture impossible.'; }
      }
      setPending((p) => {
        const total = p.reduce((s, x) => s + x.size, 0) + a.size;
        if (total > MAX_TOTAL) {
          queueMicrotask(()=>setIssue('Limite de 16 Mo par message. Joins les fichiers en deux fois.'));
          return p;
        }
        return [...p, a];
      });
      inputRef.current?.focus();
    } catch (e) {
      showThread();
      setMessages((m) => [...m, { role: 'model', privateCheck:true, text: `⚠️ ${explainError(e)}` }]);
    } finally {
      setPreparing((n) => n - 1);
    }
  };
  // iOS Files may grey out cloud documents when the provider cannot report
  // their type before download. Validate after selection in prepareFile.
  const picker = useDocPicker((f) => void addFile(f), { multiple: true, unrestrictedPicker: true });

  useEffect(() => {
    try { privateStorage().setItem(STORAGE_KEY, JSON.stringify(messages.filter(m=>!m.privateCheck).slice(-40).map((m) => (m.files ? { ...m, files: m.files.map(({ name, kind }) => ({ name, kind })) } : m)))); } catch { /* stockage indisponible */ }
    if (messages.at(-1)?.edition) page.current?.querySelector('[data-edition]')?.scrollIntoView({block:'start'});
    else if (messages.length) endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const call = async (body: Record<string, unknown>) => {
    // Scanned PDFs may take longer than text requests.
    const { data, error } = await supabase.functions.invoke('assistant', { body, timeout: 100000 }).catch(() => ({
      data: null,
      error: new Error("L'assistant met trop de temps à répondre. Réessayez dans un instant."),
    }));
    if (error) {
      // Message d'erreur renvoyé par la fonction si disponible
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ctx = (error as any).context;
      let detail = /fetch|abort|timeout|send a request/i.test(error.message)
        ? "L'assistant met trop de temps à répondre. Réessayez dans un instant."
        : error.message;
      try { detail = (await ctx?.json())?.error ?? detail; } catch { /* corps non JSON */ }
      throw new Error(detail);
    }
    return data as { reply: string; pending_action?: { id: string; summary: string } };
  };

  const byDepot = async (reference:string):Promise<Location[]> => {
    const {data,error}=await supabase.from('v_stock_lots')
      .select('lot_id,depot_code,quantity,unit_type').eq('lot_number',reference)
      .is('owner_client_id',null).gt('quantity',0).order('depot_code').limit(31);
    if(error||!data)throw Error('Détail par dépôt indisponible.');
    return data as Location[];
  };
  const send = async (text: string, files = pending, byVoice = false, shortcut = false, advice = false) => {
    if (!byVoice && voice.current && voice.current.phase !== 'idle') stop();
    const localDocument=previewDocuments && files.length>0 && !(files.length===1 && files[0].inventory);
    const original = (byVoice ? text.trim().replace(/[.?!]+$/, '') : text.trim()) || (localDocument ? 'Lecture locale' : files.length ? (files.length > 1 ? 'Analyse ces documents.' : 'Analyse ce document.') : '');
    const t = !files.length ? address(original) || original : original;
    if (!t || busy || desk.checking || preparing) { if (byVoice) stop(); return; }
    showThread();
    if (files.length > 10) {
      setMessages(m => [...m, {role:'model', text:'Envoie dix documents maximum par message.'}]);
      return;
    }
    const table=files.length===1 && files[0].kind==='table' ? files[0] : undefined;
    if(files.length){
      setReading(undefined);
      sheet.current=table?.inventory;
      sentFiles.current.clear();
      sentFiles.current.set(messages.length,files);
    }
    let currentReading = files.length ? undefined : reading;
    const privateReply=(answer:Msg)=>{
      if(currentReading && (files.length || answer.documentTurn || answer.source==='file')) {
        answer.reading=currentReading;
        answer.documentTurn=true;
      }
      setInput('');setPending([]);
      setMessages(prev=>[...prev,{role:'user',text:t,privateCheck:true,
        files:files.length?files.map(({name,kind})=>({name,kind})):undefined},answer]);
    };
    const command=persistent&&!files.length&&memoryCommand(t);
    if(command){
      setBusy(true);
      try{
        const bound=bindReminder(command,messages.at(-1)?.clientSubject?.name);
        const text=await journal.run(bound);
        const alarm=bound.kind==='save'&&bound.due&&text.startsWith('Rappel ')
          ? {due:bound.due,text:bound.text} : undefined;
        return privateReply({role:'model',privateCheck:true,alarm,text,
          memoryList:command.kind==='list'&&!command.query});
      }
      finally{setBusy(false);}
    }
    if(!finance && /\b(?:soldes?|creances?|dettes?|brouillons? (?:de (?:la )?)?direction|encaiss(?:e|ements?)|tresorerie)\b/.test(norm(t)))
      return privateReply({role:'model',privateCheck:true,text:'Ton rôle ne donne pas accès aux comptes ou brouillons de direction.'});
    const requestedPdf=files.length ? undefined : pdfRequest(t);
    if(requestedPdf!==undefined){
      if(!finance)return privateReply({role:'model',privateCheck:true,text:'Ton rôle ne permet pas de consulter les factures.'});
      return privateReply({role:'model',privateCheck:true,invoiceNumber:requestedPdf||undefined,
        text:requestedPdf?'Depotek · Consultation de '+requestedPdf:'Quelle facture veux-tu ouvrir ?'});
    }
    const prepare=(doc:Reading)=>{
      const allowed=profile.direction&&finance&&profile.role!=='cfo';
      if(allowed&&!doc.blocked)setReviewReading(doc);
      return privateReply({role:'model',privateCheck:true,documentTurn:true,
        text:!allowed?'Ton rôle ne permet pas cette réception.':doc.blocked?'Entrée suspendue.':'Vérifie les lots et indique le comptage physique. Aucun mouvement enregistré.'});
    };
    const advise=async(doc:Reading)=>{
      setStage('Analyse du document…');
      const {askDocument,documentHistory}=await import('../brain/documentQuestion');
      const prior=documentHistory(messages,doc);
      const result=await askDocument(t,doc.content,supabase.auth.getSession.bind(supabase.auth),prior,value=>{
        setStage('');
        showPartial(value);
        const box=page.current;
        if(box&&box.scrollHeight-box.scrollTop-box.clientHeight<110)requestAnimationFrame(()=>endRef.current?.scrollIntoView());
      },prefs.style==='Détaillé');
      showPartial('');
      setStage('');
      return privateReply({role:'model',privateCheck:true,documentTurn:true,
        documentExchange:result?{question:t,answer:result}:undefined,
        text:result||'Analyse indisponible. Tu peux consulter le texte extrait et réessayer.'});
    };
    if(advice && currentReading && profile.direction){
      setBusy(true);
      try {return await advise(currentReading)} finally {setBusy(false);setStage('')}
    }
    if(previewDocuments && files.length){
      setBusy(true);
      setStage('Lecture du document…');
      try {
        const {transcribe}=await import('../brain/reader');
        const content=await transcribe(files,setStage);
        currentReading=readDelivery(files.map(f=>f.name).join(' · '),content,table?.inventory,files.length>1);
        setReading(currentReading);
        if(deliveryIntent(t))return prepare(currentReading);
        if(localDocument){
          if(profile.direction && text.trim() && t!=='Lecture locale' && !localRead(t))return await advise(currentReading);
          return privateReply({role:'model',privateCheck:true,text:readingSummary(currentReading)});
        }
      }catch(err){
        return privateReply({role:'model',privateCheck:true,text:'Lecture impossible. '+explainError(err)});
      }finally{setBusy(false);setStage('');}
    }
    if(currentReading && !files.length && deliveryIntent(t) && (messages.at(-1)?.reading===currentReading || refersToFile(t)))
      return prepare(currentReading);
    if(table && !table.inventory && !/relev[eé]|banque|rapprochement|wave|orange money/i.test(t+' '+table.name))
      return privateReply({role:'model',privateCheck:true,text:table.inventoryError||'Tableau illisible.'});
    if(files.length>1 && files.some(f=>f.inventory))
      return privateReply({role:'model',privateCheck:true,text:'Joins un seul inventaire pour ne pas mélanger les stocks.'});
    const eligible = !!profile.direction && !files.length;
    const cashCount = saved.cash.get() && !messages.at(-1)?.rep?.plan?.kind && !desk.focused() && /^\d/.test(t);
    if(profile.direction && !shortcut && (table?.inventory || (eligible && !cashCount))){
      setBusy(true);setInput('');echo(t);
      requestAnimationFrame(()=>endRef.current?.scrollIntoView());
      try{
        const inferred=await understandTurn(t,()=>true,byVoice,value=>{
          showPartial(value);
          const box=page.current;
          if(box&&box.scrollHeight-box.scrollTop-box.clientHeight<110)requestAnimationFrame(()=>endRef.current?.scrollIntoView());
        },false,!!table?.inventory,!!currentReading,!!currentReading && messages.at(-1)?.reading===currentReading);
        if(currentReading&&inferred?.documentAction==='document_receipt')return prepare(currentReading);
        if(currentReading&&inferred?.documentAction==='document_advice')return await advise(currentReading);
        if(inferred) return privateReply({role:'model',...inferred,privateCheck:true});
      }finally{echo('');showPartial('');setBusy(false);setStage('');}
    }
    if(table?.inventory || (!files.length && sheet.current && (refersToFile(t) ||
      (messages.at(-1)?.source==='file' && /\b(?:par lot|ventile|detail par)\b/.test(norm(t)))))){
      const src=sheet.current!;
      const topic=stockQuestion(t);
      return privateReply({role:'model',privateCheck:true,source:'file',text:fileStock(src,/\blots?\b/i.test(t)),
        study:topic?{src,topic,days:periodOf(t)||7}:undefined});
    }
    const count=eligible?saved.cash.get():undefined;
    const cashResume=/^(?:reprends|continue|on reprend) (?:le |la )?(?:comptage|clôture|cloture)(?: de caisse)?[.!?]*$/i.test(t);
    const amountText=countInput(t);
    const current=count&&(cashResume||(!messages.at(-1)?.rep?.plan?.kind&&!desk.focused())&&!/carton|lot |prix |produit |brouillon|facture/.test(amountText)&&/^(?:[0-9]|corrige|annule|abandonne|retour|non |non,|finalement |en fait |plutot |reviens en arriere|laisse tomber|stop)/.test(amountText))?count:undefined;
    const localAnswer=(result:Feedback)=>{
      setMessages(prev=>[...prev,{role:'user',text:t,privateCheck:true},{role:'model',...result,privateCheck:true}]);
      setInput('');
    };
    if(!files.length&&!current&&reps.matches(t)&&(!desk.focused()||/commercial|versement|a versé|a pris/i.test(t))){
      setBusy(true);
      setStage('Vérification du compte commercial…');
      setInput('');
      try{
        const rep=await reps.turn(t);
        if(rep.plan)desk.pause();
        setMessages(prev=>[...prev,{role:'user',text:t,privateCheck:true},{role:'model',text:rep.text,rep,privateCheck:true}]);
      }finally{setStage('');setBusy(false);}
      return;
    }
    const negotiationTurn=eligible&&!current&&(!desk.focused()||/veut|demande|simulation/i.test(t))?offers.text(t):undefined;
    if(negotiationTurn){
      desk.pause();
      memory.clear();
      if('question'in negotiationTurn)return localAnswer({text:negotiationTurn.question});
    }
    if(!files.length&&!current&&!negotiationTurn){
      if(eligible&&/^oublie (?:ma |la |notre )?(?:dernière )?simulation[.!?]*$/i.test(t)){
        offers.clear();memory.clear();return localAnswer({text:'Simulation oubliée.'});
      }
      if(eligible&&/^oublie (?:le |mon )?contexte[.!?]*$/i.test(t)){
        reps.forget();offers.clear();memory.clear();saved.cash.put();saved.topic.put();conversation.current=emptyConversation();
        context.current={};desk.pause();
        return localAnswer({text:'Contexte de consultation, simulation et comptage effacés. Les brouillons et notes restent disponibles.'});
      }
      if(cashResume)return localAnswer({text:'Aucun comptage récent dans cet onglet. Dis « clôture de caisse » pour commencer.'});
      const result=desk.turn(t);
      if(result)return localAnswer(result);
    }
    const focus = eligible && !current
      ? focusedTurn(t,saved.topic.get()??emptyConversation()) : null;
    const note = !persistent && !files.length && !current ? notebook(t,desk.scope) : null;
    const greeting = !current && !files.length && /^(?:salut|bonjour|hey|oury|ouri|tu es là|tu m.entends|qui es[- ]tu)[?! .]*$/i.test(t);
    const brief = eligible && !current && priorityRequest(t);
    const more = eligible && !current && priorities.current.length>0 && /^(?:et )?(?:ensuite|après|la suite|continue|suivant|la suivante)[?!.]*$/i.test(t);
    if (!more) priorities.current=[];
    const shift = current?.request ?? (eligible ? shiftRequest(t,context.current.focus) : null);
    const edit=negotiationTurn&&'args' in negotiationTurn?negotiationTurn.args:eligible&&!current?revision(t,memory):undefined;
    const revised = eligible && context.current.sale ? followUp(t,context.current.sale) : null;
    context.current = {};
    const { query, intent, wolof } = understand(revised || t);
    const vocalHelp = byVoice && /^(?:oui|non|je confirme|confirme|valide|annuler?|ok)$/i.test(t) && !current;
    const op = profile.direction && !files.length ? operation(t) : null;
    const internal = profile.direction && !files.length ? internalRequest(t) : null;
    const guide = profile.direction && !files.length ? tradeGuide(t) : null;
    const dossier = !!profile.direction && files.length > 0 && asksTrade(t);
    const local = files.length > 0 && localRead(t);
    const agent = profile.direction && !files.length ? intent : undefined;
    const analyse = files.length > 0;
    const commercial = profile.direction && !files.length ? salesQuestion(query) : null;
    const review = !!profile.direction && !files.length && asksAudit(query);
    const privateCheck = !!focus || !!edit || !!note || greeting || brief || more || vocalHelp || !!shift || !!op || !!internal || !!guide || analyse || review || !!commercial || !!agent;
    const next: Msg[] = [...messages, { role: 'user', privateCheck, text: t, files: files.length ? files.map(({ name, kind, preview }) => ({ name, kind, preview })) : undefined }];
    setStage(files.length ? 'Lecture des documents…' : '');
    setMessages(next);
    setInput('');
    setPending([]);
    setBusy(true);
    try {
      if (privateCheck) {
        const answer = (text: string) => setMessages(m => [...m, { role: 'model', privateCheck: true, text: wolof ? bilingual(text) : text }]);
        if (focus) {
          remember(recordConversation(t,conversation.current,focus));
          return answer(await replyForTurn(focus,rpc,byDepot));
        }
        if (shift && shift.focus !== 'cloture')
          remember(recordConversation(t,conversation.current,{route:{kind:shift.focus,yesterday:shift.yesterday}}));
        if (note) return answer(note);
        if(edit)return answer(await offer(edit,rpc,memory));
        if (greeting) return answer('Je suis OURY. Je t’écoute.' + (eligible?' Tu peux me dire « Fais-moi le point ».':''));
        if (brief || more) {
          if(brief) {
            const summary=await briefing(rpc);
            if(typeof summary==='string') return answer(summary);
            priorities.current=summary;
          }
          const item=priorities.current.shift()!;
          return answer(item+(priorities.current.length?' Dis « ensuite » pour continuer.':''));
        }
        if (vocalHelp) return answer('Pour confirmer une opération, utilise le bouton à l’écran. Pour quitter le mode vocal, dis « stop ».');
        if (shift) {
          if (shift.focus === 'cloture') {
            const sheet = current ?? {request:shift,started:Date.now(),values:[]};
            const correction=current&&countCorrection(sheet,t);
            const step=countStep(correction||sheet,current&&!cashResume&&!correction?amountText:'');
            if(step.answer){
              saved.cash.put(step.draft);
              return answer((correction?'Montant corrigé. ':'')+step.answer);
            }
            const report=await shiftReply(shift,rpc,sheet.started,step.count);
            saved.cash.put();
            return answer(report);
          }
          context.current.focus = shift.focus;
          return answer(await shiftReply(shift,rpc));
        }
        if (commercial?.kind === 'simulation') context.current.sale = query;
        if (op) return answer(await operationReply(op, rpc));
        if (internal) return answer(await internalReply(internal, rpc));
        if (guide) return answer(guide);
        if (dossier) return answer(await tradeFiles(files,setStage));
        if (agent) return answer(await runAgents(agent, rpc));
        if (local || !profile.direction && files.length) {
          const {transcribe} = await import('../brain/reader');
          return answer(await transcribe(files,setStage));
        }
        if(commercial?.kind==='simulation' && commercial.price && !/dépôt|depot|revente|ch[eè]que/i.test(t))
          return answer('Hypothèse · dette dès la sortie.\n'+await offer({reference:commercial.name,cartons:commercial.qty,prix:commercial.price,versement:commercial.upfront,mode:'credit'},rpc,memory));
        if (commercial) return answer(await commercialReply(commercial, rpc));
        if (review) return answer(await audit(rpc));
        const checked = await inspectFiles(files, t, call, (tables,ai) => compareFiles(tables,rpc,ai), setStage);
        if ('privateText' in checked) return answer(checked.privateText!);
        const res = checked.result;
        return answer('Document · '+files.map(f=>f.name).join(', ')+' · lecture seule\n'+res.reply);
      }
      conversation.current={...conversation.current,last:null};
      // Inventory and document contents never enter the general assistant history.
      const history = next.filter(m=>!m.privateCheck && !m.text.startsWith('⚠️')).slice(-16)
        .map(({role,text})=>({role,text}));
      if(!history.length) throw Error('Je n’ai pas reçu la question.');
      history[history.length-1].text = guidance(history[history.length-1].text) +
        '\n[' + personality(prefs,byVoice) + ']';
      const res = await call({ messages: history });
      setMessages((m) => [...m, { role: 'model', text: res.reply, action: res.pending_action }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'model', privateCheck, text: `⚠️ ${explainError(e)}` }]);
    } finally {
      setStage('');
      setBusy(false);
    }
  };

  const decide = async (idx: number, decision: 'confirm' | 'cancel') => {
    stop();
    const action = messages[idx].action;
    if (!action || action.state) return;
    setMessages((m) => m.map((x, i) => (i === idx ? { ...x, action: { ...action, state: 'done' } } : x)));
    setBusy(true);
    try {
      const res = await call({ action_id: action.id, decision });
      setMessages((m) => [...m, { role: 'model', text: res.reply }]);
    } catch (e) {
      setMessages((m) => [...m, { role: 'model', privateCheck:true, text: `⚠️ ${explainError(e)}` }]);
    } finally {
      setStage('');
      setBusy(false);
    }
  };

  const shortcut=(text:string,files=pending)=>send(text,files,false,true);
  turn.current = text => { void send(text, [], true); };
  React.useLayoutEffect(() => {
    const session = new VoiceSession(window, (next,detail) => {
      setPhase(next);
      setCaption(detail);
    }, text => turn.current(text));
    session.prefs=prefsRef.current;
    session.manual=manual;
    voice.current = session;
    const hide = () => { if(document.hidden) stop(); };
    document.addEventListener('visibilitychange',hide);
    window.addEventListener('pagehide',stop);
    return () => {
      document.removeEventListener('visibilitychange',hide);
      window.removeEventListener('pagehide',stop);
      stop();
      window.speechSynthesis?.cancel();
      voice.current = null;
    };
  }, [profile.id]);
  useEffect(() => {
    if(!active){stop();showPanel(false);window.speechSynthesis?.cancel();}
  },[active]);
  useEffect(() => {
    const last = messages.at(-1);
    if (!busy && last?.role === 'model' && voice.current?.phase === 'waiting') {
      if(last.action) showPanel(false);
      voice.current.reply(last.action ? 'Vérifie les détails à l’écran et touche Confirmer ou Annuler.' : last.text,
        !!last.action || last.text.startsWith('⚠️'));
    }
  }, [busy,messages]);
  const listen = () => {
    if(listening) { stop(); return; }

    if(!busy && !preparing && !pending.length) {
      showPanel(true);
      if(directAudio&&!saved.cash.get())live.start(prefs,memory,offers);else voice.current?.start();
    }
  };

  React.useLayoutEffect(()=>{
    if(startVoice) startVoice.current=listen;
    return ()=>{if(startVoice) startVoice.current=null;};
  });
  const copy = async (i: number, text: string, verbatim = false) => {
    try { await navigator.clipboard.writeText(verbatim ? text : text.replace(/\*\*/g, '')); setCopied(i); setTimeout(() => setCopied(null), 1500); } catch { setIssue('Copie indisponible. Sélectionne le texte pour le copier manuellement.'); }
  };
  // Lecture à voix haute (synthèse vocale du téléphone, gratuite)
  const speak = (text: string) => {
    stop();
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(spoken(text));
      u.lang = prefs.lang; u.rate=prefs.rate;
      u.voice=speechSynthesis.getVoices().find(v=>v.voiceURI===prefs.voice)??null;
      speechSynthesis.speak(u);
    } catch { /* non disponible */ }
  };
  const retry = () => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser || pending.length || busy) return;
    if (lastUser.files?.length) {
      const original = sentFiles.current.get(messages.lastIndexOf(lastUser));
      if (original) void send(lastUser.text, original);
      else setMessages(m => [...m, { role: 'model', text: 'Joins à nouveau les documents à vérifier.' }]);
      return;
    }
    void send(lastUser.text, []);
  };

  // La zone de saisie grandit avec le texte (jusqu'à ~5 lignes)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 132) + 'px';
  }, [input]);

  const lastAnswer = messages.at(-1);
  const locked=busy||desk.checking||listening||!!preparing||!!pending.length;

  return (
    <div className="hub-assistant h-full flex flex-col"
      onDragOver={e=>{if(e.dataTransfer.types.includes('Files')) e.preventDefault();}}
      onDrop={e=>{
        if(!e.dataTransfer.files.length)return;
        e.preventDefault();
        if(!busy&&!listening) Array.from(e.dataTransfer.files).forEach(f=>void addFile(f));
      }}
      onPaste={e=>{
        if(busy||listening||!e.clipboardData.files.length)return;
        e.preventDefault();
        Array.from(e.clipboardData.files).forEach(f=>void addFile(f));
      }}>
      {panel && active && <Oury phase={phase} caption={caption} busy={busy}
        prefs={prefs} change={updatePrefs} link={live.link} eligible={!!profile.direction} directAudio={directAudio} startFallback={live.startFallback}
        advance={()=>{
          if(phase==='idle') listen();
          else if(live.link==='online' && phase==='speaking') live.interrupt();
          else if(live.link==='online'||live.link==='connecting') stop();
          else voice.current?.advance();
        }}
        manual={manual} setManual={(value,browser)=>{
          setClassic(browser);
          try{localStorage.setItem(prefsKey+'.classic',String(browser));}catch{/* session only */}
          setManual(value);
          if(voice.current) voice.current.manual=value;
          try{localStorage.setItem(prefsKey+'.manual',String(value));}catch{/* session only */}
        }}
        reply={lastAnswer?.role==='model' ? lastAnswer.text : ''}
        close={()=>{ stop(); showPanel(false); onExit?.(); }}
        chat={()=>{
          if(live.link!=='online' && (phase==='listening'||phase==='review') && caption) setInput(caption);
          stop(); showPanel(false);
          requestAnimationFrame(()=>inputRef.current?.focus());
        }}
        toggle={listen}/>}
      {!landing && messages.length > 0 && (
        <div className="px-5 pt-3 flex justify-between">
          {<button className="text-caption text-brand font-semibold" disabled={locked} onClick={home}>Accueil OURY</button>}
          <button disabled={busy || preparing > 0} onClick={() => { home(); stop(); desk.pause(); conversation.current=saved.topic.get()??emptyConversation(); sentFiles.current.clear(); sheet.current=undefined; setReading(undefined);setReviewReading(undefined); setPending([]); setMessages([]); setInput(''); }} className="text-caption text-brand font-semibold">Nouvelle conversation</button>
        </div>
      )}

      <div ref={page} className="flex-1 min-h-0 overflow-y-auto px-4 space-y-3 pb-4">
        {landing&&<div className="intake oury-start">
          <OuryStart resume={messages.length&&!locked?showThread:undefined}/>
          {journal.items.length>0&&<div className="oury-drafts">
            <button disabled={locked||!!input} onClick={()=>void shortcut('Mes notes',[])}>Ma mémoire · {journal.items.length}</button>
            {journal.pending.length>0&&<button disabled={locked||!!input} className="text-left" onClick={()=>void shortcut('Mes rappels',[])}>
              <div>{journal.due.length?journal.due.length+' à traiter':'Prochain rappel'} · {journal.pending[0].due?.replace('T',' à ')}<br/>{journal.pending[0].text}</div>
            </button>}
          </div>}
          {__RECEPTION_PREVIEW__ && active && profile.direction && finance &&
            <DirectionReview key={desk.scope} locked={locked} open={(question,text,edition)=>{
              setMessages(prev=>[...(prev.at(-1)?.edition===edition?prev.slice(0,-1):prev),
                {role:'model',privateCheck:true,text,edition,briefHistory:[{question,answer:text.slice(0,2000)}]}]);
              showHome(false);
              setIssue('');
            }}/>}
          {finance&&<div className="oury-drafts">
            {reps.prior&&<button disabled={locked} onClick={()=>void shortcut('Reprends le dossier commercial',[])}>
              <RotateCcw size={15}/><span>{reps.prior.kind?'Reprendre':'Revoir'} · {reps.prior.name||'Nouveau commercial'}</span>
            </button>}
            {reps.alert&&<button disabled={locked} onClick={()=>void shortcut('Commerciaux en retard',[])}><span>{reps.alert}</span></button>}
          </div>}
          {profile.direction&&saved.cash.get()&&<div className="oury-drafts"><button disabled={locked} onClick={()=>void shortcut('Reprends le comptage',[])}><RotateCcw size={15}/>Reprendre · Comptage de caisse</button></div>}
          {profile.direction&&offers.get()&&<div className="oury-drafts"><button disabled={locked} onClick={()=>void shortcut('Reprends la simulation',[])}><RotateCcw size={15}/>Reprendre · Simulation · {offers.get()?.reference}</button></div>}
          {desk.rows.length>0&&<div className="oury-drafts">
            {desk.rows.map(w=><button key={w.id} disabled={locked} onClick={()=>void shortcut('Reprends '+titles[w.kind],[])}>
              <RotateCcw size={15}/><span>Reprendre · {titles[w.kind]}{w.values.client||w.values.product?' · '+(w.values.client||w.values.product):''}</span>
            </button>)}
          </div>}
          {issue&&<p role="alert">{issue}</p>}
        </div>}
        {reps.status&&<div className="text-caption text-text-secondary" role="status">
          {reps.status}
          {reps.conflict&&<div className="oury-review"><button onClick={()=>void reps.resolve.current('local')}>Cet appareil</button><button onClick={()=>void reps.resolve.current('remote')}>Version synchronisée</button></div>}
        </div>}
        {!landing&&messages.map((m, i) => {
          const isErr = m.role === 'model' && m.text.startsWith('⚠️');
          const isLast = i === messages.length - 1;
          return (
            <div key={i} data-edition={isLast?m.edition:undefined} className={cn('flex flex-col', m.role === 'user' ? 'items-end' : 'items-start')}>
              <div className={cn('max-w-[88%] break-words rounded-[20px] px-4 py-2.5 text-[15px] leading-[1.45]',
                m.role === 'user' ? 'bg-brand text-white rounded-br-md whitespace-pre-wrap'
                  : isErr ? 'bg-status-danger/10 text-status-danger rounded-bl-md'
                  : 'bg-surface-card text-text-primary rounded-bl-md shadow-sm')}>
                {m.files && (
                  <div className="flex flex-wrap gap-1.5 mb-1.5">
                    {m.files.map((f, k) => f.preview
                      ? <img key={k} src={f.preview} alt={f.name} className="w-16 h-16 rounded-xl object-cover border border-white/30" />
                      : <span key={k} className="flex items-center gap-1 rounded-lg bg-white/15 px-2 py-1 text-caption max-w-[180px]">
                          {f.kind === 'table' ? <Sheet size={14} /> : <Document size={14} />}<span className="truncate">{f.name}</span>
                        </span>)}
                  </div>
                )}
                {m.reading&&<p className="text-caption font-semibold text-brand mb-2 break-all">{m.reading.name}</p>}
                {m.role === 'user' ? (m.files?.length&&m.text==='Lecture locale' ? null : m.text) : <RichText text={m.text} />}
                {isLast&&m.alarm&&journal.pending.filter(item=>item.text===m.alarm?.text&&item.due===m.alarm?.due&&alarmStart(item)).map(item=>
                  <div key={item.id} className="oury-review">
                    <button disabled={locked} onClick={()=>downloadAlarm(item)}>Ajouter à mon agenda · {item.due!.split('T')[1]||'08:00'} Dakar</button>
                    <small>Alerte à importer, sans le texte du rappel. Elle ne se met pas à jour automatiquement.</small>
                  </div>)}
                {isLast&&m.memoryList&&journal.items.length>0&&<details className="mt-3 border-t border-border-default pt-2 text-caption">
                  <summary className="cursor-pointer font-semibold text-brand">Gérer ma mémoire</summary>
                  {journal.pending.length>0&&<p>Agenda télécharge une alerte privée à importer. Elle reste indépendante de tes modifications dans OURY.</p>}
                  {journal.items.map(item=>{
                    const label=(item.due?'rappel ':'note ')+item.id;
                    const article=item.due?'le ':'la ';
                    return <div key={item.id} className="mt-3">
                      {describe(item)}
                      <div className="oury-review">
                        <button disabled={locked||!!input} onClick={()=>{
                          setInput('Corrige '+article+label+' : '+(item.due?item.due.replace('T',' à ')+' ':'')+item.text);
                          inputRef.current?.focus();
                        }}>Modifier</button>
                        {item.due&&!item.done&&alarmStart(item)&&<button disabled={locked} onClick={()=>downloadAlarm(item)}>Agenda · {item.due.split('T')[1]||'08:00'} Dakar</button>}
                        {item.due&&!item.done&&<button disabled={locked||!!input} onClick={()=>void shortcut('Termine le '+label,[])}>Terminé</button>}
                        <button disabled={locked||!!input} onClick={()=>{
                          setInput('Oublie '+article+label);
                          inputRef.current?.focus();
                        }}>Supprimer</button>
                      </div>
                    </div>;
                  })}
                </details>}
                {isLast&&m.clientSubject&&matching(journal.items,m.clientSubject.name).filter(item=>!item.done).map(item=>
                  <p key={item.id} className="text-caption mt-2 border-t border-border-default pt-2">{accountEnabled?'Mémoire du compte':'Mémoire locale'} · à vérifier<br/>{describe(item)}</p>)}
                {m.reminder!==undefined && <div className="mt-3 border-t border-border-default pt-3">
                  <textarea aria-label="Message à relire" rows={6} value={m.reminder}
                    className="w-full resize-y bg-transparent text-base leading-relaxed"
                    onChange={e=>{const reminder=e.target.value;setCopied(null);setMessages(ms=>ms.map((item,k)=>k===i?{...item,reminder}:item));}}/>
                  <button type="button" disabled={!m.reminder.trim()} className="mt-2 text-brand text-caption font-bold"
                    onClick={()=>copy(i,m.reminder || '',true)}>{copied===i?'Message copié':'Copier le message'}</button>
                </div>}
                {m.reading&&<>
                  <details className="mt-3 border-t border-border-default pt-2 text-caption">
                    <summary className="cursor-pointer text-brand">Voir le texte extrait</summary>
                    <pre className="font-sans whitespace-pre-wrap break-words max-h-60 overflow-auto mt-2">{m.reading.content}</pre>
                  </details>
                  {profile.direction&&reading===m.reading&&!messages.slice(i+1).some(x=>x.reading===reading)&&
                    <div className="oury-review">
                      <button disabled={locked} onClick={()=>void send('Que me conseilles-tu pour ODS à partir de cette pièce ?',[],false,false,true)}>Conseil pour ODS</button>
                      {finance&&profile.role!=='cfo'&&!reading.blocked&&<button disabled={locked} onClick={()=>setReviewReading(reading)}>Préparer la réception</button>}
                      {reading.blocked&&<p>{reading.blocked}</p>}
                    </div>}
                </>}
                {m.study&&<StockLab job={m.study}
                  update={study=>setMessages(ms=>ms.map((item,k)=>i===k?{...item,study}:item))}
                  close={()=>setMessages(ms=>ms.map((item,k)=>i===k?{...item,study:undefined}:item))}/>}
                {m.sources?.length ? <details className="mt-2 border-t border-border-default pt-2 text-caption">
                  <summary className="cursor-pointer font-semibold text-brand">Sources consultées · {m.sources.length}</summary>
                  {m.sources.map(s=><a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className="block py-2 text-brand break-words">{s.title} ↗</a>)}
                </details>:null}
                {m.rep&&!messages.slice(i+1).some(v=>v.rep)&&<div className="oury-review">
                  {m.rep.plan&&(m.rep.plan.kind!=='cash'||m.rep.plan.method&&m.rep.plan.amount)&&!m.rep.plan.undecided&&(!['sold','return'].includes(m.rep.plan.kind||'')||m.rep.plan.parent)&&(!m.rep.plan.kind||JSON.stringify(reps.prior)===JSON.stringify(m.rep.plan))&&
                    <button disabled={locked||reps.conflict} onClick={()=>reps.review(m.rep!.plan!)}>{m.rep.plan.kind?'Vérifier dans Créances':'Voir le compte'}</button>}
                  {m.rep.options?.map(q=><button disabled={locked} key={q} onClick={()=>void shortcut(q,[])}>{q}</button>)}
                  {m.rep.plan?.kind&&<button disabled={locked} onClick={()=>void shortcut('Abandonne le dossier commercial',[])}>Abandonner</button>}
                </div>}
                {m.work&&desk.rows.some(r=>r.id===m.work!.id)&&!messages.slice(i+1).some(row=>row.work?.id===m.work!.id)&&(
                  <div className="oury-review">
                    {!missing(m.work)&&<button disabled={locked||desk.checking||reps.conflict} onClick={()=>void desk.review(m.work!)}>{desk.checking?'Vérification…':'Vérifier dans Opérations'}</button>}
                    <button disabled={locked||desk.checking} onClick={()=>void shortcut('Annule le brouillon de '+m.work!.kind,[])}>Abandonner</button>
                    {desk.issue&&<p role="alert">{desk.issue}</p>}
                  </div>
                )}
                {finance&&m.invoiceNumber&&<RegisteredPdf number={m.invoiceNumber}/>}
                {m.action && !m.action.state && (
                  <div className="flex gap-2 mt-3">
                    <button onClick={() => decide(i, 'confirm')} disabled={busy}
                      className="flex-1 flex items-center justify-center gap-1 bg-status-success text-white rounded-xl py-2.5 font-bold">
                      <Check size={16} /> Confirmer
                    </button>
                    <button onClick={() => decide(i, 'cancel')} disabled={busy}
                      className="flex-1 flex items-center justify-center gap-1 bg-surface-subtle text-text-primary rounded-xl py-2.5 font-bold">
                      <X size={16} /> Annuler
                    </button>
                  </div>
                )}
              </div>
              {m.role === 'model' && !m.action && (
                <div className="flex gap-1 px-1 pt-1 text-text-muted">
                  {isErr ? (
                    isLast && <button onClick={retry} disabled={busy} className="flex items-center gap-1 px-2 py-1 text-caption font-semibold text-brand"><RotateCcw size={14} /> Réessayer</button>
                  ) : (<>
                    {m.reminder===undefined && <button onClick={() => copy(i, m.text)} aria-label="Copier" className="p-1.5 rounded-lg active:bg-surface-subtle">
                      {copied === i ? <Check size={15} className="text-status-success" /> : <Copy size={15} />}
                    </button>}
                    <button onClick={() => speak(m.reminder ?? m.text)} aria-label="Lire à voix haute" className="p-1.5 rounded-lg active:bg-surface-subtle"><Volume2 size={15} /></button>
                  </>)}
                </div>
              )}
            </div>
          );
        })}
        {busy && interpreting && <div className="flex justify-end"><div className="max-w-[88%] rounded-[20px] rounded-br-md bg-brand text-white px-4 py-2.5 text-[15px] whitespace-pre-wrap">{interpreting}</div></div>}
        {busy && stage && (
          <p className="text-caption text-text-muted px-1" role="status">{stage}</p>
        )}
        {busy && partial && <div className="max-w-[88%] rounded-[20px] rounded-bl-md bg-surface-card px-4 py-2.5 text-[15px] shadow-sm"><RichText text={partial}/></div>}
        {busy && !partial && (
          <div className="flex items-center gap-1 bg-surface-card rounded-[20px] rounded-bl-md px-4 py-3.5 w-fit shadow-sm" aria-label="DEPOTEK réfléchit">
            {[0, 1, 2].map((d) => <span key={d} className="w-2 h-2 rounded-full bg-text-muted animate-bounce" style={{ animationDelay: `${d * 150}ms` }} />)}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {!landing&&issue&&<p role="alert" className="px-4 text-caption text-status-danger">{issue}</p>}
      {reviewReading&&reviewReading===reading&&active&&profile.direction&&finance&&profile.role!=='cfo'&&
        <DeliveryReview reading={reviewReading} close={()=>setReviewReading(undefined)} done={text=>{
          setReviewReading(undefined);setReading(undefined);sheet.current=undefined;sentFiles.current.clear();
          setMessages(ms=>[...ms,{role:'model',privateCheck:true,text}]);
        }}/>}
      {picker.element}
      <form onSubmit={(e) => { e.preventDefault(); send(input); }}
        className={"px-3 pt-2 pb-[max(96px,calc(76px+env(safe-area-inset-bottom)))]"}>
        {(listening || caption) && <p role="status" className="px-3 pb-2 text-caption text-text-secondary line-clamp-2">
          {phase === 'waiting' ? 'Je prépare la réponse…' : phase === 'speaking' ? 'Réponse vocale · carré pour arrêter' :
            caption || 'Je t’écoute · dis « stop » pour quitter'}
        </p>}
        {previewDocuments && profile.direction && pending.length>0 &&
          <p className="px-3 pb-2 text-caption">Lecture locale. Pour un conseil ou une question sur la pièce, le texte extrait est transmis à GPT‑5.2. Données fictives uniquement.</p>}
        {(pending.length > 0 || preparing > 0) && (
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
            {pending.map((f, k) => (
              <div key={k} className="relative shrink-0">
                {f.preview
                  ? <img src={f.preview} alt={f.name} className="w-14 h-14 rounded-xl object-cover border border-border-default" />
                  : <div className="h-14 max-w-[150px] rounded-xl bg-surface-card border border-border-default px-2.5 flex items-center gap-1.5 text-caption text-text-primary">
                      {f.kind === 'table' ? <Sheet size={16} className="text-status-success shrink-0" /> : <Document size={16} className="text-status-danger shrink-0" />}
                      <span className="truncate">{f.name}</span>
                    </div>}
                <button type="button" onClick={() => setPending((p) => p.filter((_, j) => j !== k))} aria-label={`Retirer ${f.name}`}
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-text-primary text-white flex items-center justify-center">
                  <X size={12} />
                </button>
              </div>
            ))}
            {preparing > 0 && <div className="w-14 h-14 rounded-xl bg-surface-subtle animate-pulse shrink-0" />}
          </div>
        )}
        <div className={cn('flex items-end gap-1 rounded-[24px] border bg-surface-card pl-1.5 pr-1.5 py-1.5 transition-colors',
          listening ? 'border-status-danger' : 'border-border-strong focus-within:border-brand')}>
          {<button type="button" disabled={listening||!!preparing||busy} onClick={picker.open} aria-label="Joindre une photo ou des fichiers"
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-text-secondary active:bg-surface-subtle">
            <Paperclip size={21} />
          </button>}
          <textarea ref={inputRef} aria-label="Message à OURY" readOnly={listening} value={input} rows={1}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); send(input); } }}
            placeholder={listening ? 'Conversation vocale' : 'Écrire à OURY…'}
            enterKeyHint="send"
            className="flex-1 min-w-0 resize-none bg-transparent px-1.5 py-[7px] text-[16px] leading-[22px] text-text-primary placeholder:text-text-muted focus:outline-none" />
          {(input.trim() || pending.length > 0) && !listening ? (
            <button disabled={busy || preparing > 0} aria-label="Envoyer"
              className="w-9 h-9 rounded-full bg-brand text-white flex items-center justify-center shrink-0 disabled:opacity-40">
              <ArrowUp size={20} strokeWidth={2.5} />
            </button>
          ) : (
            <button type="button" onClick={listen} disabled={!listening && (busy || !!preparing)}
              aria-label={listening ? 'Arrêter la conversation vocale' : 'Démarrer la conversation vocale avec envoi et lecture automatiques'}
              aria-pressed={listening}
              className={cn('w-9 h-9 rounded-full flex items-center justify-center shrink-0',
                listening ? 'bg-brand text-white' : 'text-text-secondary active:bg-surface-subtle')}>
              {listening ? <Square size={14} fill="currentColor" /> : <Mic size={20} />}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

/** Affiche le texte de l'assistant proprement : **gras**, listes à puces ou numérotées, paragraphes. */
function RichText({ text }: { text: string }) {
  const inline = (line: string) => line.split(/(\*\*[^*]+\*\*)/g).map((part, k) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4
      ? <strong key={k} className="font-semibold">{part.slice(2, -2)}</strong>
      : <React.Fragment key={k}>{part.replace(/(^|\s)\*(\S[^*]*\S|\S)\*/g, '$1$2')}</React.Fragment>);
  const lines = text.replace(/\n{3,}/g, '\n\n').split('\n');
  return (
    <div className="space-y-1">
      {lines.map((raw, i) => {
        const line = raw.trimEnd();
        if (!line.trim()) return <div key={i} className="h-1.5" />;
        const h = line.match(/^#{1,4}\s+(.*)/);
        if (h) return <p key={i} className="font-semibold pt-1">{inline(h[1])}</p>;
        const b = line.match(/^\s*[-*•]\s+(.*)/);
        if (b) return <div key={i} className={cn('flex gap-2', /^\s{2,}/.test(line) && 'pl-4')}><span className="text-text-muted">•</span><span className="min-w-0">{inline(b[1])}</span></div>;
        const n = line.match(/^\s*(\d+)[.)]\s+(.*)/);
        if (n) return <div key={i} className="flex gap-2"><span className="text-text-muted tabular-nums">{n[1]}.</span><span className="min-w-0">{inline(n[2])}</span></div>;
        return <p key={i}>{inline(line)}</p>;
      })}
    </div>
  );
}

function RegisteredPdf({number}:{number:string}){
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  return <div className="oury-review"><button disabled={busy} onClick={async()=>{
    setBusy(true);setError('');
    try{
      const url=URL.createObjectURL(await registeredInvoice(number));
      const a=document.createElement('a');
      a.href=url;a.download=number+'.pdf';a.click();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }}>{busy?'Préparation…':'Télécharger '+number+'.pdf'}</button>
  {error&&<p role="alert">{error}</p>}</div>;
}
