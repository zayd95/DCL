declare const __RECEPTION_PREVIEW__: boolean;
import {scenarioMemory,offer,revision} from '../brain/advisor';
import {useLive} from '../brain/useLive';
import { coerceRoute, emptyConversation, focusedTurn, recordConversation, replyForTurn, safeReadQuestion, type Location } from '../brain/conversation';
declare const __OURY_CONVERSATION_PREVIEW__: boolean;
import { Oury } from './Oury';
import { address, briefing, notebook, personality, preferences, priorityRequest, type Preferences } from '../brain/oury';
import { VoiceSession, spoken, type Phase } from '../brain/voice';
import { shiftRequest, shiftReply, followUp, countStep, type Draft } from '../brain/shift';
import { operation, operationReply } from '../brain/operations';
import { internalRequest, internalReply } from '../brain/internal';
import { asksTrade, tradeFiles, tradeGuide } from '../brain/trade';
import { inspectFiles } from '../brain/documents';
import { runAgents } from '../brain/agents';
import { understand, guidance, explainError, localRead, refersToFile, bilingual } from '../brain/language';
import React, { useEffect, useRef, useState } from 'react';
import { Sheet, Mic, ArrowUp, Check, X, Camera, Search, Copy, Volume2, RotateCcw, Square } from 'lucide-react';
import { Document, Invoice, Receive, Cash } from '../icons';
import { supabase, rpc, type Profile, canSeeFinance } from '../supabase';
import { prepareFile, MAX_TOTAL, type Attachment } from '../attach';
import { fcfa, useDocPicker } from '../ui';
import { commercialReply, salesQuestion } from '../pilot/commercial';
import { asksAudit, audit, compareFiles } from '../pilot/chatControl';
import { cx as cn } from '../cx';
import { amount, createInvoiceTrial, trialExample, trialNumber, type BillingTurn } from '../brain/invoiceTrial';
import { invoicePdf } from '../brain/invoicePdf';

type FileMeta = Pick<Attachment, 'name' | 'kind' | 'preview'>;
type Msg = { billing?: BillingTurn; privateCheck?: boolean; role: 'user' | 'model'; text: string; files?: FileMeta[]; action?: { id: string; summary: string; state?: 'done' } };

// Phrases modèles : elles remplissent la zone de saisie, il suffit d'ajuster et d'envoyer
const TEMPLATES = [
  { icon: Invoice, label: 'Vente', text: 'Vends 20 cartons de cuisse de poulet à Moussa à 15 000' },
  { icon: Receive, label: 'Réception', text: 'Réception de 400 cartons de foie de bœuf, lot BR-2211, expire le 2027-06-30, chambre viande' },
  { icon: Cash, label: 'Encaissement', text: 'Moussa a payé 500 000 par Wave' },
  { icon: Search, label: 'Question', text: 'Quels lots expirent cette semaine ?' },
];
const QUICK_FINANCE = ['Briefing du jour', 'Qui me doit de l’argent ?', 'Quelles chambres sont libres ?'];
const QUICK_STOCK = ['Stock par produit', 'Quels lots expirent bientôt ?', 'Quelles chambres sont libres ?'];

interface Welcome { sales: string; sub: string; expiring: number; overdue: number | null; reorder: number | null }



export function Assistant({ profile, openTasks = 0, startVoice, direct=false, active=true, onExit, invoiceTrial=false }: {
  profile: Profile; openTasks?: number; startVoice?:React.MutableRefObject<(()=>void)|null>;
  direct?:boolean; active?:boolean; onExit?:()=>void; invoiceTrial?:boolean;
}) {
  const memory=React.useMemo(()=>scenarioMemory(profile.id),[profile.id]);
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
  const STORAGE_KEY = 'depotek.assistant.history';
  const [messages, setMessages] = useState<Msg[]>(() => {
    if(invoiceTrial)return [{role:'model',text:'Je peux préparer une facture ou te rendre son PDF. Tout ce que tu fais ici reste fictif.'}];
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { return []; }
  });
  const [input, setInput] = useState('');
  const [stage, setStage] = useState('');
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [caption, setCaption] = useState('');
  const listening = phase !== 'idle';
  const voice = useRef<VoiceSession | null>(null);
  const turn = useRef<(s:string)=>void>(()=>{});
  const draft = useRef<Draft | undefined>(undefined);
  const context = useRef<{focus?:'caisse'|'depot';sale?:string}>({});
  const conversation = useRef(emptyConversation());
  useEffect(()=>{conversation.current=emptyConversation();},[profile.id]);
  const [classic,setClassic]=useState(()=>{
    try{return localStorage.getItem(prefsKey+'.classic')==='true';}catch{return false;}
  });
  const directAudio=!!profile.direction && !manual && !classic;
  const live=useLive((next,text)=>{setPhase(next);setCaption(text);},
    (role,text)=>setMessages(prev=>[...prev,{role,text,privateCheck:true}]),
    ()=>voice.current?.start());
  const stop = () => {
    live.stop();
    priorities.current=[];
    voice.current?.stop();
    draft.current = undefined;
    context.current = {};
  };
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const [copied, setCopied] = useState<number | null>(null);
  const finance = canSeeFinance(profile.role);
  const [welcome, setWelcome] = useState<Welcome | null>(null);

  // Petit tableau de bord d'accueil
  useEffect(() => {
    if (invoiceTrial || messages.length) return;
    (async () => {
      try {
        const [day, exp, brief] = await Promise.all([
          rpc<{ sales_count: number; sales_xof: number | null; payments_xof: number | null }>('operations_day', {}),
          supabase.from('v_stock_lots').select('lot_number', { count: 'exact', head: true })
            .in('fefo_status', ['EXPIRE', 'CRITIQUE']).is('owner_client_id', null),
          finance ? rpc<{ overdue_xof: number; reorder: unknown[] }>('daily_briefing', {}) : Promise.resolve(null),
        ]);
        setWelcome({
          sales: finance ? fcfa(day.sales_xof) : String(day.sales_count),
          sub: finance ? `${day.sales_count} vente${day.sales_count > 1 ? 's' : ''} · encaissé ${fcfa(day.payments_xof)}` : 'ventes aujourd’hui',
          expiring: exp.count ?? 0,
          overdue: brief ? Number(brief.overdue_xof) : null,
          reorder: brief ? brief.reorder.length : null,
        });
      } catch { /* l'accueil reste simple */ }
    })();
  }, [messages.length, finance, invoiceTrial]);

  // Pièces jointes : préparées tout de suite (photo réduite, Excel → tableau), envoyées avec le message
  const [pending, setPending] = useState<Attachment[]>([]);
  const [preparing, setPreparing] = useState(0);
  // Contenu des fichiers déjà envoyés (en mémoire seulement) : l'assistant peut répondre aux questions de suite
  const sentFiles = useRef<Map<number, Attachment[]>>(new Map());
  const addFile = async (file: File) => {
    setPreparing((n) => n + 1);
    try {
      const a = await prepareFile(file);
      setPending((p) => {
        const total = p.reduce((s, x) => s + x.size, 0) + a.size;
        if (total > MAX_TOTAL) {
          setMessages((m) => [...m, { role: 'model', text: `⚠️ ${a.name} : trop de fichiers en une fois (16 Mo max). Envoyez-les en deux fois.` }]);
          return p;
        }
        return [...p, a];
      });
      inputRef.current?.focus();
    } catch (e) {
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
    return data as { reply: string; pending_action?: { id: string; summary: string } };
  };

  const byDepot = async (reference:string):Promise<Location[]> => {
    const {data,error}=await supabase.from('v_stock_lots')
      .select('lot_id,depot_code,quantity,unit_type').eq('lot_number',reference)
      .is('owner_client_id',null).gt('quantity',0).order('depot_code').limit(31);
    if(error||!data)throw Error('Détail par dépôt indisponible.');
    return data as Location[];
  };
  const send = async (text: string, files = pending, byVoice = false) => {
    if (!byVoice && voice.current && voice.current.phase !== 'idle') stop();
    const original = (byVoice ? text.trim().replace(/[.?!]+$/, '') : text.trim()) || (files.length ? (files.length > 1 ? 'Analyse ces documents.' : 'Analyse ce document.') : '');
    const t = !files.length ? address(original) || original : original;
    if (!t || busy || preparing) { if (byVoice) stop(); return; }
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
    const eligible = !!profile.direction && !files.length;
    const current = eligible ? draft.current : undefined;
    const focus = __OURY_CONVERSATION_PREVIEW__ && eligible && !current
      ? focusedTurn(t,conversation.current) : null;
    const note = !files.length && !current ? notebook(t,profile.id) : null;
    const greeting = !current && !files.length && /^(?:salut|bonjour|hey|oury|ouri|tu es là|tu m.entends|qui es[- ]tu)[?! .]*$/i.test(t);
    const brief = eligible && !current && priorityRequest(t);
    const more = eligible && !current && priorities.current.length>0 && /^(?:et )?(?:ensuite|après|la suite|continue|suivant|la suivante)[?!.]*$/i.test(t);
    if (!more) priorities.current=[];
    const shift = current?.request ?? (eligible ? shiftRequest(t,context.current.focus) : null);
    const edit=eligible&&!current?revision(t,memory):undefined;
    const revised = eligible && context.current.sale ? followUp(t,context.current.sale) : null;
    draft.current = undefined;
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
          conversation.current=recordConversation(t,conversation.current,focus);
          return answer(await replyForTurn(focus,rpc,byDepot));
        }
        if (shift && shift.focus !== 'cloture')
          conversation.current=recordConversation(t,conversation.current,{route:{kind:shift.focus,yesterday:shift.yesterday}});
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
            const step = countStep(sheet,current ? t : '');
            draft.current = step.draft;
            if (step.answer) return answer(step.answer);
            return answer(await shiftReply(shift,rpc,sheet.started,step.count));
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
        const res = checked.result;
        // Keep the ordinary conversation and its follow-up questions for non-statements.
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
      setMessages((m) => [...m, { role: 'model', text: `⚠️ ${explainError(e)}` }]);
    } finally {
      setStage('');
      setBusy(false);
    }
  };

  turn.current = text => { void send(text, [], true); };
  React.useLayoutEffect(() => {
    const session = new VoiceSession(window, (next,detail) => {
      if (next === 'idle' && !detail && !session.manual) draft.current = undefined;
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
    if(!active){stop();showPanel(false);}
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
      if(directAudio)live.start(prefs,memory);else voice.current?.start();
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

  const quick = profile.direction ? ['Brief direction', 'Brief commercial', 'Audit'] : finance ? QUICK_FINANCE : QUICK_STOCK;
  const lastAnswer = messages.at(-1);
  const first = profile.full_name?.split(' ')[0] || '';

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
      {messages.length > 0 && (
        <div className="px-5 pt-3 flex justify-end">
          <button disabled={busy || preparing > 0} onClick={() => { trial?.resetChat(); setActiveQuote(undefined); stop(); memory.clear(); conversation.current=emptyConversation(); sentFiles.current.clear(); setPending([]); setMessages(trial ? [{role:'model',text:'Tu veux préparer une facture ou récupérer un PDF ?'}] : []); setInput(''); }} className="text-caption text-brand font-semibold">Nouvelle conversation</button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 space-y-3 pb-4">
        {messages.length === 0 && (
          <div className="pt-4 space-y-4">
            <div className="px-1">
              <p className="text-title font-bold text-text-primary">Bonjour{first ? ` ${first}` : ''}</p>
              <p className="text-caption text-text-secondary">
                {new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Dakar' })}
              </p>
            </div>

            {typeof __RECEPTION_PREVIEW__!=='undefined'&&__RECEPTION_PREVIEW__&&!invoiceTrial&&
              <a className="block rounded-2xl bg-surface-card px-4 py-3 font-semibold" href={profile.direction?'?reception-essai=ia':'?reception-essai'}>Stock et réception avec OURY · Essai</a>}
            <div className="grid grid-cols-2 bg-surface-card rounded-2xl overflow-hidden divide-x divide-border-default">
              <div className="px-4 py-3">
                <p className="text-caption text-text-secondary">Aujourd’hui</p>
                <p className="hub-amount">{welcome?.sales ?? '—'}</p>
                <p className="text-label text-text-muted">{welcome?.sub ?? ''}</p>
              </div>
              <div className="px-4 py-3">
                <p className="text-caption text-text-secondary">À traiter</p>
                <p className={cn('text-body font-semibold tabular-nums', openTasks > 0 ? 'text-status-danger' : 'text-text-primary')}>{openTasks}</p>
                <p className="text-micro text-text-muted">à valider</p>
              </div>
            </div>
            <div className="bg-surface-card rounded-2xl overflow-hidden">
              {[
                { label: 'Lots à écouler (≤ 15 j)', value: welcome ? String(welcome.expiring) : '—', alert: (welcome?.expiring ?? 0) > 0, q: 'Quels lots expirent bientôt ?' },
                ...(finance ? [
                  { label: 'Créances en retard', value: welcome?.overdue != null ? fcfa(welcome.overdue) : '—', alert: (welcome?.overdue ?? 0) > 0, q: 'Qui me doit de l’argent ?' },
                  { label: 'Produits à commander', value: welcome?.reorder != null ? String(welcome.reorder) : '—', alert: (welcome?.reorder ?? 0) > 0, q: 'Qu’est-ce que je dois commander ?' },
                ] : []),
              ].map((r, i) => (
                <button key={r.label} onClick={() => send(r.q)}
                  className={cn('w-full flex items-center justify-between px-4 py-3 text-left active:bg-surface-subtle', i > 0 && 'border-t border-border-default')}>
                  <span className="text-body text-text-primary">{r.label}</span>
                  <span className={cn('text-body font-semibold tabular-nums', r.alert ? 'text-status-danger' : 'text-text-muted')}>{r.value}</span>
                </button>
              ))}
            </div>

            <div>
              <p className="text-caption text-text-secondary px-1 pb-2">{directAudio?'OURY · Voix IA via Vercel et OpenAI':'OURY · Voix du téléphone'}</p>
              <div className="bg-surface-card rounded-2xl overflow-hidden">
                {TEMPLATES.map((t, i) => (
                  <button key={t.label} disabled={listening} onClick={() => { setInput(t.text); inputRef.current?.focus(); }}
                    className={cn('w-full flex items-start gap-3 px-4 py-3 text-left active:bg-surface-subtle', i > 0 && 'border-t border-border-default')}>
                    <t.icon size={18} className="text-brand mt-0.5 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-caption font-semibold text-text-primary">{t.label}</span>
                      <span className="block text-caption text-text-muted">« {t.text} »</span>
                    </span>
                  </button>
                ))}
                <button disabled={listening} onClick={picker.open}
                  className="w-full flex items-start gap-3 px-4 py-3 text-left border-t border-border-default active:bg-surface-subtle">
                  <Camera size={18} className="text-brand mt-0.5 shrink-0" />
                  <span>
                    <span className="block text-caption font-semibold text-text-primary">Documents et dossiers</span>
                    <span className="block text-caption text-text-muted">{profile.direction ? 'Sans fichier, écrivez « Contrôle dossier » dans le chat.' : 'Factures, bons de livraison, reçus, Excel'}</span>
                  </span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {quick.map((q) => (
                <button key={q} disabled={!!pending.length || !!preparing} onClick={() => send(q)}
                  className="rounded-full bg-surface-card border border-border-default px-3 py-1.5 text-caption text-text-primary">{q}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => {
          const isErr = m.role === 'model' && m.text.startsWith('⚠️');
          const isLast = i === messages.length - 1;
          return (
            <div key={i} className={cn('flex flex-col', m.role === 'user' ? 'items-end' : 'items-start')}>
              <div className={cn('max-w-[88%] rounded-[20px] px-4 py-2.5 text-[15px] leading-[1.45]',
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
                {m.role === 'user' ? m.text : <RichText text={m.text} />}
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
              {m.role === 'model' && !m.action && (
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
        {busy && stage && (
          <p className="text-caption text-text-muted px-1" role="status">{stage}</p>
        )}
        {busy && (
          <div className="flex items-center gap-1 bg-surface-card rounded-[20px] rounded-bl-md px-4 py-3.5 w-fit shadow-sm" aria-label="DEPOTEK réfléchit">
            {[0, 1, 2].map((d) => <span key={d} className="w-2 h-2 rounded-full bg-text-muted animate-bounce" style={{ animationDelay: `${d * 150}ms` }} />)}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {picker.element}
      {trial && messages.length <= 1 && <div className="flex flex-wrap gap-2 px-4 pb-2">
        <button className="rounded-full bg-surface-card border border-border-default px-3 py-1.5 text-caption" onClick={()=>send(trialExample)}>Essayer avec un nouveau client</button>
        <button className="rounded-full bg-surface-card border border-border-default px-3 py-1.5 text-caption" onClick={()=>send('PDF '+trialNumber)}>Récupérer un PDF existant</button>
      </div>}
      {!trial && messages.length > 0 && !listening && !busy && !pending.length && !preparing && (
        <div className="flex gap-2 overflow-x-auto px-3 pb-2 no-scrollbar">
          {quick.map((q) => (
            <button key={q} disabled={!!pending.length || !!preparing} onClick={() => send(q)}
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
          {!trial && <button type="button" disabled={listening} onClick={picker.open} aria-label="Joindre une photo ou des fichiers"
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-text-secondary active:bg-surface-subtle">
            <Camera size={20} />
          </button>}
          <textarea ref={inputRef} readOnly={listening} value={input} rows={1}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); send(input); } }}
            placeholder={trial ? "Écris à OURY…" : listening ? 'Conversation vocale' : pending.length ? (profile.direction ? 'Analyse auto ou « Contrôle dossier »' : 'Analyse auto ou « OCR » en local') : profile.direction ? 'Essayez « Simulations »…' : 'Message à DEPOTEK'}
            enterKeyHint="send"
            className="flex-1 min-w-0 resize-none bg-transparent px-1.5 py-[7px] text-[16px] leading-[22px] text-text-primary placeholder:text-text-muted focus:outline-none" />
          {(input.trim() || pending.length > 0) && !listening ? (
            <button disabled={busy || preparing > 0} aria-label="Envoyer"
              className="w-9 h-9 rounded-full bg-brand text-white flex items-center justify-center shrink-0 disabled:opacity-40">
              <ArrowUp size={20} strokeWidth={2.5} />
            </button>
          ) : !trial && (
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
