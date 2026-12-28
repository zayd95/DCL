// Vente dans la conversation : de la phrase à une seule fiche, puis une seule facture par client.
// Même fichier pour l'application, l'API et la fonction Supabase.
import { fcfa, qty } from "./format.js";
import { estDit, plat, rapprocher } from "./rapprocher.js";

export type Article = { sku: string; nom: string; unite: string };
export type LigneVente = Article & { qte: number; prix?: number; /** mots de la personne, quand le produit reste à choisir */ dit?: string; choix?: Article[];
  /** dit à voix haute sans certitude : la personne touche la bonne valeur */ quantites?: number[]; prixChoix?: number[] };
/** Commande affichée dans la conversation. Rien n'est enregistré : la base contrôle prix, stock et crédit, puis la personne confirme. */
export type Vente = {
  /** nom exact du client, vide tant qu'il reste à choisir */ client: string; /** ce que la personne a écrit */ dit?: string;
  approche?: boolean; /** client à créer avec la facture */ nouveau?: boolean; choix?: string[]; lignes: LigneVente[]; depot?: string; delai?: number; note?: string;
  /** reçu avec la vente ; -1 : tout, le total n'étant connu qu'une fois les prix lus */ paye?: number; mode?: string;
  /** nom court de la société qui facture, quand ce n'est pas celle par défaut */ societe?: string; /** société nommée que l'application ne connaît pas */ societeDite?: string;
  /** commande dictée */ voix?: boolean; /** paiement annoncé mais somme mal entendue */ payeChoix?: number[];
};
// deno-lint-ignore no-explicit-any
type Args = Record<string, any>;
export type Produit = { sku: string; name: string; unit_type?: string };

export const trouver = <T extends Produit>(ecrit: unknown, products: T[]): T | undefined => {
  const p = plat(ecrit);
  if (!p) return undefined;
  const code = products.find((x) => plat(x.sku) === p);
  if (code) return code;
  const nom = rapprocher(ecrit, products.map((x) => x.name)).sur;
  return nom ? products.find((x) => x.name === nom) : undefined;
};

function lireLigne(l: Args, products: Produit[], deja: Set<string>): LigneVente {
  const article = (p: Produit): Article => ({ sku: p.sku, nom: p.name, unite: p.unit_type ?? "" });
  const parNom = (noms: string[]) => noms.flatMap((x) => products.filter((p) => p.name === x)).map(article);
  const n = Number(l.quantite), prix = Math.round(Number(l.prix_unitaire_fcfa));
  const reste = { qte: n > 0 ? n : 0, ...(prix > 0 ? { prix } : {}) };
  const dit = String(l.mots ?? "").trim();
  const vu = trouver(l.produit, products);
  const parole = dit ? rapprocher(dit, products.map((p) => p.name)) : { choix: [] };
  // Le modèle a pris un autre produit que celui qui a été dit : la personne tranche
  if (vu && dit && !deja.has(vu.sku) && plat(dit) !== plat(vu.sku) && !estDit(dit, vu.name))
    return { sku: "", nom: "", unite: "", ...reste, dit, choix: [...parNom(parole.sur ? [parole.sur] : parole.choix).filter((x) => x.sku !== vu.sku).slice(0, 3), article(vu)] };
  // « 10 buffle » quand il y a quatre buffles : la personne choisit, le modèle ne devine pas
  if (vu && (deja.has(vu.sku) || parole.choix.length < 2 || !parole.choix.includes(vu.name) || parole.choix.length > 5)) return { ...article(vu), ...reste };
  if (!vu && parole.sur) return { ...parNom([parole.sur])[0], ...reste };
  const choix = parNom(parole.choix.length ? parole.choix : rapprocher(l.produit, products.map((p) => p.name)).choix);
  return { sku: "", nom: "", unite: "", ...reste, dit: dit || String(l.produit ?? ""), choix };
}

/** Société qui facture, avec son logo et ses numéros. */
export type Societe = { code: string; name: string; is_default: boolean; ready: boolean };
/** « boxus », « Boxus Holding », « next trade » : la société dont on parle, ou rien. */
export function quelleSociete(ecrit: unknown, societes: Societe[]): Societe | undefined {
  const p = plat(ecrit);
  if (!p) return undefined;
  const colle = p.replace(/ /g, "");
  return societes.find((s) => plat(s.code) === colle || plat(s.name) === p)
    ?? societes.find((s) => s.code === rapprocher(colle, societes.map((x) => x.code)).sur)
    ?? societes.find((s) => s.name === rapprocher(p, societes.map((x) => x.name).filter(Boolean)).sur);
}
const AU_NOM = /\b(?:au nom d[eu]|pour le compte d[eu]|(?:sous|avec) (?:le nom|l entete|le logo) d[eu]|(?:par|avec|sur) la societe|(?:on behalf|in the name) of|ci turu|e innde) (?:la societe |societe )?/;
/** Ce que la phrase dit elle-même : « … au nom de BOXUS ». « Au nom de Moussa » désigne un client : rien. */
export function societeNommee(texte: string, societes: Societe[]): Societe | undefined {
  const t = plat(texte), m = AU_NOM.exec(t);
  if (!m || societes.length < 2) return undefined;
  const suite = t.slice(m.index + m[0].length).split(" ");
  return quelleSociete(suite[0], societes) ?? quelleSociete(suite.slice(0, 2).join(" "), societes);
}
const poserSociete = (v: Vente, s: Societe | undefined): Vente => {
  const { societe: _s, societeDite: _d, ...r } = v;
  return s && !s.is_default ? { ...r, societe: s.code } : r;
};
/** « Au nom de BOXUS », « non, ODS », « mets NEXTRADE » : seule la société change, la commande affichée reste entière. */
export function autreSociete(texte: string, ouverte: Vente, societes: Societe[], clients: string[]): Vente | undefined {
  if (societes.length < 2 || /[?\d]/.test(texte)) return undefined;
  const t = plat(texte), nette = AU_NOM.test(t);
  const reste = t.replace(AU_NOM, "").split(" ").filter((w) => !/^(?:non|no|nan|ok|oui|pardon|plutot|finalement|euh|en|fait|mets?|mettre|fais|facture[rz]?|la|le|l|change[rz]?|c|est|ce|sera|de|du|au|a|avec|sur|par|pour|nom|societe|logo|entete|the|put|it|under|use|company|deedeet|waaw)$/.test(w)).join(" ");
  if (!reste || reste.split(" ").length > 3) return undefined;
  const s = quelleSociete(reste, societes);
  if (!s || (!nette && rapprocher(reste, clients).sur)) return undefined;
  return poserSociete(ouverte, s);
}

/** Désigne le client : code retrouvé, nom approximatif, ou choix à toucher. « A/B » : plusieurs clients possibles. */
export function designer(v: Vente, ecrit: unknown, clients: string[]): Vente {
  const dit = String(ecrit ?? "").trim();
  if (!dit) return v;
  const plusieurs = dit.split("/").map((x) => x.trim()).filter((x) => clients.includes(x));
  const r = plusieurs.length > 1 ? { choix: plusieurs } : rapprocher(dit, clients);
  const { client: _c, dit: _d, approche: _a, choix: _x, nouveau: _n, ...reste } = v;
  return "sur" in r && r.sur ? { client: r.sur, ...(r.approche ? { dit, approche: true } : {}), ...reste }
    : { client: "", dit: plusieurs.length > 1 ? undefined : dit, choix: r.choix, ...reste };
}

/** Plusieurs appels pour le même client donnent une seule facture. Ce qui n'est pas redit vient de la commande déjà affichée. */
export function preparerVentes(calls: Args[], products: Produit[], clients: string[], ouverte?: Vente, societes: Societe[] = [], texte = ""): Vente[] {
  const nommee = societeNommee(texte, societes);
  const deja = new Set((ouverte?.lignes ?? []).map((l) => l.sku).filter(Boolean));
  const ventes: Vente[] = [];
  for (const appel of calls) {
    // « Au nom de BOXUS » pris pour un client : c'est la société qui facture
    const prise = societes.length > 1 && appel.client && !rapprocher(appel.client, clients).sur ? quelleSociete(appel.client, societes) : undefined;
    const a: Args = prise && (!nommee || nommee.code === prise.code) ? { ...appel, client: undefined, societe: appel.societe || prise.code } : appel;
    const lignes: LigneVente[] = [];
    for (const l of (Array.isArray(a.lignes) ? a.lignes : []) as Args[]) lignes.push(lireLigne(l, products, deja));
    const base: Vente = { client: "", lignes: lignes.length || !ouverte ? lignes : ouverte.lignes,
      ...(a.depot ? { depot: String(a.depot) } : ouverte?.depot ? { depot: ouverte.depot } : {}),
      ...(Number(a.delai_paiement_jours) > 0 ? { delai: Math.round(Number(a.delai_paiement_jours)) } : ouverte?.delai ? { delai: ouverte.delai } : {}),
      ...(Number(a.paye_fcfa) ? { paye: Number(a.paye_fcfa) < 0 ? -1 : Math.round(Number(a.paye_fcfa)) } : ouverte?.paye ? { paye: ouverte.paye } : {}),
      ...(a.mode_paiement ? { mode: String(a.mode_paiement).slice(0, 30) } : ouverte?.mode ? { mode: ouverte.mode } : {}),
      ...(a.note ? { note: String(a.note).slice(0, 200) } : ouverte?.note ? { note: ouverte.note } : {}),
      ...(ouverte?.societe ? { societe: ouverte.societe } : {}) };
    const dite = nommee ?? (a.societe ? quelleSociete(a.societe, societes) : undefined);
    const nue = a.client ? designer(base, a.client, clients)
      : ouverte ? { ...base, client: ouverte.client, ...(ouverte.nouveau ? { nouveau: true } : {}), ...(ouverte.client ? {} : { dit: ouverte.dit, choix: ouverte.choix }) } : base;
    const v: Vente = dite ? poserSociete(nue, dite)
      // Société inconnue : la personne choisit, sans facturer par défaut sous un autre nom
      : a.societe && societes.length > 1 && !rapprocher(a.societe, clients).sur ? { ...nue, societeDite: String(a.societe).slice(0, 60) } : nue;
    const meme = ventes.find((x) => x.client === v.client && x.societe === v.societe && (!!v.client || plat(x.dit) === plat(v.dit)));
    if (meme) meme.lignes.push(...v.lignes); else ventes.push(v);
  }
  for (const v of ventes) {
    const lignes: LigneVente[] = [];
    for (const l of v.lignes) {
      const x = l.sku ? lignes.find((y) => y.sku === l.sku && y.prix === l.prix) : undefined;
      if (x) x.qte += l.qte; else lignes.push({ ...l });
    }
    v.lignes = lignes.slice(0, 40);
  }
  return ventes;
}

/** Ce qui est enregistré avec la confirmation (assistant_actions), puis exécuté en une seule opération. */
export const venteArgs = (v: Vente, forcer = false): Args => ({
  client: v.client, lignes: v.lignes.map((l) => ({ produit: l.sku, nom: l.nom, quantite: l.qte, ...(l.prix ? { prix_unitaire_fcfa: l.prix } : {}) })),
  ...(v.depot ? { depot: v.depot } : {}), ...(v.delai ? { delai_paiement_jours: v.delai } : {}), ...(v.note ? { note: v.note } : {}), ...(v.paye && v.paye > 0 ? { paye_fcfa: v.paye, ...(v.mode ? { mode_paiement: v.mode } : {}) } : {}), ...(v.societe ? { societe: v.societe } : {}), ...(forcer ? { forcer_credit: true } : {}),
});
/** La commande en mots : pour la suite de la conversation, la lecture à voix haute et l'historique. */
export const direVente = (v: Vente): string => `Vente ${v.client ? `à ${v.client}` : v.dit ? `(client à préciser : ${v.dit})` : "(client à préciser)"}, une seule facture${v.societe ? ` au nom de ${v.societe}` : ""} : ` +
  v.lignes.map((l) => `${l.qte ? qty(l.qte) : "?"} ${l.nom || l.dit || "produit à préciser"}${l.prix ? ` à ${fcfa(l.prix)}` : ""}`).join(" + ") +
  (v.paye ? `, ${v.paye < 0 ? "payée comptant" : `${fcfa(v.paye)} payés maintenant`}` : "");

/** Même commande retouchée, ou nouvelle vente à garder à côté ? */
export const memeCommande = (a: Vente, b: Vente): boolean =>
  (!!a.client && a.client === b.client) || !a.client || a.lignes.some((l) => l.sku && b.lignes.some((x) => x.sku === l.sku));

const PAY_METHODS = ["especes", "wave", "orange_money", "virement", "cheque", "autre"];
export function payMethod(m?: string): string | undefined {
  if (!m) return undefined;
  const v = m.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s-]+/g, "_");
  if (v.startsWith("om") || v.includes("orange")) return "orange_money";
  if (v.includes("cash")) return "especes";
  if (v.includes("banque") || v.includes("bank")) return "virement";
  return PAY_METHODS.includes(v) ? v : "autre";
}
