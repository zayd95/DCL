// @ts-nocheck
import { key } from './boot';
import { dire } from './voix';
/** Micro d'essai : la phrase inventée est jouée dans le vrai chemin de la voix (oreille, conversation, fiche, réponse lue). */
export function brancher() {
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (d) { if (typeof d === 'string' && d.startsWith('{"type":"session-update"')) { const o = JSON.parse(d); o.auth = key; d = JSON.stringify(o); } return send.call(this, d); };
  let ctx, sortie;
  const micro = () => { ctx ??= new AudioContext({ sampleRate: 24000 }); void ctx.resume(); if (!sortie) { sortie = ctx.createMediaStreamDestination(); const g = ctx.createGain(); g.gain.value = 0.0005; const o = ctx.createOscillator(); o.connect(g).connect(sortie); o.start(); } return sortie.stream.clone(); };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => micro(), enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {} } });
  const jouer = (b64) => new Promise((ok) => { const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), pcm = new Int16Array(raw.buffer, 0, raw.length >> 1), buf = ctx.createBuffer(1, pcm.length, 24000), f = buf.getChannelData(0); for (let i = 0; i < pcm.length; i++) f[i] = pcm[i] / 32768; const s = ctx.createBufferSource(); s.buffer = buf; s.connect(sortie); s.onended = ok; s.start(); });
  // « … » suivi d'un nombre entre crochets : silence en ms, ex. « facture dix foie et [2500] quarante poulets »
  window.essaiParler = async (script) => { micro(); const parts = script.split(/\[(\d+)\]/); const sons = await Promise.all(parts.map((p, i) => (i % 2 ? null : dire(p.trim())))); for (let i = 0; i < parts.length; i++) { if (i % 2) await new Promise((r) => setTimeout(r, Number(parts[i]))); else if (sons[i]?.son) await jouer(sons[i].son); } return sons.filter(Boolean).map((s) => s.dit).join(' … '); };
  window.essaiPreparer = async (script) => { await Promise.all(script.split(/\[\d+\]/).map((p) => dire(p.trim()))); };
}
