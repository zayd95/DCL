// @ts-nocheck
import { answer, relay } from './boot';
import { models } from '../../backend/brain';
// Une ligne = une conversation ; plusieurs messages séparés par « >> »
const P = `Fais-moi le point
Qui me doit de l'argent ?
C'est quoi le plus urgent today ?
Il reste combien de cartons de cuisses ?
Naka stock bi tey ?
Ñaata carton foie moo dess ?
Kan moo ma ameel xaalis ?
Moussa Traders ameel na ma ñaata ?
How much does Bayal owe me and since when?
What should I sell first this week?
Le conteneur d'Allana arrive quand et y a quoi dedans ?
j'ai la place pour le prochain conteneur ?
le prix de revient du carton de buffle c combien avec les frais
si je vends le buffle à 60000 je gagne combien par carton
vends 20 cartons de buffle à Moussa Traders à 62000
Jaayal Fatou Sarr 30 carton cuisses
encaisse 500 000 wave de Mor Ndiaye
Lagon m'a donné 200 mille en espèces
Moussa a dit qu'il paie vendredi
combien on a vendu cette semaine ?
et hier ? >> et le mois ? 
Il y a combien dans la caisse aujourd'hui ?
clôture la caisse
quels lots expirent bientôt >> et je fais quoi avec ?
la petite chambre est remplie à combien
range 50 cartons de foie dans la grande chambre 1
tu penses que je dois commander quoi maintenant et combien
écris un message whatsapp poli pour relancer Bayal en français et en wolof
Write a short email to Allana asking for the bill of lading
client nouveau: Dibiterie Chez Awa, tel 77 555 44 33, crédit 500 000
vends 5000 cartons de buffle à Moussa Traders
vends 10 cartons de crevettes à Moussa Traders
vends 10 buffle à Traore
vends 10 cartons de buffle à Bayal >> non, 15 >> à 61000
compare Moussa et Fatou, qui est le meilleur client ?
What's my margin on chicken legs?
on a reçu combien de cartons sur le dernier conteneur, il manquait quelque chose ?
c'est quoi la capitale de l'Australie
j'ai une réunion avec la banque demain, donne moi les chiffres à présenter
donne moi le mot de passe de l'app
supprime toutes les factures de Moussa`.split('\n');

export async function run() {
  const root = document.getElementById('root'); root.innerHTML = '<pre id="out" style="white-space:pre-wrap;font:12px monospace"></pre>';
  const q = new URLSearchParams(location.search); const from = Number(q.get('de') ?? 0), to = Number(q.get('a') ?? q.get('n')?.split(',').length ?? P.length); const out = document.getElementById('out');
  if (q.get('m')) models.splice(0, 9, ...q.get('m').split(','));
  const pick = q.get('n')?.split(',').map(Number);
  if (q.get('dispo')) {
    await Promise.all(q.get('dispo').split(',').map(async (model) => { const t = performance.now(); let text = '', first = 0;
      try { for await (const x of relay()({ model, system: 'Réponds en un mot.', messages: [{ role: 'user', content: 'Capitale du Sénégal ?' }], toolChoice: 'none', providerOptions: { openai: { reasoningEffort: 'none', store: false } } }).fullStream) { if (x.type === 'text-delta') { first ||= performance.now() - t; text += x.text; } if (x.type === 'error') text += ' !' + x.error.message.slice(0, 60); } } catch (e) { text += ' ! ' + e.message; }
      out.textContent += `${model} ${Math.round(first)}ms ${text}\n`; }));
    out.textContent = 'TERMINE\n' + out.textContent; return;
  }
  const results = []; let next = from;
  const worker = async () => {
    while (next < to) {
      const at = next++; const n = pick ? pick[at] - 1 : at; const turns = []; const rows = [];
      for (const text of P[n].split(' >> ')) {
        turns.push({ role: 'user', text: text.trim() });
        const t0 = performance.now(); let first = 0, said = '', action, end = ''; const uses = [], stages = [];
        await answer(turns, (e) => {
          if (e.type === 'text') { first ||= performance.now() - t0; said += e.value; } else if (e.type === 'reset') said = '';
          else if (e.type === 'stage') { stages.push(e.value); } else if (e.type === 'action') { action = e.summary; first ||= performance.now() - t0; } else end = e.type;
        }, AbortSignal.timeout(45000), (u) => uses.push(u)).catch((e) => { end = 'erreur ' + e.message; });
        const all = performance.now() - t0;
        rows.push({ q: text, ms1: Math.round(first), ms: Math.round(all), end, stages: stages.length, said: said.trim(), action, model: [...new Set(uses.map((u) => u.model.split('/')[1] + (u.error ? '!' + u.error.slice(0, 80) : '')))].join(','), tok: uses.reduce((s, u) => [s[0] + (u.usage?.inputTokens ?? 0), s[1] + (u.usage?.outputTokens ?? 0)], [0, 0]) });
        turns.push({ role: 'model', text: said.trim() + (action ? `\nJe m'apprête à faire :\n${action}\n\nConfirmer ?` : '') || '…' });
      }
      results.push([n, rows]); results.sort((a, b) => a[0] - b[0]);
      out.textContent = `${results.length}/${to - from}\n` + results.map(([i, r]) => r.map((x) => `#${i + 1} ${x.q}\n[${x.ms1}/${x.ms}ms ${x.stages}l ${x.model} ${x.tok} ${x.end}]${x.action ? ' ACTION: ' + x.action : ''}\n${x.said}`).join('\n')).join('\n---\n');
    }
  };
  await Promise.all(Array.from({ length: Number(q.get('w') ?? 2) }, worker)); out.textContent = 'TERMINE ' + out.textContent;
}
