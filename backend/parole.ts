// Ce qui se dit au micro : hésitations, répétitions, corrections, nombres en français, wolof, pular et anglais.
// Rien n'est deviné ici : un nombre qui n'a pas été entendu clairement devient un choix à toucher.
import { fcfa } from './format.js';
import { estDit, nomme, plat, rapprocher } from './rapprocher.js';
import type { LigneVente, Produit, Vente } from './vente.js';

/** Sans accents, avec les lettres du wolof et du pular ramenées à l'alphabet courant. */
export const oreille = (s: unknown) => plat(String(s ?? '').replace(/[ɗƊ]/g, 'd').replace(/[ɓƁ]/g, 'b').replace(/[ƴƳ]/g, 'y').replace(/[ŋŊñÑ]/g, 'n'));
const EUH = /^(?:e+u*h+|heu+|hum+|hm+|mm+|ah+|oh+|ben|bah|bon|voila|genre|quoi|attends?|donc|alors|enfin|disons|tu vois|you know|uh+|um+|er+m+|well|like|wai|waye)$/;
export const CORRIGE = /\b(?:non|no|nan|pardon|desole|plutot|je veux dire|je voulais dire|en fait|finalement|corrige|correction|excuse|sorry|i mean|actually|rather|deedeet|dedet|deet|baal ma|alaa|ala|hanaa)\b/;

/** « dix, dix cartons » → « dix cartons », « pou- poulet » → « poulet », « euh » retiré. Sert aux raccourcis, jamais à ce qui est montré. */
export function sansBegaiement(texte: string): string {
  const mots = texte.replace(/…|\.{2,}/g, ' ').split(/\s+/).filter(Boolean);
  const sortie: string[] = [];
  const nu = (m: string) => oreille(m);
  for (let i = 0; i < mots.length; i++) {
    const m = mots[i], n = nu(m), suivant = nu(mots[i + 1] ?? '');
    if (!n || EUH.test(n)) continue;
    // Mot commencé puis repris : « pou- poulet », « fac facture »
    if (/[a-z]/.test(n) && suivant !== n && (/[-–—]$/.test(m) ? suivant.startsWith(n) : n.length >= 3 && n.length <= 4 && suivant.length > n.length + 2 && suivant.startsWith(n) && !/^(?:pour|cent|cinq|sept|huit|neuf|dix|par)$/.test(n))) continue;
    sortie.push(m);
    // Groupe de un à quatre mots redit aussitôt
    for (let k = 4; k >= 1; k--) {
      const a = sortie.slice(-2 * k, -k).map(nu), b = sortie.slice(-k).map(nu);
      if (a.length !== k || a.join(' ') !== b.join(' ')) continue;
      // « 200 200 » peut être un seul nombre, « 000 000 » aussi
      if (b.every((x) => /^\d{3}$/.test(x)) || b.every((x) => /^(?:cent|mille|million)$/.test(x))) continue;
      sortie.splice(-k); break;
    }
  }
  return sortie.join(' ');
}

type Sorte = 'u' | 'd' | 'c' | 'm' | 'M';
const L: Record<string, [Sorte, number]> = {};
const poser = (sorte: Sorte, liste: Record<string, number>) => { for (const [mots, n] of Object.entries(liste)) for (const m of mots.split(' ')) L[m] ??= [sorte, n]; };
// Français et anglais
poser('u', { 'un une one': 1, 'deux two': 2, 'trois three': 3, 'quatre four': 4, 'cinq five': 5, six: 6, 'sept seven': 7, 'huit eight': 8, 'neuf nine': 9, 'dix ten': 10, 'onze eleven': 11, 'douze twelve douzaine dozen': 12,
  'treize thirteen': 13, 'quatorze fourteen': 14, 'quinze fifteen quinzaine': 15, 'seize sixteen': 16, seventeen: 17, eighteen: 18, nineteen: 19, dizaine: 10, vingtaine: 20, trentaine: 30, quarantaine: 40, cinquantaine: 50, soixantaine: 60, centaine: 100 });
poser('d', { 'vingt vingts twenty': 20, 'trente thirty': 30, 'quarante forty fourty': 40, 'cinquante fifty': 50, 'soixante sixty': 60, 'septante seventy': 70, 'huitante octante eighty': 80, 'nonante ninety': 90 });
poser('c', { 'cent cents hundred': 100 }); poser('m', { 'mille mil thousand': 1000 }); poser('M', { 'million millions': 1e6, 'milliard milliards billion': 1e9 });
// Wolof (et l'écriture qu'en donne une oreille française)
poser('u', { 'benn ben bena': 1, 'naar niaar gnaar nyaar niar gnar naari niari gnari': 2, 'nett niett gnett nyett netti nietti gnetti': 3, 'neent nient niente gnent neenti nienti': 4, 'juroom jurom juroomi diouroom diourom djouroom djourom dierom dieurom durom': 5, 'fukk fuk fouk foukk fukki fouki foukki': 10, 'fanweer fanwer': 30 });
poser('c', { 'teemeer temeer teemer temer temere teemeeri temeri tamer': 100 }); poser('m', { 'junni juni djouni diouni junne djoune joony junniy': 1000 });
// Pular du Fouta et pulaar du Sénégal
poser('u', { 'goo gooto goto gootel': 1, 'didi': 2, 'tati': 3, 'nay nayi': 4, 'jowi jooyi joyi djowi diowi jovi jowe dioui': 5, 'jeegoo jeegom jego jegom djego': 6, 'jeedidi jedidi djedidi': 7, 'jeetati jetati djetati': 8, 'jeenay jenay djenay': 9, 'sappo sappoo sapo': 10, 'noogay nogay noogaas nogas nogaye': 20 });
poser('c', { 'teemedere temedere teemedde temedde keme': 100 }); poser('m', { 'ujunere oudjounere ujunaaji wuluure wulure wouloure guluuje guluje': 1000 });
// Transcriptions vues à l'essai : « fukkar ton » (fukk carton), « juróom kar ton »
// « Jérôme cartons » (juróom), « phoque » (fukk) : ce qu'une oreille française écrit
const OREILLE: [RegExp, string][] = [[/\bjerome(?= (?!virg|et |ak |a |pour )[a-z]{3})/g, 'juroom'], [/\b(?:phoque|fouque|fuck|funk)s?\b/g, 'fukk'], [/\b(fuk+|fouk+)(?:a?r|at|ay)\b/g, 'fukk'], [/\bkar(?: ?t[oa]ngu?e?|to|tons?)?\b|\bcart(?:aux|ong|o)\b/g, 'carton'], [/\bcarton ton\b/g, 'carton']];
const WOLOF = /^(?:naar|niaar|gnaar|nyaar|naari|niari|nett|niett|netti|neent|nient|juroom|jurom|diouroom|djouroom|fukk|fuk|fouk|foukk|fukki|teemeer|temeer|temer|junni|juni|djouni|diouni|fanweer)/;
const DIZAINE_FF = /^(?:capande|cappande|tyapande|thiapande|capandje)$/;
const LIEN = /^(?:et|ak|and|e|ey|i)$/;

const decoupe = (texte: string) => OREILLE.reduce((x, [de, vers]) => x.replace(de, vers), oreille(String(texte).replace(/(\d)[.,](?=\d{3}(?!\d))/g, '$1 ').replace(/(\d)[.,](\d{1,2})(?!\d)/g, '$1virgule$2')
  .replace(/(\d)([a-zA-Z])/g, (_, a, b) => (b === 'v' ? a + b : `${a} ${b}`))
  // La ponctuation sépare deux nombres : « deux cent, deux cent cinquante mille »
  .replace(/[,;:!?…]|\.(?=\s|$)/g, ' virg '))).split(' ');
export type Nombre = { n: number; debut: number; fin: number; /** le mot qui suit : « kg », « cartons » */ apres: string; /** dit en wolof : une somme se compte alors souvent par cinq francs */ wolof?: boolean };
/** Tous les nombres entendus, dans l'ordre. « 10 000 », « dix mille », « ñaar fukk ak juróom » et « capanɗe tati » n'en font qu'un chacun. */
export function nombres(texte: string): Nombre[] {
  const mots = decoupe(texte);
  const sortie: Nombre[] = [];
  let i = 0;
  while (i < mots.length) {
    const debut = i;
    let total = 0, bloc = 0, vu = false, dernier = '', wolof = false;
    for (; i < mots.length; i++) {
      const m = mots[i];
      if (/^\d+virgule\d+$/.test(m)) { if (vu) break; bloc = Number(m.replace('virgule', '.')); vu = true; dernier = 'x'; continue; }
      if (/^\d+$/.test(m)) {
        // « 10 000 » : un seul nombre ; « 10 12 » : deux
        if (!vu) { bloc = Number(m); dernier = m.length <= 3 ? 'n' : 'N'; vu = true; continue; }
        if (dernier === 'n' && /^\d{3}$/.test(m)) { bloc = bloc * 1000 + Number(m); continue; }
        break;
      }
      if (vu && LIEN.test(m) && L[mots[i + 1] ?? '']) { const [s, v] = L[mots[i + 1]]; if (dernier !== 'n' && dernier !== 'N' && suite(dernier, s, v, bloc, m)) continue; break; }
      if (DIZAINE_FF.test(m) && L[mots[i + 1] ?? '']?.[0] === 'u') { if (vu && dernier !== 'c' && dernier !== 'm') break; bloc += 10 * L[mots[++i]][1]; vu = true; dernier = 'd'; continue; }
      const x = L[m];
      if (!x) break;
      const [s, v] = x;
      // « deux cent deux cent cinquante mille » : le deuxième « deux » ouvre un autre nombre
      if (s === 'c' && vu && dernier === 'u' && bloc % 1000 > 100 && L[mots[i - 1]]?.[0] === 'u' && L[mots[i - 2] ?? '']?.[0] === 'c') { bloc -= L[mots[i - 1]][1]; i--; break; }
      if (vu && !suite(dernier, s, v, bloc, '')) break;
      wolof ||= WOLOF.test(m);
      if (s === 'c') { const u = bloc % 1000; bloc = bloc - u + (u || 1) * 100; }
      else if (s === 'm' || s === 'M') { total += (bloc || 1) * v; bloc = 0; }
      // « ñaar fukk » = 20, « quatre-vingts » = 80
      else if (v === 10 && s === 'u' && /^(?:fuk|fouk)/.test(m) && bloc % 100 > 0 && bloc % 100 < 10) bloc += (bloc % 100) * 9;
      else if (v === 20 && /^vingt/.test(m) && bloc % 100 === 4) bloc += 76;
      else bloc += v;
      vu = true; dernier = s === 'u' ? (v >= 10 ? 'D' : 'u') : s;
    }
    if (vu) sortie.push({ n: total + bloc, debut, fin: i, apres: mots.slice(i).find((x) => x !== 'virg') ?? '', ...(wolof ? { wolof } : {}) });
    else i++;
  }
  // « un », « une » : le plus souvent un article
  return sortie.filter((x) => !(x.n === 1 && /^(?:un|une|one|ben|e)$/.test(mots[x.debut]) && x.fin === x.debut + 1 && !/^(?:carton|cartons|sac|sacs|kg|kilo|kilos|tonne|tonnes|piece|pieces|caisse|caisses|million|box)$/.test(x.apres)));
}
/** Ce mot continue-t-il le nombre commencé ? « dix sept » oui, « dix douze » non. */
function suite(dernier: string, s: Sorte, v: number, bloc: number, lien: string): boolean {
  const bas = bloc % 100;
  if (s === 'c') return bloc % 1000 < 10 && (dernier === 'u' || dernier === 'm' || dernier === 'M' || dernier === 'n');
  if (s === 'm' || s === 'M') return bloc > 0 || dernier === 'm';
  if (dernier === 'n' || dernier === 'N' || dernier === 'x') return false;
  if (dernier === 'c' || dernier === 'm' || dernier === 'M') return true;
  if (s === 'd') return v === 20 && bas === 4 && !lien;
  // Après une dizaine : unités, et 10 à 19 après soixante et quatre-vingt
  if (dernier === 'd') return v < 10 || ((bas === 60 || bas === 80) && v < 20);
  if (dernier === 'D') return v < 10 && bas % 10 === 0;
  // « ñaar fukk », « juróom benn »
  return (v === 10 && bas < 10) || (bas === 5 && v < 5);
}

const sauf = (mots: string[]) => mots.every((m) => !m || m === 'virg' || EUH.test(m) || /^(?:ou|or|wala|walla|maa|peut|etre|carton|cartons)$/.test(m));
/** Deux nombres dits l'un sur l'autre sans se corriger (« dix douze cartons », « dix ou douze ») : on ne tranche pas. */
export function hesitations(texte: string): number[][] {
  const mots = decoupe(texte), ns = nombres(texte), sortie: number[][] = [];
  for (let i = 1; i < ns.length; i++) {
    const a = ns[i - 1], b = ns[i];
    if (a.n !== b.n && Math.max(a.n, b.n) < 5000 && sauf(mots.slice(a.fin, b.debut)) && !/^(?:kg|kilo|kilos|g|grammes?|fois|francs?|f|fcfa)$/.test(b.apres)) sortie.push([a.n, b.n]);
  }
  return sortie;
}

/** « fukk carton ak juróom », « sappo carton e jowi » : quinze cartons, en wolof et en pular. « dix cartons et cinq » laisse un doute. */
export function composes(texte: string): { a: number; b: number; sur: boolean }[] {
  const mots = decoupe(texte), ns = nombres(texte);
  return ns.slice(1).flatMap((b, i) => {
    const a = ns[i], entre = mots.slice(a.fin, b.debut).filter((m) => m !== 'virg' && !EUH.test(m));
    if (a.n < 10 || a.n % 10 || b.n > 9 || b.n % 1 || !/^cartons?$/.test(entre[0] ?? '') || entre.length !== 2 || !LIEN.test(entre[1])) return [];
    return [{ a: a.n, b: b.n, sur: /^(?:ak|e|ey|i)$/.test(entre[1]) }];
  });
}

const TOUT = /\b(?:tout|toute|tous|toutes|reste|restant|solde|entier|moitie|demi|demie|all|everything|half|yepp|yep|lepp|fof)\b/;
const UN = /\b(?:un|une|one|a|benn|ben|goo|gooto|seul|seule)\b/;
/** La quantité ou le montant proposé a-t-il été dit ? */
export function entendu(valeur: number, textes: string[], poids?: number): boolean {
  return textes.some((t) => {
    const dits = nombres(t);
    // « tout le stock » : le chiffre vient du stock. « C'est tout » après un chiffre ne couvre rien.
    if ((TOUT.test(oreille(t)) && !dits.length) || (valeur === 1 && UN.test(oreille(t)))) return true;
    if (composes(t).some((c) => c.sur && c.a + c.b === valeur)) return true;
    return dits.some((x) => x.n === valeur || (!!poids && [1, 1000].some((k) => Math.abs((x.n * k) / poids - valeur) < 0.01)));
  });
}
const uniques = (l: number[]) => [...new Set(l)].slice(0, 4);
/** Somme en wolof : « junni » se compte par pièces de cinq francs, ou en francs. Les deux sont proposés. */
const sommes = (x: Nombre) => (x.wolof ? [x.n * 5, x.n] : [x.n]);
const PAYE = /\b(?:pay\w*|pey\w*|regl\w*|vers\w*|cash|comptant|especes|espece|wave|orange money|avance|acompte|donne\w*|encaiss\w*|fey\w*|yob\w*|yobbu|paid|deposit)\b/;

const PETIT = /^(?:de|du|des|d|la|le|les|l|un|une|of|the|in|cartons?|kg|kilos?|sacs?|caisses?|pieces?|box|boxes)$/;
/** Le produit retenu n'a rien à voir avec ce qui suit ou précède sa quantité : rend les mots entendus. */
function autreProduit(l: LigneVente, dit: string, textes: string[], client: string): string {
  const mots = decoupe(dit), x = nombres(dit).find((y) => y.n === l.qte);
  if (!x || textes.some((t) => decoupe(t).some((m) => nomme(m, l.nom.split(' ')[0])))) return '';
  const siens = plat(client).split(' '), arret = (m: string) => m === 'virg' || !!L[m] || /^\d/.test(m) || LIEN.test(m) || CORRIGE.test(m) || siens.includes(m) || /^(?:pour|chez|a|to|for|ngir|cash|comptant|credit)$/.test(m);
  const suite: string[] = [];
  for (const m of mots.slice(x.fin)) { if (EUH.test(m) || (!suite.length && (PETIT.test(m) || m === 'virg'))) continue; if (arret(m) || suite.length > 3) break; suite.push(m); }
  const avant = mots.slice(0, x.debut).reverse().find((m) => m !== 'virg' && !EUH.test(m) && !PETIT.test(m)) ?? '';
  if (!suite.length || suite.join('').length < 4 || estDit(suite.join(' '), l.nom) || nomme(avant, l.nom)) return '';
  return suite.join(' ');
}

/**
 * Relit la vente que le modèle a comprise : tout chiffre qui n'a pas été entendu est retiré et remplacé par des choix à toucher.
 * dit : la dernière phrase. avant : les phrases précédentes de la personne, où un chiffre a pu être donné.
 */
export function relire(v: Vente, dit: string, avant: string[] = [], ouverte?: Vente, products: Produit[] = []): Vente {
  const textes = [dit, ...avant], ici = nombres(dit);
  // « dix douze cartons… » puis « quarante poulets » après un silence : le doute tient tant que la personne n'a pas tranché
  const tranche = (d: number[], apres: string[]) => apres.some((t) => { const n = nombres(t).map((x) => x.n); return d.some((x) => n.includes(x)) && !d.every((x) => n.includes(x)); });
  const recents = v.lignes.some((l) => !ouverte?.lignes.some((x) => x.sku === l.sku && x.qte)) ? avant.slice(0, 2).flatMap((t, i) => hesitations(t).filter((d) => !tranche(d, [dit, ...avant.slice(0, i)]))) : [];
  const doutes = [...hesitations(dit), ...recents];
  const pris = v.lignes.flatMap((l) => [l.qte, l.prix ?? 0]);
  // « dix cartons et cinq poulets » : deux lignes. Un seul produit : dix, cinq ou quinze ?
  const sommables = composes(dit).filter((c) => !(pris.includes(c.a) && pris.includes(c.b)) && !(c.sur && pris.includes(c.a + c.b))).map((c) => [c.a + c.b, c.a, c.b]);
  let prises: number[][] = doutes.filter((d) => v.lignes.some((l) => d.includes(l.qte)));
  const lignes = v.lignes.map((l): LigneVente => {
    const poids = Number(l.nom.match(/(\d+(?:[.,]\d+)?) ?kg/i)?.[1]?.replace(',', '.')) || undefined;
    const ancienne = ouverte?.lignes.find((x) => x.sku === l.sku);
    const { quantites: _q, prixChoix: _p, ...garde } = l;
    const ligne: LigneVente = garde;
    // « dix douze cartons » : les deux nombres vont à deux lignes, ou la personne choisit
    const paire = (ancienne?.qte && ancienne.qte === l.qte ? undefined : doutes.find((d) => d.includes(l.qte) && !d.every((n) => pris.includes(n)))) ?? sommables.find((d) => d.includes(l.qte));
    const libres = ici.map((x) => x.n).filter((n) => n < 5000 && !v.lignes.some((x) => x !== l && x.qte === n));
    // Quantité laissée vide alors que des nombres ont été entendus : ils deviennent les choix
    if (!l.qte && (libres.length || recents.length) && !ancienne?.qte) {
      // Un doute sert à une seule ligne : « dix douze foie et crevettes » ne donne pas « dix ou douze crevettes »
      const paire = doutes.find((d) => !prises.includes(d)), autres = libres.filter((n) => !prises.some((d) => d.includes(n)));
      if (paire) prises = [...prises, paire];
      const vus = uniques(paire ?? autres);
      if (vus.length) ligne.quantites = vus;
    }
    const quantiteSure = !l.qte || (!paire && (ancienne?.qte === l.qte || entendu(l.qte, textes, poids) || (!!ancienne && ici.some((x) => Math.abs(ancienne.qte - l.qte) === x.n))));
    if (!quantiteSure) {
      ligne.qte = 0; ligne.quantites = uniques(paire ?? [...libres, l.qte]);
    }
    if (l.prix && l.prix !== ancienne?.prix) {
      const memes = textes.flatMap(nombres).filter((x) => sommes(x).includes(l.prix!));
      if (!memes.length || memes.every((x) => x.wolof)) {
        // Prix pas entendu tel quel, ou dit en wolof : la personne tranche, avec le prix habituel parmi les choix
        const proches = memes.length ? sommes(memes[0]) : [...ici.flatMap(sommes).filter((n) => n >= 250 && !v.lignes.some((x) => x.qte === n)), l.prix];
        delete ligne.prix; ligne.prixChoix = uniques(proches);
      }
    }
    const entenduAutre = l.sku && l.qte && !ancienne ? autreProduit(l, dit, textes, v.client) : '';
    if (entenduAutre) {
      const r = rapprocher(entenduAutre, products.map((p) => p.name)), noms = (r.sur ? [r.sur] : r.choix).filter((n) => n !== l.nom).slice(0, 3);
      return { ...ligne, sku: '', nom: '', unite: '', dit: entenduAutre, choix: [...products.filter((p) => noms.includes(p.name)).map((p) => ({ sku: p.sku, nom: p.name, unite: p.unit_type ?? '' })), { sku: l.sku, nom: l.nom, unite: l.unite }] };
    }
    return ligne;
  });
  const { payeChoix: _c, ...reste } = v;
  const sortie: Vente = { ...reste, lignes, voix: true };
  if (v.paye && v.paye !== ouverte?.paye) {
    const tout = v.paye < 0;
    const memes = tout ? [] : textes.flatMap(nombres).filter((x) => sommes(x).includes(v.paye!));
    const moitie = /\b(?:moitie|demi|half|genn wall)\b/.test(oreille(dit));
    const sur = tout ? !moitie && textes.some((t) => PAYE.test(oreille(t))) : memes.some((x) => !x.wolof);
    if (!sur) {
      delete sortie.paye;
      sortie.payeChoix = uniques(memes.length ? sommes(memes[0]) : ici.flatMap(sommes).filter((n) => n >= 1000 && !lignes.some((l) => l.prix === n || l.prixChoix?.includes(n))));
    }
  }
  return sortie;
}

/** Ce qu'OURY dit après avoir compris une vente : les chiffres sont relus à voix haute, puis le geste attendu. */
export function direVoix(v: Vente): string {
  const lignes = v.lignes.map((l) => `${l.qte ? String(l.qte).replace('.', ',') : l.quantites?.length ? l.quantites.join(' ou ') : 'quantité à préciser,'} ${l.nom || l.dit || 'produit à choisir'}${l.prix ? ` à ${fcfa(l.prix)}` : ''}`).join(', ');
  const absent = v.lignes.find((l) => !l.sku && l.dit && (l.choix?.length ?? 0) < 2);
  const geste = !v.client ? 'Touche le client.' : absent ? `Je ne trouve pas « ${absent.dit} » : choisis le produit ou retire la ligne.` : v.lignes.some((l) => !l.sku) ? 'Touche le bon produit.' : v.lignes.some((l) => !l.qte) ? 'Touche la bonne quantité.'
    : v.lignes.some((l) => l.prixChoix) ? 'Touche le bon prix.' : v.payeChoix ? 'Précise ce qui est payé.' : 'Vérifie, puis touche Facturer.';
  const societe = v.societe ? ` Au nom de ${v.societe}.` : '';
  return `${v.client ? `${v.client.replace(/\s*\(.*?\)/g, '')} : ` : ''}${lignes}.${societe} ${v.societeDite ? `Je ne connais pas la société « ${v.societeDite} » : touche la bonne.` : geste}`;
}

/** Autres écritures : le premier montant ou la première quantité que la personne n'a pas dite, avec les valeurs entendues à toucher. */
export function pasEntendu(ops: { tool: string; args: Record<string, unknown> }[], textes: string[]): { question: string; choix: string[] } | undefined {
  const argent = /fcfa|cout|taux/;
  for (const { args } of ops) for (const [champ, brut] of Object.entries(args)) {
    if (!/^(?:quantite|quantite_comptee|montant_fcfa|prix_fcfa|limite_credit_fcfa|caution_fcfa|cout_unitaire|prix_defaut_fcfa)$/.test(champ)) continue;
    const n = Number(brut);
    if (!(n > 0)) continue;
    // Perte ou comptage : le reste se calcule sur le stock, la confirmation l'affiche. Sans aucun nombre dit, on demande.
    if (champ === 'quantite_comptee') { if (textes.some((t) => nombres(t).length || TOUT.test(oreille(t)))) continue; return { question: 'Combien exactement ?', choix: [] }; }
    const dits = textes.flatMap(nombres), memes = dits.filter((x) => (argent.test(champ) ? sommes(x) : [x.n]).includes(n));
    const doute = argent.test(champ) ? undefined : hesitations(textes[0]).find((d) => d.includes(n));
    if (!doute && (memes.some((x) => !argent.test(champ) || !x.wolof) || (!memes.length && entendu(n, textes)))) continue;
    const choix = doute ?? uniques([...(memes.length ? sommes(memes[0]) : nombres(textes[0]).flatMap((x) => (argent.test(champ) ? sommes(x) : [x.n]))), ...(memes.length ? [] : [n])]);
    return argent.test(champ) ? { question: 'Quel montant exactement ?', choix: choix.map((x) => fcfa(x)) } : { question: 'Quelle quantité exactement ?', choix: choix.map(String) };
  }
  return undefined;
}

/** « Cinq cartons abîmés » ne vide pas le lot : un reste à zéro doit avoir été dit. */
export const videSansLeDire = (args: Record<string, unknown>, dit: string): boolean =>
  !!args.perte && Number(args.quantite_comptee) === 0 && nombres(dit).some((x) => x.n > 0 && x.n !== Number(args.avant)) && !TOUT.test(oreille(dit));

/** Réponses d'un mot pendant qu'une opération attend : la voix ne valide jamais, le geste reste à l'écran. */
const reponse = (r: RegExp) => (t: string) => [t, sansBegaiement(t)].some((x) => r.test(oreille(x)));
export const ditOui = reponse(/^(?:oui|ok|okay|d accord|c est (?:bon|ca|correct)|(?:je )?confirme|valide|vas y|facture(?: la| le)?|envoie|waaw|wa+w|yes|yep|go|eyo|eey|jaraama)(?: (?:oui|ok|c est bon|vas y|merci|oury))*$/);
export const ditAnnule = reponse(/^(?:non )?(?:annule[rz]?|laisse tomber|abandonne|cancel|bayil|bayyil|accu)(?: (?:la|cette|tout|ca|vente|facture|commande|ko))*$/);

/** La phrase s'arrête en plein élan : « et quarante… », « pour le… », « euh ». On laisse plus de temps. */
export function enSuspens(texte: string): boolean {
  const m = oreille(texte).split(' ').filter(Boolean), der = m.at(-1) ?? '';
  return !der || EUH.test(der) || /[,…-]\s*$/.test(texte) || !!L[der] || /^\d+$/.test(der) ||
    /^(?:et|ak|and|avec|pour|a|au|aux|de|du|des|d|le|la|les|l|un|une|chez|client|cliente|the|to|for|of|with|plus|puis|ou|que|qui|carton|cartons|vends?|facture|mets?|ajoute|donne|envoie|jaayal|jox|non|no|mon|ma|son|sur|par|en|je|tu|il|on)$/.test(der);
}
