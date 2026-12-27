import {defaults,type Preferences} from './oury';
import {patience,recoller} from './ecoute';
export type Phase = 'idle' | 'listening' | 'review' | 'waiting' | 'speaking';
type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  start(): void; abort(): void;
  onstart?:()=>void;
  onresult: (event:{results:SpeechRecognitionResultList})=>void;
  onerror: (event:{error:string})=>void;
  onend: ()=>void;
};
type VoiceWindow = Window & {
  SpeechRecognition?: new()=>Recognition;
  webkitSpeechRecognition?: new()=>Recognition;
  SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
};

export function directAudioError(error?:unknown) {
  const name=error instanceof Error ? error.name : '';
  if (name==='NotAllowedError'||name==='SecurityError')
    return 'Micro non autorisé. Vérifie les permissions du navigateur ou passe à l’écrit.';
  if (name==='NotFoundError'||name==='NotReadableError')
    return 'Micro indisponible. Vérifie ton appareil ou passe à l’écrit.';
  return 'La voix en direct est indisponible. Réessaie, utilise la voix de l’appareil ou passe à l’écrit.';
}

export function spoken(text:string) {
  return text.replace(/\*\*|[•#]/g,'')
    .replace(/^(Aujourd’hui|Hier) · tous dépôts · \d{4}-\d{2}-\d{2}\n([^\n]+?) en espèces · (\d+) versement\(s\)\./,
      (_,day,cash,n)=>day+', tous dépôts confondus, '+cash+' en espèces sur '+n+' versement'+(n==='1'?'':'s')+'.')
    .replace(/\s*·\s*/g,', ').replace(/\n+/g,'. ').replace(/\.{2,}/g,'.')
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
  manual=false;
  private transcript='';
  private finish?:()=>void;
  private playback?:ReturnType<typeof setInterval>;
  private clearPlayback(){
    clearInterval(this.playback);
    this.playback=undefined;
  }
  // The sphere is a primary action, never a discard button.
  advance(){
    if(this.phase==='speaking') return this.interrupt();
    if(this.phase==='review') return this.submit(this.transcript);
    if(this.phase==='listening'){
      if(this.transcript) return this.finish?.();
      // A silent automatic restart may need a fresh user gesture.
      this.stop();
    }
    if(this.phase==='idle') this.start();
  }
  private submit(text:string){
    this.transcript='';
    const cmd=text.toLowerCase().replace(/^(oury|ouri)[ ,]+/,'').replace(/[.?!]+$/,'').trim();
    if(/^(stop|arrête|arrête le micro|fin de conversation|merci stop|stoppe|doy na)$/.test(cmd)) return this.stop();
    if(this.last && /^(répète|répète la réponse|redis|répétez)$/.test(cmd)) return this.say(this.last,false);
    this.state('waiting');
    this.send(text);
  }
  interrupt() {
    if(this.phase!=='speaking'||this.pausing) return;
    ++this.serial;
    this.clearPlayback();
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
    this.clearPlayback();
    clearTimeout(this.timer);
    this.finish=undefined;
    this.transcript='';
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
    this.discret=false;
    this.host.speechSynthesis?.cancel();
    this.listen();
  }
  /** Rien entendu alors que la réponse est à l'écran : le micro se coupe sans rien dire. */
  private discret=false;
  // Le moteur de l'appareil s'arrête parfois au milieu d'une phrase : on reprend l'écoute avec ce qui est déjà dit
  private listen(debut='',reprises=0) {
    const id=++this.serial;
    const SR=this.host.SpeechRecognition || this.host.webkitSpeechRecognition;
    if(!SR) return this.stop('Conversation vocale indisponible. Essaie le micro du clavier.');
    let final=!!debut;
    this.transcript=debut;
    try {
      const mic=this.mic=new SR();
      mic.lang=this.prefs.lang;
      mic.interimResults=true;
      mic.continuous=true;
      const complete=(explicit=false, ended=false)=>{
        if(id!==this.serial) return;
        ++this.serial;
        clearTimeout(this.timer);
        this.finish=undefined;
        this.mic=undefined;
        if(!ended) { try{mic.abort();}catch{/* already closed */} }
        if(!this.transcript) return this.stop(this.discret?'':'Je n’ai pas entendu de message. Touche pour reprendre.');
        if(ended && !explicit && final && !this.manual && reprises<3 && patience(this.transcript)>1000) return this.listen(this.transcript,reprises+1);
        if(!explicit && (!final || this.manual)) {
          this.state('review',this.transcript);
          return;
        }
        this.submit(this.transcript);
      };
      this.finish=()=>complete(true);
      const arm=(ms:number)=>{
        clearTimeout(this.timer);
        this.timer=setTimeout(()=>complete(),ms);
      };
      mic.onstart=()=>{if(id===this.serial&&!this.transcript&&!this.discret) arm(30000);};
      mic.onresult=({results})=>{
        if(id!==this.serial) return;
        const parts=Array.from(results);
        // Certains téléphones renvoient toute la phrase à chaque morceau : elle ne compte qu'une fois
        const draft=recoller([debut,...parts.map(r=>r[0].transcript)]);
        if(!draft) return;
        this.transcript=draft;
        final=parts.every(r=>r.isFinal);
        this.state('listening',draft);
        // Some mobile engines omit end. Never auto-send an interim amount.
        // Une hésitation ne coupe pas la phrase : 1,6 s après des mots sûrs, 4 s après « et… », « pour… », « euh… »
        arm(final?(patience(draft)>1000?4000:1600):5000);
      };
      mic.onerror=({error})=>{
        if(id!==this.serial) return;
        if(error==='no-speech'&&debut&&this.transcript===debut) return complete(false,false);
        if(this.transcript && error!=='not-allowed' && error!=='service-not-allowed'){
          final=false;
          return complete();
        }
        this.stop(error==='not-allowed'||error==='service-not-allowed'
          ? 'Autorise le micro et la reconnaissance vocale dans ton navigateur.'
          : error==='no-speech'?'Aucune parole détectée. Touche pour reprendre.'
          : error==='language-not-supported'?'Langue indisponible. Change la langue dans les réglages.'
          :'Écoute interrompue. Touche la sphère pour reprendre.');
      };
      mic.onend=()=>complete(false,true);
      this.state('listening',debut);
      arm(debut?4000:this.discret?12000:8000);
      mic.start();
    } catch { this.stop('Impossible de démarrer le micro. Utilise le clavier.'); }
  }
  reply(text:string, pause=false, discret=false) {
    this.discret=discret;
    if(this.phase==='waiting') this.say(text,pause);
  }
  private say(text:string,pause:boolean) {
    const id=++this.serial;
    this.last=text;
    this.pausing=pause;
    if(!this.host.speechSynthesis || !this.host.SpeechSynthesisUtterance)
      return this.stop('Lecture indisponible. Touche pour le message suivant.');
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
      const done=()=>{
        if(id!==this.serial) return;
        ++this.serial;
        clearTimeout(this.timer);
        this.clearPlayback();
        this.utterance=undefined;
        if(pause || this.manual) {
          this.state('idle');
          return;
        }
        this.timer=setTimeout(()=>this.listen(),350);
      };
      u.onend=done;
      const synth=this.host.speechSynthesis;
      let silent=0,started=false;
      u.onstart=()=>{started=true;};
      this.playback=setInterval(()=>{
        if(id!==this.serial) return;
        if(synth.speaking){started=true;silent=0;return;}
        if(synth.speaking!==false || synth.pending) return;
        if(++silent >= (started?2:8)) done();
      },300);
      this.timer=setTimeout(()=>this.stop('Lecture interrompue. Touche pour reprendre.'),
        Math.min(75000,9000+short.length*175));
      synth.speak(u);
    } catch { this.stop('Lecture vocale indisponible. Réponse affichée.'); }
  }
}
