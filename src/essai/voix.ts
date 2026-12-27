// @ts-nocheck
import { key } from './boot';
/** Page d'essai : une ligne = une phrase à faire dire, puis à faire entendre. */
export const appel = async (b) => { const r = await fetch('/api/voix-essai', { method: 'POST', headers: { 'content-type': 'application/json', 'x-essai': key }, body: JSON.stringify(b) }); return r.ok ? r.json() : { erreur: 'relais ' + r.status }; };
const sons = new Map();
export async function dire(...a) { let x; for (let i = 0; i < 4; i++) { x = await direUneFois(...a); if (x.son && !/d.accord|voici|script|bien s.r/i.test(x.dit)) return x; sons.clear(); } return x; }
async function direUneFois(texte, ton = 'Homme d’affaires de Dakar au téléphone, accent sénégalais, débit naturel.', voix = 'cedar') {
  const cle = voix + ton + texte; if (sons.has(cle)) return sons.get(cle);
  const r = await appel({ son: true, config: { voice: voix, outputModalities: ['audio'], instructions: 'Moteur de synthèse vocale. Tu prononces uniquement le SCRIPT reçu, dès le premier mot, sans introduction ni commentaire, sans corriger les répétitions, hésitations ou fautes. ' + ton, turnDetection: { type: 'disabled' } },
    etapes: [{ attendre: 'session-updated', ms: 6000 }, { envoi: { type: 'response-create', options: { instructions: 'Prononce uniquement ce SCRIPT, tel quel, puis tais-toi. ' + ton + '\nSCRIPT : ' + texte } } }, { attendre: 'response-done', ms: 40000 }] });
  const dit = r.journal?.filter((e) => e.type === 'audio-transcript-done').map((e) => e.transcript).join(' ');
  const x = { son: r.son, dit, secondes: r.son ? r.son.length * 0.75 / 48000 : 0, erreur: r.erreur ?? (r.son ? undefined : JSON.stringify(r).slice(0, 600)) };
  if (r.son) sons.set(cle, x); return x;
}
export async function run() {
  const root = document.getElementById('root');
  root.innerHTML = '<textarea id="s" aria-label="script" style="width:100%;height:120px"></textarea><button id="go">Lancer</button><pre id="out" aria-label="resultat" style="white-space:pre-wrap;font:12px monospace"></pre>';
  const out = document.getElementById('out');
  document.getElementById('go').onclick = async () => {
    out.textContent = 'EN COURS'; const lignes = [];
    try { await new Function('dire', 'appel', 'log', 'return (async()=>{' + document.getElementById('s').value + '})()')(dire, appel, (x) => { lignes.push(typeof x === 'string' ? x : JSON.stringify(x)); out.textContent = 'EN COURS\n' + lignes.join('\n'); }); }
    catch (e) { lignes.push('ERREUR ' + e.message); }
    out.textContent = 'TERMINE\n' + lignes.join('\n');
  };
}
