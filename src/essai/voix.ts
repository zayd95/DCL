// @ts-nocheck
import { key } from './boot';
/** Page d'essai : une ligne = une phrase à faire dire, puis à faire entendre. */
export const appel = async (b) => { const r = await fetch('/api/voix-essai', { method: 'POST', headers: { 'content-type': 'application/json', 'x-essai': key }, body: JSON.stringify(b) }); return r.ok ? r.json() : { erreur: 'relais ' + r.status }; };
const sons = new Map();
export async function dire(texte, ton = 'Homme d’affaires de Dakar au téléphone, accent sénégalais, débit naturel.', voix = 'cedar') {
  const cle = voix + ton + texte; if (sons.has(cle)) return sons.get(cle);
  const r = await appel({ son: true, config: { voice: voix, outputModalities: ['audio'], instructions: 'Tu es un comédien de doublage. Tu lis à voix haute le texte donné, mot pour mot, sans rien ajouter, corriger ni commenter. Garde les répétitions, les hésitations et les fautes. « … » est un silence de deux secondes. ' + ton, turnDetection: { type: 'disabled' } },
    etapes: [{ attendre: 'session-updated', ms: 6000 }, { envoi: { type: 'response-create', options: { instructions: 'Lis exactement, mot pour mot, avec les hésitations et les répétitions : « ' + texte + ' ». ' + ton } } }, { attendre: 'response-done', ms: 40000 }] });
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
