// @ts-nocheck
import { key } from './boot';
import { dire } from './voix';
/** Micro d'essai : la phrase inventée est jouée dans le vrai chemin de la voix (oreille, conversation, fiche, réponse lue). */
export function brancher() {
  const journal = (window.essaiJournal = []); const t0 = Date.now(); const noter = (x) => { journal.push(Math.round((Date.now() - t0) / 100) / 10 + ' ' + x); parent.document?.getElementById('j') && (parent.document.getElementById('j').textContent = journal.slice(-45).join('\n')); };
  window.addEventListener('error', (e) => noter('ERREUR ' + e.message)); window.addEventListener('unhandledrejection', (e) => noter('REJET ' + e.reason?.message)); const ce = console.error; console.error = (...a) => { noter('console ' + a.map((x) => x?.message ?? x).join(' ').slice(0, 200)); ce(...a); };
  const WS = window.WebSocket;
  class Tunnel extends EventTarget {
    readyState = 0; bufferedAmount = 0; binaryType = 'blob'; url; id = crypto.randomUUID(); file = []; ctl = new AbortController(); rangs = Promise.resolve();
    constructor(u) { super(); this.url = u; noter('direct'); setTimeout(() => { this.readyState = 1; this.dire('open', new Event('open')); }, 0); }
    dire(n, e) { this['on' + n]?.(e); this.dispatchEvent(e); }
    poste(b) { return fetch('/api/voix-tunnel', { method: 'POST', signal: this.ctl.signal, headers: { 'content-type': 'application/json', 'x-essai': key }, body: JSON.stringify({ id: this.id, ...b }) }); }
    send(d) {
      const o = JSON.parse(d);
      if (o.type === 'session-update') { void this.lire(o.config); return; }
      if (o.type !== 'input-audio-append') noter('> ' + o.type);
      this.file.push(d); this.minuteur ??= setInterval(() => this.vider(), 120);
    }
    async vider() { if (!this.pret || this.occupe || !this.file.length) return; this.occupe = true; const envois = this.file.splice(0); for (let i = 0; i < 6; i++) { const r = await this.poste({ envois }).catch(() => null); if (r?.ok) break; noter('renvoi ' + r?.status); await new Promise((x) => setTimeout(x, 60)); } this.occupe = false; }
    async lire(config) {
      try {
        const r = await this.poste({ config }); const l = r.body.pipeThrough(new TextDecoderStream()).getReader(); let b = '';
        for (;;) { const c = await l.read(); if (c.done) break; b += c.value; for (let i; (i = b.indexOf('\n')) >= 0;) { const data = b.slice(0, i); b = b.slice(i + 1); this.pret = true;
          try { const e = JSON.parse(data); if (!/delta|custom|content-part|item-/.test(e.type)) noter(e.type + (e.transcript ? ' «' + e.transcript + '»' : '') + (e.message ? ' ' + e.message : '')); } catch { /* rien */ }
          this.dire('message', new MessageEvent('message', { data })); } }
      } catch (e) { noter('tunnel ' + e.message); }
      this.close();
    }
    close() { if (this.readyState === 3) return; this.readyState = 3; clearInterval(this.minuteur); this.ctl.abort(); noter('fermé'); this.dire('close', new CloseEvent('close', { code: 1000 })); }
  }
  Object.assign(Tunnel, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }); Object.assign(Tunnel.prototype, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  window.WebSocket = new Proxy(WS, { construct: (C, a) => (String(a[0]).includes('/api/oury') ? new Tunnel(a[0]) : String(a[0]).includes('essai.invalid') ? new C('wss://essai.invalid') : new C(...a)) });
  const prets = new Map();
  let ctx, sortie;
  const micro = () => { ctx ??= new AudioContext({ sampleRate: 24000 }); void ctx.resume(); if (!sortie) { sortie = ctx.createMediaStreamDestination(); const g = ctx.createGain(); g.gain.value = 0.0005; const o = ctx.createOscillator(); o.connect(g).connect(sortie); o.start();
    // &bruit=0.02 : souffle grave de chambre froide et coups, derrière la voix
    const niveau = Number(new URLSearchParams(location.search).get('bruit')) || 0;
    if (niveau) { const b = ctx.createBuffer(1, 24000 * 6, 24000), f = b.getChannelData(0); let l = 0; for (let i = 0; i < f.length; i++) { l = l * 0.97 + (Math.random() * 2 - 1) * 0.25; f[i] = l + (i % 40000 < 900 ? (Math.random() * 2 - 1) * 1.5 * (1 - (i % 40000) / 900) : 0); } const n = ctx.createBufferSource(); n.buffer = b; n.loop = true; const v = ctx.createGain(); v.gain.value = niveau; n.connect(v).connect(sortie); n.start(); } } return sortie.stream.clone(); };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => micro(), enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {} } });
  const jouer = (b64) => new Promise((ok) => { const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), pcm = new Int16Array(raw.buffer, 0, raw.length >> 1), buf = ctx.createBuffer(1, pcm.length, 24000), f = buf.getChannelData(0); for (let i = 0; i < pcm.length; i++) f[i] = pcm[i] / 32768; const s = ctx.createBufferSource(); s.buffer = buf; s.connect(sortie); s.onended = ok; s.start(); });
  // « … » suivi d'un nombre entre crochets : silence en ms, ex. « facture dix foie et [2500] quarante poulets »
  window.essaiParler = async (script) => { micro(); const parts = script.split(/\[(\d+)\]/); const sons = await Promise.all(parts.map((p, i) => (i % 2 ? null : prets.get(p.trim()) ?? dire(p.trim())))); for (let i = 0; i < parts.length; i++) { if (i % 2) await new Promise((r) => setTimeout(r, Number(parts[i]))); else if (sons[i]?.son) await jouer(sons[i].son); } return sons.filter(Boolean).map((s) => s.dit).join(' … '); };
  window.essaiPreparer = async (script) => { for (const p of script.split(/\[\d+\]/)) { const s = await dire(p.trim()); prets.set(p.trim(), s); noter('prêt « ' + s.dit + ' »'); } };
}
