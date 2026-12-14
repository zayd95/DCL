import {defaults,type Preferences} from './oury';
export type Phase = 'idle' | 'listening' | 'waiting' | 'speaking';
type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  start(): void; abort(): void;
  onresult: (event:{results:SpeechRecognitionResultList})=>void;
  onerror: (event:{error:string})=>void;
  onend: ()=>void;
};
type VoiceWindow = Window & {
  SpeechRecognition?: new()=>Recognition;
  webkitSpeechRecognition?: new()=>Recognition;
  SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
};

export function spoken(text:string) {
  return text.replace(/\*\*|[•#]/g,'').replace(/[·\n]+/g,'. ')
    .replace(/(\d)\s*(?:FCFA|F|XOF)\b/gi,'$1 francs CFA')
    .replace(/(\d)\s*×\s*/g,'$1 fois ').replace(/→/g,' puis ')
    .replace(/\s+/g,' ').trim();
}

// Each turn owns its callbacks. Aborted recognition and cancelled speech can
// still deliver delayed results on mobile browsers.
export class VoiceSession {
  phase:Phase='idle';
  private mic?: Recognition;
  private serial=0;
  private timer?:ReturnType<typeof setTimeout>;
  private utterance?:SpeechSynthesisUtterance;
  prefs: Preferences=defaults;
  private pausing=false;
  interrupt() {
    if(this.phase!=='speaking'||this.pausing) return;
    ++this.serial;
    clearTimeout(this.timer);
    this.host.speechSynthesis.cancel();
    this.utterance=undefined;
    this.listen();
  }
  private last='';
  constructor(private host:VoiceWindow,
    private update:(phase:Phase,caption:string)=>void,
    private send:(text:string)=>void) {}

  private state(phase:Phase,caption='') {
    this.phase=phase;
    this.update(phase,caption);
  }
  stop(reason='') {
    ++this.serial;
    clearTimeout(this.timer);
    const mic=this.mic;
    this.mic=undefined;
    try { mic?.abort(); } catch { /* already closed */ }
    if(this.utterance) this.host.speechSynthesis?.cancel();
    this.utterance=undefined;
    this.last='';
    this.state('idle',reason);
  }
  start() {
    if(this.phase!=='idle') return;
    if(!this.host.speechSynthesis || !this.host.SpeechSynthesisUtterance)
      return this.stop('Lecture vocale indisponible. Utilise le clavier.');
    this.host.speechSynthesis.cancel();
    this.listen();
  }
  private listen() {
    const id=++this.serial;
    const SR=this.host.SpeechRecognition || this.host.webkitSpeechRecognition;
    if(!SR) return this.stop('Conversation vocale indisponible. Essaie le micro du clavier.');
    let final='';
    try {
      const mic=this.mic=new SR();
      mic.lang=this.prefs.lang;
      mic.interimResults=true;
      mic.continuous=false;
      mic.onresult=({results})=>{
        if(id!==this.serial) return;
        const parts=Array.from(results);
        const draft=parts.map(r=>r[0].transcript.trim()).join(' ').trim();
        final=parts.every(r=>r.isFinal)?draft:'';
        this.state('listening',draft);
      };
      mic.onerror=({error})=>{
        if(id!==this.serial) return;
        this.stop(error==='not-allowed'||error==='service-not-allowed'
          ? 'Autorise le micro et la reconnaissance vocale dans ton navigateur.'
          : error==='no-speech'?'Aucune parole détectée. Touche le micro pour reprendre.'
          :'Écoute interrompue. Vérifie le micro et la connexion.');
      };
      mic.onend=()=>{
        if(id!==this.serial) return;
        this.mic=undefined;
        clearTimeout(this.timer);
        ++this.serial;
        if(!final) return this.stop('Je n’ai pas bien entendu. Touche le micro pour reprendre.');
        const cmd=final.toLowerCase().replace(/^(oury|ouri)[ ,]+/,'').replace(/[.?!]+$/,'').trim();
        if(/^(stop|arrête|arrête le micro|fin de conversation|merci stop|stoppe|doy na)$/.test(cmd)) return this.stop();
        if(this.last && /^(répète|répète la réponse|redis|répétez)$/.test(cmd)) return this.say(this.last,false);
        this.state('waiting');
        this.send(final);
      };
      this.state('listening');
      this.timer=setTimeout(()=>this.stop('Micro en pause. Touche pour reprendre.'),45000);
      mic.start();
    } catch { this.stop('Impossible de démarrer le micro. Utilise le clavier.'); }
  }
  reply(text:string, pause=false) {
    if(this.phase==='waiting') this.say(text,pause);
  }
  private say(text:string,pause:boolean) {
    const id=++this.serial;
    this.last=text;
    this.pausing=pause;
    this.state('speaking');
    const full=spoken(text);
    const short=full.length>500?full.slice(0,480).replace(/\s+\S*$/,'')+'. La suite est à l’écran.':full;
    try {
      const u=this.utterance=new this.host.SpeechSynthesisUtterance!(short);
      u.lang=this.prefs.lang;
      u.rate=this.prefs.rate;
      const selected=this.host.speechSynthesis.getVoices?.().find(v=>v.voiceURI===this.prefs.voice);
      if(selected) u.voice=selected;
      u.onerror=()=>{ if(id===this.serial) this.stop('Lecture interrompue. La réponse reste à l’écran.'); };
      u.onend=()=>{
        if(id!==this.serial) return;
        ++this.serial;
        clearTimeout(this.timer);
        this.utterance=undefined;
        if(pause) return this.stop();
        this.timer=setTimeout(()=>this.listen(),350);
      };
      this.timer=setTimeout(()=>this.stop('Lecture interrompue. Touche le micro pour reprendre.'),75000);
      this.host.speechSynthesis.speak(u);
    } catch { this.stop('Lecture vocale indisponible. Réponse affichée.'); }
  }
}
