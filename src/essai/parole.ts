// @ts-nocheck
import { answer } from './boot';
import { models } from '../../backend/brain';
const vente = (c, lignes, plus = {}) => ({ c, lignes, ...plus });
/** [phrases telles que transcrites, attendu]. lignes : [début du nom, quantité] ; quantité tableau = choix à toucher. */
export const DITS = [
  ['Euh… facture… facture dix, dix cartons de foie, non, douze, douze cartons, et euh… quarante poulets pour, pour le lagon.', vente('Lagon', [['Foie', 12], ['Cuisse', 40]])],
  ['Ça coûte dix fois et quarante poulets pour le lagon.', vente('Lagon', [['Foie', 10], ['Cuisse', 40]])],
  ['Lagon là foie dix.', vente('Lagon', [['Foie', 10]])],
  ['Cartons quinze thiof boucherie Ndiaye mets.', vente('Ndiaye', [['Filet', 15]])],
  ['Vends vends cinq cinq carton de de tchof à à la gonne.', vente('Lagon', [['Filet', 5]])],
  ['Jàyal lagoon ñaar fukkar ton fowa ak juróom kar ton tyeof.', vente('Lagon', [['Foie', 20], ['Filet', 5]])],
  ['Jaayal Bayal fukk ak ñaar carton ginaar, déedéet, fukk ak juróom.', vente('Bayal', [['Cuisse', 15]])],
  ['Mi yidi yeeyude sappo carton e jowi gertogal to Moussa.', vente('Moussa', [['Cuisse', 15]])],
  ['Yeeyan Lagon noogay carton teewu heen, euh foie, noogay foie.', vente('Lagon', [['Foie', 20]])],
  ['Sell e ten cartons of liver to Moussa, no, fifteen, fifteen cartons, cash.', vente('Moussa', [['Foie', 15]], { paye: -1 })],
  ['Baye Alla supermarché, foie, dix cartons, vingt-cinq mille, il a payé la moitié.', vente('Bayal|', [['Foie', 10, 25000]], { payeChoix: true })],
  ['Facture dix douze cartons de foie pour Bayal.', vente('Bayal', [['Foie', [10, 12]]])],
  ['Fais une facture de foie pour Moussa.', vente('Moussa', [['Foie', 0]])],
  ['Vends dix foie à Traoré.', vente('', [['Foie', 10]])],
  ['Moosa jok dix cartons emmental à huit mille.', vente('?', [['Emmental', 10, 8000]])],
  ['Facture deux cents kilos de foie pour Ndiaye, je crois.', vente('Ndiaye', [['Foie', 10]])],
  ['Dix foie pour Lagon. >> non non pardon, quinze. >> ajoute euh ajoute cinq thiof. >> c’est pour Bayal en fait.', vente('Bayal', [['Foie', 15], ['Filet', 5]])],
  ['Dix foie et quarante poulets pour Lagon. >> enlève, enlève le le poulet.', vente('Lagon', [['Foie', 10]])],
  ['Lagoon ameel na ma ñaata ?', { t: /11.?300.?000/ }],
  ['La guune, il me doit euh… il me doit combien là ?', { t: /11.?300.?000/ }],
  ['Combien combien il reste le le foie ?', { t: /\d+ ?cartons?/ }],
  ['No foti foie heddii e stock ?', { t: /\d/ }],
  ['Moussa a versé, a versé cent, non, cent cinquante mille, Wave.', { op: 'encaissement_client', a: { montant_fcfa: 150000 } }],
  ['Moussa a payé quelque chose hier, note.', { pasOp: true }],
  ['Ndiaye fey na téeméeri junni.', { choix: true }],
  ['Alors euh voilà quoi, fais-moi, comment dire, le point.', { t: /./ }],
  ['Transfère vingt poulets de Foire, non, d’Almadies à Foire.', { opOuChoix: true }],
  ['C’est quoi qui va périmer là bientôt bientôt ?', { t: /thiof/i }],
];
/** Deuxième lot, écrit après les corrections : jamais utilisé pour régler quoi que ce soit. */
export const AUTRES = [
  ['Mets-moi, mets-moi là, hachée, huit, huit cartons, pour Bayal supermarché là.', vente('Bayal', [['Viande', 8]])],
  ['Pour Moussa euh trente emmental, pardon, vingt emmental, et dix, dix hachés.', vente('Moussa', [['Emmental', 20], ['Viande', 10]])],
  ['Foix cinq, poulets six, tchoff sept, boucherie Niaye.', vente('Ndiaye', [['Foie', 5], ['Cuisse', 6], ['Filet', 7]])],
  ['Give Lagon twenty chicken, euh wait, twenty five chicken and three thiof.', vente('Lagon', [['Cuisse', 25], ['Filet', 3]])],
  ['Joxal Moussa juróom ñaar carton foie, wave la fey.', vente('Moussa', [['Foie', 7]], { paye: -1 })],
  ['Yeeyan Bayal capanɗe tati carton gertogal e jeegoo carton foie.', vente('Bayal', [['Cuisse', 30], ['Foie', 6]])],
  ['Il veut combien déjà, le Lagon, ah oui, douze foie, à vingt-sept mille le carton.', vente('Lagon', [['Foie', 12, 27000]])],
  ['Quarante, non quatorze poulets, quatorze, pour la boucherie.', vente('Ndiaye', [['Cuisse', 14]])],
  ['Vends six ou sept foie à Moussa.', vente('Moussa', [['Foie', [6, 7]]])],
  ['Dix foie pour Babakar. >> euh attends, attends, le prix c’est vingt-quatre mille cinq cents.', vente('Babacar', [['Foie', 10, 24500]])],
  ['Neuf thiof Lagon. >> ñett rek.', vente('Lagon', [['Filet', 3]])],
  ['Qui qui me doit, me doit beaucoup là ?', { t: /Lagon/ }],
  ['Ana poulet yi, ñaata moo dess ?', { t: /250|\d+ ?cartons/ }],
  ['Combien j’ai, j’ai vendu euh aujourd’hui ?', { t: /11.?300.?000|vent/i }],
  ['Encaisse Bayal deux cent, deux cent cinquante mille espèces.', { op: 'encaissement_client', a: { montant_fcfa: 250000 } }],
  ['Le client là, il a donné cent mille.', { opOuChoix: true }],
  ['Moussa yobbii teemedere wuluure.', { opOuChoix: true }],
  ['Jette, enfin, cinq cartons foie sont abîmés, enlève.', { opOuChoix: true }],
];
/** Troisième lot : produits absents du catalogue ou mal nommés, à voix haute. */
export const PRODUITS = [
  ['Jaayal Bayal fukk karton crevettes ak juróom queue de bœuf.', { absents: 2 }],
  ['Vends vingt cartons de crevettes à Moussa.', { absents: 1 }],
  ['Pour Lagon, dix foie et cinq agneau.', { absents: 1 }],
  ['Facture six ailes de poulet boucherie Ndiaye.', { absents: 1 }],
  ['Give Moussa ten chicken and four liver.', vente('Moussa', [['Cuisse', 10], ['Foie', 4]])],
  ['Yeeyan Bayal sappo carton gertogal.', vente('Bayal', [['Cuisse', 10]])],
];
const juger = (a, r) => {
  if (a.lignes) {
    const v = r.ventes?.at(-1); if (!v || r.ventes.length !== 1) return 'pas une vente unique';
    if (a.c.endsWith('|')) { if (!v.client.includes(a.c.slice(0, -1)) && !v.choix?.some((x) => x.includes(a.c.slice(0, -1)))) return `client ${v.client || v.choix}`; } else if (a.c === '?' ? v.client && !/Moussa/.test(v.client) : a.c ? !v.client.includes(a.c) : v.client) return `client ${v.client || v.choix}`;
    if (v.lignes.length !== a.lignes.length) return 'lignes ' + v.lignes.length;
    for (const [nom, q, prix] of a.lignes) {
      const l = v.lignes.find((x) => (x.nom || x.choix?.map((y) => y.nom).join() || '').includes(nom)); if (!l) return 'manque ' + nom;
      if (Array.isArray(q) ? l.qte || JSON.stringify(l.quantites) !== JSON.stringify(q) : l.qte !== q) return `${nom} ${l.qte} ${l.quantites ?? ''}`;
      if ((prix ?? undefined) !== (l.prix ?? undefined)) return `prix ${l.prix} ${l.prixChoix ?? ''}`;
    }
    if (a.paye && v.paye !== a.paye) return 'paye ' + v.paye; if (a.payeChoix && !v.payeChoix) return 'moitié perdue'; return '';
  }
  if (a.absents) { const n = r.ventes?.at(-1)?.lignes.filter((l) => !l.sku).length; return n === a.absents || (!r.ventes && !r.action) ? '' : `remplacé : ${r.voix ?? ''}`; }
  if (a.t) return r.ventes || r.action ? 'écriture non voulue' : a.t.test(r.said) ? '' : 'réponse';
  if (a.op) return r.action && Object.values(a.a).every((x) => r.action.includes(String(x).replace(/\B(?=(\d{3})+$)/g, ' ')) || r.action.replace(/\s/g, '').includes(String(x))) ? '' : 'opération';
  if (a.pasOp) return r.action || r.ventes ? 'écriture non voulue' : '';
  if (a.choix) return r.choix ? '' : 'pas de choix';
  if (a.opOuChoix) return r.action || r.choix || /\?/.test(r.said) ? '' : 'rien';
};
export async function run() {
  const root = document.getElementById('root'); root.innerHTML = '<pre id="out" aria-label="resultat" style="white-space:pre-wrap;font:12px monospace"></pre>'; const out = document.getElementById('out');
  const q = new URLSearchParams(location.search); const LOT = q.get('lot') === '3' ? PRODUITS : q.get('lot') === '2' ? AUTRES : DITS; if (q.get('m')) models.splice(0, 9, ...q.get('m').split(','));
  const n = q.get('n')?.split(',').map((x) => Number(x) - 1) ?? LOT.map((_, i) => i); const voix = q.get('sans') !== '1'; const res = []; let at = 0;
  const travail = async () => { while (at < n.length) {
    const i = n[at++], [dit, attendu] = LOT[i]; const turns = []; let ouverte, r, uses = []; const t0 = performance.now();
    for (const text of dit.split(' >> ')) {
      r = { said: '' }; turns.push({ role: 'user', text });
      await answer(turns, (e) => { if (e.type === 'text') r.said += e.value; else if (e.type === 'reset') r.said = ''; else if (e.type === 'ventes') { r.ventes = e.ventes; r.said = ''; r.voix = e.voix; ouverte = e.ventes.length === 1 ? e.ventes[0] : undefined; } else if (e.type === 'choix') r.choix = [e.question, ...e.choix]; else if (e.type === 'action') r.action = e.summary; else if (e.type === 'error' || e.type === 'handoff') r.fin = e.type; },
        AbortSignal.timeout(45000), (u) => uses.push(u), ouverte, voix).catch((e) => { r.fin = e.message; });
      turns.push({ role: 'model', text: r.said || r.voix || r.choix?.join(' ') || r.action || '…' });
    }
    const faute = r.fin ? r.fin : juger(attendu, r);
    res.push([i, `${faute ? 'NON ' + faute : 'OK'} #${i + 1} ${Math.round(performance.now() - t0)}ms ${[...new Set(uses.map((u) => u.model.split('/')[1] + (u.error ? '!' : '')))]} « ${dit} »\n    ${r.voix ?? ''}${r.choix ? 'CHOIX ' + r.choix.join(' | ') : ''}${r.action ? 'ACTION ' + r.action : ''}${r.said.slice(0, 260)}`]);
    out.textContent = `${res.length}/${n.length}\n` + res.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('\n');
  } };
  await Promise.all(Array.from({ length: Number(q.get('w') ?? 3) }, travail));
  out.textContent = `TERMINE ${res.filter((x) => x[1].startsWith('OK')).length} sur ${res.length}\n` + out.textContent;
}
