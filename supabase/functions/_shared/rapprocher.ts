// Rapproche un nom écrit à la va-vite (« Le lagoon », « supermarché bayal », « 40 poulet ») du nom de la liste.
// Même fichier pour l'application, l'API et la fonction Supabase. Un doute n'est jamais tranché ici : il donne un choix à toucher.
export type Rapproche = { sur?: string; choix: string[]; approche?: boolean };

export const plat = (s: unknown) => String(s ?? "").toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const OUTILS = new Set("le la les l un une de du des d a au aux et en the demo chez pour mr mme monsieur madame ets sarl suarl".split(" "));
/** Sorte d'enseigne : aide à départager, ne désigne personne à elle seule. */
const GENRE = new Set(("restaurant resto boutique dibiterie boucherie alimentation superette supermarche marche hotel glacier poissonnerie " +
  "traders trading groupe societe entreprise magasin commerce grossiste depot client cliente carton cartons kg kilo kilos sac sacs caisse caisses piece pieces").split(" "));
const ABREGE: [RegExp, string][] = [[/\bresto\b/g, "restaurant"], [/\bboutik\b/g, "boutique"], [/\bdibi\b/g, "dibiterie"], [/\bsuper ?mark?et\b|\bsuper marche\b/g, "supermarche"], [/\bctns?\b/g, "carton"]];
const mots = (s: string) => {
  const t = ABREGE.reduce((x, [de, vers]) => x.replace(de, vers), plat(s)).split(" ").filter(Boolean), utiles = t.filter((w) => !OUTILS.has(w));
  return utiles.length ? utiles : t;
};
/** Lettres doublées et pluriel : « lagoon » et « lagon », « foies » et « foie ». */
const souple = (w: string) => { const x = w.replace(/(.)\1+/g, "$1"); return x.length > 3 ? x.replace(/[sx]$/, "") : x; };

function ecart(a: string, b: string): number {
  let avant = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const ligne = [i];
    for (let j = 1; j <= b.length; j++) ligne[j] = Math.min(avant[j] + 1, ligne[j - 1] + 1, avant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    avant = ligne;
  }
  return avant[b.length];
}
/** Comme ça s'entend : « Tchof » et « Thiof », « Djop » et « Diop », « la gonne » et « Lagon », « foix » et « foie ». */
export const son = (s: string): string => plat(s).replace(/ /g, "")
  .replace(/oeu|eu/g, "e").replace(/(?:tch|sch|ch|sh|th?i(?=[aeo])|ty(?=[aeo])|tj)/g, "S").replace(/(?:dj|di(?=[aeo])|dy(?=[aeo])|gi(?=[ao])|j)/g, "J").replace(/g(?=[eiy])/g, "J")
  .replace(/ph/g, "f").replace(/gu(?=[eiy])/g, "g").replace(/qu|ck|q|k/g, "k").replace(/c(?=[eiy])/g, "s").replace(/c/g, "k").replace(/h/g, "")
  .replace(/oi|owa|oua/g, "wa").replace(/eau|au|oo|ou|eo|u/g, "o").replace(/ai|ei|ay|ey/g, "e").replace(/y/g, "i").replace(/z/g, "s")
  .replace(/(.)\1+/g, "$1").replace(/(?<=.{3})[estxd]+$/, "");
/** Mots qui se ressemblent à l'oreille seulement : 2 même son, 1 un son d'écart. */
function audible(ecrit: string, vrai: string): number {
  if (/\d/.test(ecrit + vrai)) return 0;
  const a = son(ecrit), b = son(vrai);
  if (a.length < 3 || b.length < 3) return a === b && a.length > 1 ? 1 : 0;
  if (a === b) return a.length > 3 ? 2 : 1;
  return Math.min(a.length, b.length) >= 4 && ecart(a, b) === 1 ? 1 : 0;
}
/** 3 identique, 2 presque (accord, début du mot, une faute), 1 ressemblant : à confirmer, 0 autre mot. */
function proche(ecrit: string, vrai: string): number {
  if (ecrit === vrai) return 3;
  const a = souple(ecrit), b = souple(vrai);
  if (a === b) return a.length > 2 ? 2 : 0;
  if (/\d/.test(ecrit + vrai)) return 0;
  if (a.length >= 4 && b.startsWith(a)) return 2;
  const oreille = audible(ecrit, vrai);
  if (a[0] !== b[0] || Math.min(a.length, b.length) < 4) return oreille;
  const n = ecart(a, b), long = Math.min(a.length, b.length);
  // Quatre lettres : Fall et Sall, Diop et Diob sont des personnes différentes
  return Math.max(oreille, n === 1 ? (long >= 5 ? 2 : 1) : n === 2 && long >= 7 ? 1 : 0);
}

export function rapprocher(ecrit: unknown, noms: string[]): Rapproche {
  const texte = plat(ecrit);
  if (!texte) return { choix: [] };
  const nu = (s: string) => plat(s).replace(/\bdemo\b/g, "").replace(/ +/g, " ").trim();
  const meme = noms.filter((n) => plat(n) === texte);
  if (meme.length === 1) return { sur: meme[0], choix: [] };
  const presque = noms.filter((n) => nu(n) === nu(texte));
  if (presque.length === 1) return { sur: presque[0], choix: [] };
  if (presque.length) return { choix: presque.slice(0, 6) };

  const voulus = mots(texte);
  const juges = noms.map((nom) => {
    const siens = mots(nom);
    const notes = voulus.map((w) => ({ w, genre: GENRE.has(w), note: Math.max(0, ...siens.map((s) => proche(w, s))) }));
    return {
      nom, notes, propre: notes.filter((x) => !x.genre),
      total: notes.reduce((s, x) => s + x.note * (x.genre ? 0.3 : 1), 0),
      autreGenre: notes.some((x) => x.genre && !x.note) && siens.some((s) => GENRE.has(s)),
    };
  });
  const garder = (f: (j: (typeof juges)[number]) => boolean) => juges.filter(f).sort((a, b) => b.total - a.total);
  const paliers = [
    garder((j) => j.notes.every((x) => x.note === 3)),
    garder((j) => j.notes.every((x) => x.note >= 2)),
    garder((j) => j.propre.length > 0 && j.propre.every((x) => x.note >= 2)),
  ];
  for (const p of paliers) {
    if (p.length === 1 && p[0].propre.length && !p[0].autreGenre)
      return { sur: p[0].nom, choix: [], approche: p[0].notes.some((x) => x.note < 3) || undefined };
    if (p.length) return { choix: p.slice(0, 6).map((j) => j.nom) };
  }
  // Nom coupé ou collé à l'écoute : « la gonne », « Baye Alla », « moussadiop ». Jamais tranché sur un simple air de ressemblance.
  const colle = (s: string) => son(s.replace(/\bdemo\b/g, ""));
  const propres = texte.split(" ").filter((w) => !GENRE.has(w));
  const entier = colle((propres.length ? propres : [texte]).join(" "));
  const colles = entier.length < 4 ? [] : noms.map((nom) => ({ nom, sons: [nu(nom), ...mots(nom).filter((w) => !GENRE.has(w)), mots(nom).filter((w) => !GENRE.has(w)).join("")].map(colle) }));
  const pareil = colles.filter((x) => x.sons.includes(entier));
  if (pareil.length === 1) return { sur: pareil[0].nom, choix: [], approche: true };
  const voisins = pareil.length ? pareil : colles.filter((x) => x.sons.some((s) => s.length >= 4 && ecart(s, entier) === 1));
  return { choix: [...new Set([...voisins.map((x) => x.nom), ...garder((j) => j.propre.some((x) => x.note > 0)).map((j) => j.nom)])].slice(0, 4) };
}

/** Vrai si tout le texte est couvert par ce nom : « le supermarché bayal », pas « bayal me doit combien ». */
export function neDitQue(ecrit: string, nom: string): boolean {
  const siens = mots(nom);
  if (son(ecrit).length > 3 && siens.some((s) => !GENRE.has(s) && son(s) === son(ecrit))) return true;
  return mots(ecrit).every((w) => siens.some((s) => proche(w, s) >= 2) || GENRE.has(w));
}

/** Les produits se nomment en plusieurs langues : « twenty chicken », « gertogal », « res ». */
const TRADUIT: Record<string, string> = Object.fromEntries(Object.entries({ poulet: "chicken ginaar guinar ganaar guerte gertogal gertogol volaille", foie: "liver heenyere hegnere res", boeuf: "beef nag nagge", cuisse: "leg legs thigh thighs",
  aile: "wing wings", crevette: "shrimp shrimps prawn prawns sipax", queue: "tail tails", entier: "whole", fromage: "cheese", riz: "rice ceeb thieb maaro maro", lait: "milk", mouton: "lamb mutton xar mbaalu", agneau: "lamb", huile: "oil diw", sucre: "sugar", oignon: "onion onions soble" })
  .flatMap(([fr, autres]) => autres.split(" ").map((x) => [x, fr])));
const VAGUE = new Set("viande viandes poisson poissons fish meat yapp tew teewu liddi jen produit produits article articles marchandise truc bon bons beau beaux bien frais fraiche congele surgele gros grosse petit petite grand grande box boxes boite boites".split(" "));
const COMPTE = new Set(("deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize vingt trente quarante cinquante soixante cent cents mille demi two three four five seven eight nine ten twelve fifteen twenty thirty forty fifty hundred " +
  "benn naar niar nett niett neent nient juroom diouroom fukk fuk fouk teemeer sappo noogay didi tati nay jowi jeegoo").split(" "));
/** Le produit retenu porte-t-il les mots de la personne ? « Crevettes » n'est pas « Filet de thiof », « queue de bœuf » n'est pas « Foie de bœuf ». */
export function estDit(dit: string, nom: string): boolean {
  const siens = mots(nom).filter((w) => !/^\d/.test(w) && !GENRE.has(w));
  const tous = mots(dit).filter((w) => !/^\d/.test(w) && !GENRE.has(w) && !COMPTE.has(w)).map((w) => TRADUIT[w] ?? w);
  if (!tous.length || !siens.length) return true;
  const precis = tous.filter((w) => !VAGUE.has(w)), voulus = precis.length ? precis : tous;
  const est = (w: string) => siens.some((s) => proche(w, s) > 0);
  if (est(voulus[0]) || voulus.some((w) => proche(w, siens[0]) > 0)) return true;
  const entier = son(voulus.join(""));
  return siens.some((s) => son(s).length > 2 && ecart(son(s), entier) <= (entier.length > 4 ? 1 : 0));
}
/** Ce seul mot désigne-t-il ce produit ? « carton » ou « viande » n'en désignent aucun. */
export const nomme = (mot: string, nom: string): boolean => {
  const w = TRADUIT[plat(mot)] ?? plat(mot);
  return w.length > 2 && !OUTILS.has(w) && !GENRE.has(w) && !VAGUE.has(w) && mots(nom).some((s) => !/^\d/.test(s) && !GENRE.has(s) && proche(w, s) > 0);
};
