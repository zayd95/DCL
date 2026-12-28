import { chatTurns, freeChat, staysLocal } from '../brain/freeChat';
import { useNav } from '../nav';
import { canOpenOp } from './Operations';
import { looksLikeOrder } from '../brain/order';
import type {Knowledge} from '../brain/discussion';
import {useUnderstanding} from './useUnderstanding';
import {useRepDesk} from './useRepDesk';
import type {RepAnswer} from '../brain/repDesk';
import {negotiation} from '../brain/negotiation';
import {useWork} from './useWork';
import {missing,titles,type Feedback,type Work} from '../brain/work';
import {continuity,countCorrection,countInput} from '../brain/continuity';
import { OuryStart, type Mode } from './OuryStart';
import { StockLab, type Job } from '../StockLab';
import { inspect, sampleSheet, type Source } from '../brain/stockStudy';
import { stockQuestion, periodOf, type Topic } from '../brain/stockQuestion';
import { readSheet } from '../brain/studyFiles';
import {scenarioMemory,offer,revision} from '../brain/advisor';
import {useLive} from '../brain/useLive';
import { recoller } from '../brain/ecoute';
import { ditAnnule, ditOui } from '../../../backend/parole';
import { coerceRoute, emptyConversation, focusedTurn, recordConversation, replyForTurn, safeReadQuestion, type Location } from '../brain/conversation';
declare const __OURY_CONVERSATION_PREVIEW__: boolean;
import { Oury } from './Oury';
import { address, briefing, languages, notebook, personality, preferences, priorityRequest, type Preferences } from '../brain/oury';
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
import { CarteFacture } from '../facture/CarteFacture';
import { FicheVente } from '../facture/FicheVente';
import { direVente, memeCommande, type Vente } from '../../../backend/vente';
import { numeros } from '../facture/charger';
import { supabase, rpc, type Profile, canSeeFinance } from '../supabase';
import { prepareFile, MAX_TOTAL, type Attachment } from '../attach';
import { useDocPicker } from '../ui';
import { commercialReply, salesQuestion } from '../pilot/commercial';
import { asksAudit, audit, compareFiles } from '../pilot/chatControl';
import { cx as cn } from '../cx';
import { amount, createInvoiceTrial, trialExample, trialNumber, type BillingTurn } from '../brain/invoiceTrial';
import { invoicePdf } from '../brain/invoicePdf';

type FileMeta = Pick<Attachment, 'name' | 'kind' | 'preview'>;
/** Une vente affichée : ouverte tant qu'elle n'a ni facture, ni annulation, ni version plus récente. */
type Fiche = { id: number; v: Vente; etat?: 'facturee' | 'annulee' | 'remplacee' };
let fiches = 1;
const fiche = (v: Vente): Fiche => ({ id: fiches++, v });
const direFiches = (f: Fiche[]) => f.map((x) => direVente(x.v) + (x.etat === 'annulee' ? ' (annulée)' : x.etat === 'remplacee' ? ' (remplacée)' : x.etat ? '' : '. À confirmer sur la fiche.')).join('\n');
type Msg = Knowledge & { /** réponses probables à toucher */ choix?: string[]; /** à dire à voix haute à la place du texte */ voix?: string; ventes?: Fiche[]; rep?:RepAnswer; work?:Work; billing?: BillingTurn; privateCheck?: boolean; role: 'user' | 'model'; text: string; files?: FileMeta[]; action?: { id: string; summary: string; state?: 'done' } };

const QUICK_FINANCE = ['Briefing du jour', 'Qui me doit de l’argent ?', 'Quelles chambres sont libres ?'];
const QUICK_STOCK = ['Stock par produit', 'Quels lots expirent bientôt ?', 'Quelles chambres sont libres ?'];

export function Assistant({ profile, startVoice, direct=false, active=true, onExit, invoiceTrial=false }: {
  profile: Profile; startVoice?:React.MutableRefObject<(()=>void)|null>;
  direct?:boolean; active?:boolean; onExit?:()=>void; invoiceTrial?:boolean;
}) {
  const desk=useWork(profile,active);
  const reps=useRepDesk(profile,desk.scope,active&&!invoiceTrial);
  const offers=React.useMemo(()=>negotiation(desk.scope),[desk.scope]);
  const saved=React.useMemo(()=>continuity(desk.scope),[desk.scope]);
  const memory=React.useMemo(()=>scenarioMemory(desk.scope,()=>localStorage,7*86400000),[desk.scope,reps.version]);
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
  const trial = React.useMemo(() => invoiceTrial ? createInvoiceTrial() : null,[invoiceTrial]);
  const [activeQuote,setActiveQuote]=useState<number>();
  const addBilling=(billing:BillingTurn)=>setMessages(m=>[...m,{role:'model',text:billing.text,billing}]);
  const STORAGE_KEY = 'depotek.assistant.history.'+profile.id;
  const [landing,showHome]=useState(!invoiceTrial);
  const [mode,setMode]=useState<Mode>('live');
  const [sheet,setSheet]=useState<Source>();
  const [job,updateJob]=useState<Job>();
  const [serial,bump]=useState(0);
  const [issue,setIssue]=useState('');
  const purpose=useRef<Topic>('clean');
  const inventory=useRef<HTMLInputElement>(null);
  const page=useRef<HTMLDivElement>(null);
  const home=()=>{showHome(true);updateJob(undefined);setIssue('');page.current?.scrollTo(0,0);};
  const showThread=()=>{showHome(false);setMode('live');updateJob(undefined);setIssue('');requestAnimationFrame(()=>endRef.current?.scrollIntoView());};
  const pickSheet=(topic:Topic)=>{purpose.current=topic;inventory.current?.click();};
  const plan=(topic:Topic,days=7,src=mode==='sample'?inspect(sampleSheet):sheet)=>{
    if(!src){pickSheet(topic);return;}
    if(src.supplier&&(topic==='forecast'||topic==='transfer')){
      setIssue('Pour cette question, sélectionne un inventaire avec les ventes S1 à S4.');return;
    }
    setIssue('');bump(n=>n+1);updateJob({src,topic,days});setInput('');page.current?.scrollTo(0,0);
  };
  const loadSheet=async(file:File)=>{
    setIssue('');setPreparing(n=>n+1);setSheet(undefined);updateJob(undefined);setMode('file');
    try{const src=await readSheet(file);setSheet(src);plan(purpose.current,periodOf(input)||7,src);}
    catch(err){setIssue(err instanceof Error?err.message:'Lecture impossible.');}
    finally{setPreparing(n=>n-1);}
  };
  const { openOp } = useNav();
  const [messages, setMessages] = useState<Msg[]>(() => {
    if(invoiceTrial)return [{role:'model',text:'Je peux préparer une facture ou te rendre son PDF. Tout ce que tu fais ici reste fictif.'}];
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; }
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
  const directAudio=!!profile.direction && !manual && !classic;
  const understandTurn=useUnderstanding(profile,desk,reps,messages,prefs);
  // Les deux voix (directe, appareil) ne font qu'écouter et lire : la phrase suit le même chemin qu'un message écrit
  const aDire=useRef(false);
  const live=useLive((next,text)=>{setPhase(next);setCaption(text);},text=>{aDire.current=true;turn.current(text);},()=>voice.current?.start());
  const dire=(text:string,pause=false,attente?:number)=>{
    if(aDire.current){aDire.current=false;if(pause)live.say(text,2500);else live.say(text,attente);}
    else voice.current?.reply(text,pause,attente!==undefined);
  };
  /** Phrase dictée en cours de traitement : si la personne continue, les deux morceaux n'en font qu'une */
  const dictee=useRef<{texte:string;arret:AbortController}|null>(null);
  const suite=useRef('');
  const stop = () => {
    live.stop();aDire.current=false;suite.current='';
    priorities.current=[];
    voice.current?.stop();
    context.current = {};
  };
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const [copied, setCopied] = useState<number | null>(null);
  const finance = canSeeFinance(profile.role);
  // Pièces jointes : préparées tout de suite (photo réduite, Excel → tableau), envoyées avec le message
  const [pending, setPending] = useState<Attachment[]>([]);
  const [preparing, setPreparing] = useState(0);
  // Contenu des fichiers déjà envoyés (en mémoire seulement) : l'assistant peut répondre aux questions de suite
  const sentFiles = useRef<Map<number, Attachment[]>>(new Map());
  const addFile = async (file: File) => {
    setIssue('');setPreparing((n) => n + 1);
    try {
      const a = await prepareFile(file);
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
      setMessages((m) => [...m, { role: 'model', text: `⚠️ ${explainError(e)}` }]);
    } finally {
      setPreparing((n) => n - 1);
    }
  };
  const picker = useDocPicker((f) => void addFile(f), { multiple: true, accept: 'image/*,application/pdf,.csv,.txt,.xlsx,.xls,.ods' });

  useEffect(() => {
    if (!invoiceTrial) try { localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.filter(m=>!m.privateCheck).slice(-40).map((m) => (m.files ? { ...m, files: m.files.map(({ name, kind }) => ({ name, kind })) } : m)))); } catch { /* stockage indisponible */ }
    if (messages.length) endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, invoiceTrial]);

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
    if (typeof data?.reply !== 'string') throw new Error("L'assistant n'a pas répondu. Réessayez dans un instant.");
    return data as { reply: string; pending_action?: { id: string; summary: string }; ventes?: Vente[] };
  };
  // Une seule vente ouverte : la suite de la conversation la retouche. Plusieurs : chacune se règle sur sa fiche.
  const ouvertes = messages.flatMap((m) => (m.ventes ?? []).filter((f) => !f.etat));
  const surFiche = (f: Fiche[], id: number, change: Partial<Fiche>) => f.map((x) => (x.id === id ? { ...x, ...change } : x));
  const retoucher = (id: number, change: Partial<Fiche>) => setMessages((all) => all.map((m) => {
    if (!m.ventes?.some((f) => f.id === id)) return m;
    const ventes = surFiche(m.ventes, id, change);
    return { ...m, ventes, text: direFiches(ventes) };
  }));
  const poserVentes = (all: Msg[], ventes: Vente[], extra: Msg[], voix?: string): Msg[] => {
    const suite = ouvertes.length === 1 && ventes.length === 1 && memeCommande(ventes[0], ouvertes[0].v) ? ouvertes[0].id : 0;
    const avant = suite ? all.map((m) => { if (!m.ventes?.some((f) => f.id === suite)) return m; const f = surFiche(m.ventes, suite, { etat: 'remplacee' }); return { ...m, ventes: f, text: direFiches(f) }; }) : all;
    const f = ventes.map(fiche);
    return [...avant, ...extra, { role: 'model', text: direFiches(f), ventes: f, voix, privateCheck: true }];
  };

  const byDepot = async (reference:string):Promise<Location[]> => {
    const {data,error}=await supabase.from('v_stock_lots')
      .select('lot_id,depot_code,quantity,unit_type').eq('lot_number',reference)
      .is('owner_client_id',null).gt('quantity',0).order('depot_code').limit(31);
    if(error||!data)throw Error('Détail par dépôt indisponible.');
    return data as Location[];
  };
  const send = async (text: string, files = pending, byVoice = false, shortcut = false) => {
    if (!byVoice && voice.current && voice.current.phase !== 'idle') stop();
    if (byVoice && busy) {
      // Phrase continuée avant la réponse : on reprend tout, sinon elle attend son tour
      if (!dictee.current) { suite.current = recoller([suite.current, text]); return; }
      dictee.current.arret.abort();
      text = recoller([dictee.current.texte, text]);
      dictee.current = null;
    }
    // Rien ne se valide à la voix : « oui » rappelle le geste, « annule » retire une fiche jamais enregistrée
    if (byVoice && (ditOui(text) || ditAnnule(text))) {
      const attend = messages.at(-1)?.action && !messages.at(-1)!.action!.state;
      if (ouvertes.length === 1 && ditAnnule(text)) { retoucher(ouvertes[0].id, { etat: 'annulee' }); return dire('Vente annulée. Rien n’est enregistré.'); }
      if (ouvertes.length || attend) { showPanel(false); return dire(ouvertes.length ? (ditOui(text) ? 'Touche Facturer sur la fiche.' : 'Touche Annuler sur la fiche.') : ditOui(text) ? 'Touche Confirmer à l’écran.' : 'Touche Annuler à l’écran.', false, 15000); }
    }
    const original = (byVoice ? text.trim().replace(/[.?!]+$/, '') : text.trim()) || (files.length ? (files.length > 1 ? 'Analyse ces documents.' : 'Analyse ce document.') : '');
    const t = !files.length ? address(original) || original : original;
    if (!t || (busy && !byVoice) || desk.checking || preparing) { if (byVoice) stop(); return; }
    if(!trial && !byVoice && mode!=='live'){
      const topic=stockQuestion(t) || (job && periodOf(t)?job.topic:null);
      if(!topic){setIssue('Choisis une analyse de stock ou reviens sur Depotek pour une autre question.');return;}
      plan(topic,periodOf(t)||job?.days||7);return;
    }
    if(!trial)showThread();
    if(trial){
      setMessages(m=>[...m,{role:'user',text:t}]);setInput('');
      const billing=trial.turn(t);
      setActiveQuote(trial.currentQuote());
      addBilling(billing);
      return;
    }
    if (files.length > 10) {
      setMessages(m => [...m, {role:'model', text:'Envoie dix documents maximum par message.'}]);
      return;
    }
    // Commande d'un client collée ici : on ouvre l'écran de vérification, rien n'est enregistré
    if(!files.length&&!byVoice&&!shortcut&&canOpenOp(profile.role,'commande')&&looksLikeOrder(t,desk.focused())){
      setMessages(m=>[...m,{role:'user',text:t,privateCheck:true},{role:'model',text:'Commande reconnue. Vérifie-la dans Opérations avant de facturer.',privateCheck:true}]);
      setInput('');
      openOp('commande',{text:t});
      return;
    }
    const eligible = !!profile.direction && !files.length;
    // Conversation libre d'abord. Sans réponse du modèle, l'ancien circuit ci-dessous prend le relais.
    if(eligible&&!shortcut&&!saved.cash.get()&&!/\bcommercia(?:l|le|ux|les)\b/i.test(t)&&!staysLocal(t,desk.focused()||!!messages.at(-1)?.rep?.plan?.kind)){
      // Ce qui a été entendu s'affiche tel quel
      const dit=byVoice?address(text.trim())||t:t;
      const arret=new AbortController();
      if(byVoice)dictee.current={texte:text,arret};
      setBusy(true);setInput('');echo(dit);
      requestAnimationFrame(()=>endRef.current?.scrollIntoView());
      try{
        const free=await freeChat({
          voix:byVoice,signal:arret.signal,patience:byVoice?12000:undefined,
          turns:chatTurns(messages,dit),language:languages[prefs.lang],detailed:prefs.style==='Détaillé',
          token:(await supabase.auth.getSession()).data.session?.access_token,stage:setStage,vente:ouvertes.length===1?ouvertes[0].v:undefined,
          display:value=>{
            showPartial(value);
            const box=page.current;
            if(box&&box.scrollHeight-box.scrollTop-box.clientHeight<110)requestAnimationFrame(()=>endRef.current?.scrollIntoView());
          },
        });
        if(arret.signal.aborted)return;
        if(free?.ventes){
          setMessages(prev=>poserVentes(prev,free.ventes!,[{role:'user',text:dit,privateCheck:true}],free.voix));
          return;
        }
        if(free){
          setMessages(prev=>[...prev,{role:'user',text:dit,privateCheck:true},{role:'model',text:free.text,action:free.action,choix:free.choix,privateCheck:true}]);
          return;
        }
      }finally{if(!arret.signal.aborted){dictee.current=null;echo('');showPartial('');setBusy(false);setStage('');}}
    }
    if(eligible&&!shortcut&&(!saved.cash.get()||messages.at(-1)?.rep?.plan?.kind||desk.focused()||!/^\d/.test(t))){
      setBusy(true);setInput('');echo(t);
      requestAnimationFrame(()=>endRef.current?.scrollIntoView());
      try{
        const inferred=await understandTurn(t,()=>true,byVoice,value=>{
          showPartial(value);
          const box=page.current;
          if(box&&box.scrollHeight-box.scrollTop-box.clientHeight<110)requestAnimationFrame(()=>endRef.current?.scrollIntoView());
        });
        if(inferred){
          setMessages(prev=>[...prev,{role:'user',text:t,privateCheck:true},{role:'model',...inferred,privateCheck:true}]);
          return;
        }
      }finally{echo('');showPartial('');setBusy(false);setStage('');}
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
    const note = !files.length && !current ? notebook(t,profile.id) : null;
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
    const analyse = local || (!!profile.direction && files.length > 0);
    const commercial = profile.direction && !files.length ? salesQuestion(query) : null;
    const review = !!profile.direction && !files.length && asksAudit(query);
    const privateCheck = !!focus || !!edit || !!note || greeting || brief || more || vocalHelp || !!shift || !!op || !!internal || !!guide || analyse || review || !!commercial || !!agent;
    const idx = messages.length;
    const next: Msg[] = [...messages, { role: 'user', privateCheck, text: t, files: files.length ? files.map(({ name, kind, preview }) => ({ name, kind, preview })) : undefined }];
    if (files.length) {
      sentFiles.current.clear();
      sentFiles.current.set(idx, files);
    }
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
        if (local) {
          const {transcribe} = await import('../brain/reader');
          return answer(await transcribe(files,setStage));
        }
        if(commercial?.kind==='simulation' && commercial.price && !/dépôt|depot|revente|ch[eè]que/i.test(t))
          return answer('Hypothèse · dette dès la sortie.\n'+await offer({reference:commercial.name,cartons:commercial.qty,prix:commercial.price,versement:commercial.upfront,mode:'credit'},rpc,memory));
        if (commercial) return answer(await commercialReply(commercial, rpc));
        if (review) return answer(await audit(rpc));
        const checked = await inspectFiles(files, t, call, (tables,ai) => compareFiles(tables,rpc,ai), setStage);
        if ('privateText' in checked) return answer(checked.privateText!);
        const res = checked.result as typeof checked.result & { ventes?: Vente[] };
        // Keep the ordinary conversation and its follow-up questions for non-statements.
        if (res.ventes?.length) { setMessages(m => poserVentes(m.map((item, i) => i === idx ? {...item, privateCheck: false} : item), res.ventes!, [])); return; }
        setMessages(m => [...m.map((item, i) => i === idx ? {...item, privateCheck: false} : item),
          {role:'model', text:res.reply, action:res.pending_action}]);
        return;
      }
      // Preview: the LLM classifies only a consultation; DCL remains the source of the result.
      if (__OURY_CONVERSATION_PREVIEW__ && eligible && safeReadQuestion(t)) {
        const route = await (async () => {
          try {
            const token=(await supabase.auth.getSession()).data.session?.access_token;
            if(!token)return null;
            const response=await fetch('/api/oury-route',{method:'POST',
              headers:{authorization:'Bearer '+token,'content-type':'application/json'},
              body:JSON.stringify({text:t,last:conversation.current.last}),
              signal:AbortSignal.timeout(6000)});
            if(!response.ok)return null;
            const result=await response.json();
            const proposed=result?.route?.route;
            return coerceRoute(proposed,t,conversation.current.last);
          }catch{return null;}
        })();
        if(route){
          conversation.current=recordConversation(t,conversation.current,route);
          const answer=await replyForTurn(route,rpc,byDepot);
          setMessages(m=>[...m.map((item,i)=>i===idx?{...item,privateCheck:true}:item),
            {role:'model',privateCheck:true,text:answer}]);
          return;
        }
      }
      conversation.current={...conversation.current,last:null};
      // Only attach the current file or the last one on explicit follow-ups.
      const withFiles = new Set([...sentFiles.current.keys()].filter(k => !byVoice && (
        k === idx || (refersToFile(t) && next[k] && !next[k].privateCheck && idx-k<=14))));
      const history = next.map((m, i) => ({ m, i })).filter(({ m }) => !m.privateCheck && !m.text.startsWith('⚠️')).slice(-16)
        .map(({ m, i }) => ({
          role: m.role,
          text: m.files && !withFiles.has(i) ? `${m.text}\n[Pièces jointes déjà analysées : ${m.files.map((f) => f.name).join(', ')}]` : m.text,
          files: withFiles.has(i) ? sentFiles.current.get(i)!.map(({ name, mime, data }) => ({ name, mime, data })) : undefined,
        }));
      history[history.length-1].text = guidance(history[history.length-1].text) +
        '\n[' + personality(prefs,byVoice) + ']';
      const res = await call({ messages: history, cartes: true });
      if (res.ventes?.length) { setMessages((m) => poserVentes(m, res.ventes!, [])); return; }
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
      setMessages((m) => [...m, { role: 'model', text: `⚠️ ${explainError(e)}` }]);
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
    if (!busy && last?.role === 'model' && (aDire.current || voice.current?.phase === 'waiting')) {
      const fiche=last.ventes?.some((f)=>!f.etat);
      // La fiche, les boutons et les réponses à toucher passent devant ; le micro reste ouvert quelques secondes pour corriger
      if(last.action||fiche||last.choix) showPanel(false);
      const erreur=last.text.startsWith('⚠️');
      dire(last.voix ?? (last.action ? 'Vérifie les détails à l’écran et touche Confirmer ou Annuler.' : last.choix ? `${last.text} ${last.choix.join(', ou ')}.` : last.text),
        !!last.action || erreur, fiche || last.choix ? 12000 : undefined);
    }
    if (!busy && suite.current) { const encore=suite.current; suite.current=''; turn.current(encore); }
  }, [busy,messages]);
  const listen = () => {
    if(listening) { stop(); return; }

    if(!busy && !preparing && !pending.length) {
      showPanel(true);
      if(directAudio&&!saved.cash.get())live.start();else voice.current?.start();
    }
  };

  React.useLayoutEffect(()=>{
    if(startVoice) startVoice.current=listen;
    return ()=>{if(startVoice) startVoice.current=null;};
  });
  const copy = async (i: number, text: string) => {
    try { await navigator.clipboard.writeText(text.replace(/\*\*/g, '')); setCopied(i); setTimeout(() => setCopied(null), 1500); } catch { /* presse-papiers refusé */ }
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

  const waitingPayment=reps.prior?.kind==='cash'&&!desk.focused();
  const quick = profile.direction ? ['Mes commerciaux', 'Brief direction', 'Audit'] : finance ? QUICK_FINANCE : QUICK_STOCK;
  const lastAnswer = messages.at(-1);
  const localStudy=landing&&mode!=='live';
  const openPicker=()=>localStudy?pickSheet(stockQuestion(input)||'clean'):picker.open();
  const [dictating,setDictating]=useState(false);
  const recognition=useRef<{abort:()=>void;stop:()=>void}|null>(null);
  useEffect(()=>{
    if(!active||!localStudy)setDictating(false);
    return ()=>{const current=recognition.current;recognition.current=null;current?.abort();};
  },[active,localStudy]);
  const dictateStudy=()=>{
    if(recognition.current){recognition.current.stop();return;}
    try{
      const w=window as any;
      const Speech=w.SpeechRecognition||w.webkitSpeechRecognition;
      const rec=new Speech();
      rec.lang=prefs.lang;
      setIssue('');
      let words='';
      rec.onresult=(event:any)=>{words=event.results[0][0].transcript;};
      rec.onend=()=>{
        if(recognition.current!==rec)return;
        recognition.current=null;setDictating(false);
        if(!words){setIssue('Je n’ai rien entendu. Réessaie ou utilise le clavier.');return;}
        setInput(words);void send(words,[]);
      };
      recognition.current=rec;setDictating(true);rec.start();
    }catch{recognition.current=null;setDictating(false);setIssue('Utilise la dictée du clavier sur ce navigateur.');}
  };
  const occupe=busy||desk.checking||dictating||!!preparing||!!pending.length;
  const locked=occupe||listening;

  return (
    <div className="hub-assistant h-full flex flex-col">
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
          {!trial&&<button className="text-caption text-brand font-semibold" disabled={locked} onClick={home}>Accueil OURY</button>}
          <button disabled={busy || preparing > 0} onClick={() => { if(!trial)home(); trial?.resetChat(); setActiveQuote(undefined); stop(); desk.pause(); conversation.current=saved.topic.get()??emptyConversation(); sentFiles.current.clear(); setPending([]); setMessages(trial ? [{role:'model',text:'Tu veux préparer une facture ou récupérer un PDF ?'}] : []); setInput(''); }} className="text-caption text-brand font-semibold">Nouvelle conversation</button>
        </div>
      )}

      <div ref={page} className="flex-1 min-h-0 overflow-y-auto px-4 space-y-3 pb-4">
        {landing&&<div className="intake oury-start">
          {job?<StockLab key={serial} job={job} update={updateJob} close={home}/>:
            <OuryStart profile={profile} mode={mode} change={m=>{setMode(m);setIssue('');}}
              disabled={locked} ask={q=>void shortcut(q)} study={t=>plan(t)} filename={sheet?.sheet.name}
              openFile={()=>pickSheet(stockQuestion(input)||'clean')} resume={messages.length&&!locked?showThread:undefined}/>}
          {!trial&&mode==='live'&&finance&&<div className="oury-drafts">
            {reps.prior&&<button disabled={locked} onClick={()=>void shortcut('Reprends le dossier commercial',[])}>
              <RotateCcw size={15}/><span>{reps.prior.kind?'Reprendre':'Revoir'} · {reps.prior.name||'Nouveau commercial'}</span>
            </button>}
            {reps.alert&&<button disabled={locked} onClick={()=>void shortcut('Commerciaux en retard',[])}><span>{reps.alert}</span></button>}
          </div>}
          {!trial&&mode==='live'&&profile.direction&&saved.cash.get()&&<div className="oury-drafts"><button disabled={locked} onClick={()=>void shortcut('Reprends le comptage',[])}><RotateCcw size={15}/>Reprendre · Comptage de caisse</button></div>}
          {!trial&&mode==='live'&&profile.direction&&offers.get()&&<div className="oury-drafts"><button disabled={locked} onClick={()=>void shortcut('Reprends la simulation',[])}><RotateCcw size={15}/>Reprendre · Simulation · {offers.get()?.reference}</button></div>}
          {!trial&&mode==='live'&&desk.rows.length>0&&<div className="oury-drafts">
            {desk.rows.map(w=><button key={w.id} disabled={locked} onClick={()=>void shortcut('Reprends '+titles[w.kind],[])}>
              <RotateCcw size={15}/><span>Reprendre · {titles[w.kind]}{w.values.client||w.values.product?' · '+(w.values.client||w.values.product):''}</span>
            </button>)}
          </div>}
          {issue&&<p role="alert">{issue}</p>}
          {localStudy&&!!preparing&&<div className="reading" role="status">Lecture du fichier…</div>}
          <input hidden type="file" aria-label="Inventaire local" ref={inventory} accept=".csv,.tsv,.xls,.xlsx,.ods"
            onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void loadSheet(file);}}/>
        </div>}
        {!trial&&reps.status&&<div className="text-caption text-text-secondary" role="status">
          {reps.status}
          {reps.conflict&&<div className="oury-review"><button onClick={()=>void reps.resolve.current('local')}>Cet appareil</button><button onClick={()=>void reps.resolve.current('remote')}>Version synchronisée</button></div>}
        </div>}
        {!landing&&messages.map((m, i) => {
          const isErr = m.role === 'model' && m.text.startsWith('⚠️');
          const isLast = i === messages.length - 1;
          // Fiche réglée : une ligne discrète suffit, la facture ou la nouvelle fiche dit le reste
          if (m.ventes?.every((f) => f.etat)) return m.ventes.every((f) => f.etat === 'facturee') ? null
            : <p key={i} className="fiche-pliee">{m.ventes.some((f) => f.etat === 'annulee') ? 'Vente annulée, rien n’est enregistré.' : 'Vente mise à jour ci-dessous.'}</p>;
          const factures = !trial && m.role === 'model' && !m.action && !m.ventes ? numeros(m.text).slice(0, 5) : [];
          // Une ligne « SOCIÉTÉ : numéro, montant » est déjà sur la carte de la facture
          const texte = factures.length > 1 ? m.text.split('\n').filter((l) => !/^[A-Z0-9]+ : \S+-20\d{2}-\d+, [\d\s]+FCFA$/.test(l)).join('\n') : m.text;
          return (
            <div key={i} className={cn('flex flex-col', m.role === 'user' ? 'items-end' : 'items-start')}>
              <div className={cn('rounded-[20px] px-4 py-2.5 text-[15px] leading-[1.45]', m.ventes || factures.length ? 'w-full max-w-[420px] py-3.5' : 'max-w-[88%]',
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
                {m.role === 'user' ? m.text : m.ventes ? <div className="space-y-4" onClickCapture={(e) => { if (listening && (e.target as HTMLElement).closest('.facturer')) stop(); }}>{m.ventes.map((f) => f.etat
                  ? <p key={f.id} className="fiche-pliee">{f.v.client || 'Vente'} : {f.etat === 'annulee' ? 'annulée' : f.etat === 'remplacee' ? 'mise à jour plus bas' : 'facturée'}</p>
                  : <FicheVente key={f.id} vente={f.v} profile={profile} locked={occupe} onChange={(v) => retoucher(f.id, { v })}
                      onCancel={() => retoucher(f.id, { etat: 'annulee' })}
                      onDone={(reply) => { retoucher(f.id, { etat: 'facturee' }); setMessages((all) => [...all, { role: 'model', text: reply }]); }} />)}</div>
                  : <RichText text={texte} />}
                {isLast && m.choix && <div className="reponses">{m.choix.map((c) => <button type="button" key={c} disabled={occupe} onClick={() => { stop(); void send(c, []); }}>{c}</button>)}</div>}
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
                {m.billing?.action && trial && (() => {
                  const p=m.billing.action;
                  return <section className="mt-2 border-t border-border-default pt-2 min-w-0" aria-label="Récapitulatif facture">
                    <p className="font-semibold">{p.buyer.name} {p.create && <small className="font-normal text-text-secondary">· nouveau client</small>}</p>
                    {(p.buyer.phone || p.buyer.address) && <p className="text-caption text-text-secondary">{[p.buyer.phone,p.buyer.address].filter(Boolean).join(' · ')}</p>}
                    <p>{p.sale.qty} {p.sale.unit} · {trial.label(p.sale.product)}</p>
                    <p className="text-caption text-text-secondary">{amount(p.sale.price)} l’unité · FOIRE · Stock {p.before} → {p.before-p.sale.qty}</p>
                    <p className="my-1 font-bold">{amount(p.sale.qty*p.sale.price)}</p>
                    {activeQuote===p.id && <div className="flex gap-2 mt-2">
                      <button className="rounded-xl bg-brand text-white px-3 py-2 font-semibold" onClick={()=>{setActiveQuote(undefined);addBilling(trial.decide(p.id,true));}}>Émettre</button>
                      <button className="rounded-xl bg-surface-subtle px-3 py-2" onClick={()=>{setActiveQuote(undefined);addBilling(trial.decide(p.id,false));}}>Annuler</button>
                    </div>}
                  </section>;
                })()}
                {factures.map((n) => <CarteFacture key={n} numero={n} profile={profile} />)}
                {m.billing?.bill && trial && <InvoiceDownload bill={m.billing.bill} label={trial.label(m.billing.bill.product)} />}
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
              {m.role === 'model' && !m.action && !m.ventes && (
                <div className="flex gap-1 px-1 pt-1 text-text-muted">
                  {isErr ? (
                    isLast && <button onClick={retry} disabled={busy} className="flex items-center gap-1 px-2 py-1 text-caption font-semibold text-brand"><RotateCcw size={14} /> Réessayer</button>
                  ) : (<>
                    <button onClick={() => copy(i, m.text)} aria-label="Copier" className="p-1.5 rounded-lg active:bg-surface-subtle">
                      {copied === i ? <Check size={15} className="text-status-success" /> : <Copy size={15} />}
                    </button>
                    <button onClick={() => speak(m.text)} aria-label="Lire à voix haute" className="p-1.5 rounded-lg active:bg-surface-subtle"><Volume2 size={15} /></button>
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
      {picker.element}
      {trial && messages.length <= 1 && <div className="flex flex-wrap gap-2 px-4 pb-2">
        <button className="rounded-full bg-surface-card border border-border-default px-3 py-1.5 text-caption" onClick={()=>send(trialExample)}>Essayer avec un nouveau client</button>
        <button className="rounded-full bg-surface-card border border-border-default px-3 py-1.5 text-caption" onClick={()=>send('PDF '+trialNumber)}>Récupérer un PDF existant</button>
      </div>}
      {!landing && !trial && !waitingPayment && !lastAnswer?.ventes?.some((f) => !f.etat) && messages.length > 0 && !listening && !busy && !pending.length && !preparing && (
        <div className="flex gap-2 overflow-x-auto px-3 pb-2 no-scrollbar">
          {quick.map((q) => (
            <button key={q} disabled={!!pending.length || !!preparing} onClick={() => shortcut(q)}
              className="shrink-0 rounded-full bg-surface-card border border-border-default px-3 py-1.5 text-caption text-text-primary">{q}</button>
          ))}
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); send(input); }}
        className={trial ? "px-3 pt-2 pb-[max(12px,env(safe-area-inset-bottom))]" : "px-3 pt-2 pb-[max(96px,calc(76px+env(safe-area-inset-bottom)))]"}>
        {(listening || caption) && <p role="status" className="px-3 pb-2 text-caption text-text-secondary line-clamp-2">
          {phase === 'waiting' ? 'Je prépare la réponse…' : phase === 'speaking' ? 'Réponse vocale · carré pour arrêter' :
            caption || 'Je t’écoute · dis « stop » pour quitter'}
        </p>}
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
          {!trial && <button type="button" disabled={listening||dictating||!!preparing||busy} onClick={openPicker} aria-label={localStudy?'Joindre un inventaire':'Joindre une photo ou des fichiers'}
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-text-secondary active:bg-surface-subtle">
            <Paperclip size={21} />
          </button>}
          <textarea ref={inputRef} aria-label="Message à OURY" readOnly={listening||dictating} value={input} rows={1}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); send(input); } }}
            placeholder={dictating?'Je t’écoute…':localStudy ? "Question sur cet inventaire…" : trial ? "Écris à OURY…" : listening ? 'Conversation vocale' : pending.length ? (profile.direction ? 'Analyse auto ou « Contrôle dossier »' : 'Analyse auto ou « OCR » en local') : 'Écrire à OURY…'}
            enterKeyHint="send"
            className="flex-1 min-w-0 resize-none bg-transparent px-1.5 py-[7px] text-[16px] leading-[22px] text-text-primary placeholder:text-text-muted focus:outline-none" />
          {(input.trim() || pending.length > 0) && !listening ? (
            <button disabled={busy || preparing > 0} aria-label="Envoyer"
              className="w-9 h-9 rounded-full bg-brand text-white flex items-center justify-center shrink-0 disabled:opacity-40">
              <ArrowUp size={20} strokeWidth={2.5} />
            </button>
          ) : !trial && (
            <button type="button" onClick={localStudy?dictateStudy:listen} disabled={!listening && (busy || !!preparing)}
              aria-label={localStudy?(dictating?'Arrêter la dictée':'Dicter une question'):listening ? 'Arrêter la conversation vocale' : 'Démarrer la conversation vocale avec envoi et lecture automatiques'}
              aria-pressed={listening||dictating}
              className={cn('w-9 h-9 rounded-full flex items-center justify-center shrink-0',
                listening ? 'bg-brand text-white' : 'text-text-secondary active:bg-surface-subtle')}>
              {listening||dictating ? <Square size={14} fill="currentColor" /> : <Mic size={20} />}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

/** Affiche le texte de l'assistant proprement : **gras**, listes à puces ou numérotées, paragraphes. */
function RichText({ text: brut }: { text: string }) {
  // Un montant ne se coupe jamais en fin de ligne
  const text = brut.replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0').replace(/(\d) (?=FCFA)/g, '$1\u00a0');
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

function InvoiceDownload({bill,label}:{bill:NonNullable<BillingTurn['bill']>;label:string}){
  const [url,setUrl]=useState('');
  const [failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let live=true;let objectUrl='';
    setFailed(false);
    void invoicePdf(bill,label).then(blob=>{
      if(live){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);}
    }).catch(()=>{if(live)setFailed(true);});
    return ()=>{live=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[bill,label,attempt]);
  if(failed)return <button className="mt-2 underline" onClick={()=>setAttempt(n=>n+1)}>PDF indisponible · Réessayer</button>;
  return <div className="mt-2">{url
    ? <a className="inline-flex rounded-xl bg-brand text-white px-3 py-2 font-semibold" href={url} download={bill.number+'.pdf'}>Télécharger le PDF</a>
    : <span className="text-caption text-text-secondary" role="status">Préparation du PDF…</span>}</div>;
}
