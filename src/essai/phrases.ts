// @ts-nocheck
import { answer, relay } from './boot';
import { models } from '../../backend/brain';
// Une ligne = une conversation ; plusieurs messages séparés par « >> »
const P = `Fais une facture de 10 foie et 40 poulet >> Le lagoon >> No. facture le au supermarché bayal >> J'ai dit 10 foie et 40 poulet
Facture 10 foie et 40 poulet pour le lagoon
vends 10 cartons de foie et 40 de poulet au supermarché bayal >> ajoute 5 thiof >> non 45 poulet >> enlève le foie
Jaayal lagoon 5 carton foie ak 3 emmental
vends 10 buffle à Moussa
facture à Babacar 3 tilapia à 8500
vends 10 foie à Traore
invoice Bayal 10 liver and 40 chicken
vends 200 kg de foie à Moussa
10 foie à Moussa et 5 poulet à Babacar
vends tout le stock de tilapia à Moussa
Moussa a pris 10 foie, il a payé 100 000 en espèces
Lagoon me doit combien ?
fais une facture >> pour bayal >> 10 foie et 40 poulet
Facture 10 foie à bayal >> le stock de poulet c combien ? >> ok mets en 40
vends 10 foie à bayal >> et 5 thiof pour Ndiaye
combien coûteraient 10 foie et 40 poulet ?`.split('\n');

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
      const at = next++; const n = pick ? pick[at] - 1 : at; const turns = []; const rows = []; let ouverte;
      for (const text of P[n].split(' >> ')) {
        turns.push({ role: 'user', text: text.trim() });
        const t0 = performance.now(); let first = 0, said = '', action, end = ''; const uses = [], stages = [];
        await answer(turns, (e) => {
          if (e.type === 'text') { first ||= performance.now() - t0; said += e.value; } else if (e.type === 'reset') said = '';
          else if (e.type === 'ventes') { action = e.texte + ' ' + JSON.stringify(e.ventes.map((v) => ({ c: v.client, dit: v.dit, choix: v.choix, l: v.lignes.map((l) => [l.sku, l.qte, l.prix, l.dit, l.choix?.length]) }))); said = ''; ouverte = e.ventes.length === 1 ? e.ventes[0] : undefined; first ||= performance.now() - t0; } else if (e.type === 'stage') { stages.push(e.value); } else if (e.type === 'action') { action = e.summary; first ||= performance.now() - t0; } else end = e.type;
        }, AbortSignal.timeout(45000), (u) => uses.push(u), ouverte).catch((e) => { end = 'erreur ' + e.message; });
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
