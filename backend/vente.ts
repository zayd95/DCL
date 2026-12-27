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
export function preparerVentes(calls: Args[], products: Produit[], clients: string[], ouverte?: Vente): Vente[] {
  const deja = new Set((ouverte?.lignes ?? []).map((l) => l.sku).filter(Boolean));
  const ventes: Vente[] = [];
  for (const a of calls) {
    const lignes: LigneVente[] = [];
    for (const l of (Array.isArray(a.lignes) ? a.lignes : []) as Args[]) lignes.push(lireLigne(l, products, deja));
    const base: Vente = { client: "", lignes: lignes.length || !ouverte ? lignes : ouverte.lignes,
      ...(a.depot ? { depot: String(a.depot) } : ouverte?.depot ? { depot: ouverte.depot } : {}),
      ...(Number(a.delai_paiement_jours) > 0 ? { delai: Math.round(Number(a.delai_paiement_jours)) } : ouverte?.delai ? { delai: ouverte.delai } : {}),
      ...(Number(a.paye_fcfa) ? { paye: Number(a.paye_fcfa) < 0 ? -1 : Math.round(Number(a.paye_fcfa)) } : ouverte?.paye ? { paye: ouverte.paye } : {}),
      ...(a.mode_paiement ? { mode: String(a.mode_paiement).slice(0, 30) } : ouverte?.mode ? { mode: ouverte.mode } : {}),
      ...(a.note ? { note: String(a.note).slice(0, 200) } : ouverte?.note ? { note: ouverte.note } : {}) };
    const v = a.client ? designer(base, a.client, clients)
      : ouverte ? { ...base, client: ouverte.client, ...(ouverte.nouveau ? { nouveau: true } : {}), ...(ouverte.client ? {} : { dit: ouverte.dit, choix: ouverte.choix }) } : base;
    const meme = ventes.find((x) => x.client === v.client && (!!v.client || plat(x.dit) === plat(v.dit)));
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
  ...(v.depot ? { depot: v.depot } : {}), ...(v.delai ? { delai_paiement_jours: v.delai } : {}), ...(v.note ? { note: v.note } : {}), ...(v.paye && v.paye > 0 ? { paye_fcfa: v.paye, ...(v.mode ? { mode_paiement: v.mode } : {}) } : {}), ...(forcer ? { forcer_credit: true } : {}),
});
/** La commande en mots : pour la suite de la conversation, la lecture à voix haute et l'historique. */
export const direVente = (v: Vente): string => `Vente ${v.client ? `à ${v.client}` : v.dit ? `(client à préciser : ${v.dit})` : "(client à préciser)"}, une seule facture : ` +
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
