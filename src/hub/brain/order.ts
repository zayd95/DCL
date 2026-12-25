// Lecture d'une commande client (message WhatsApp collé).
// Le lecteur local ne répond que s'il comprend TOUT le message ; au moindre doute il rend null
// et l'IA prend le relais. Dans les deux cas, l'utilisateur vérifie avant de facturer.
export type CatalogItem = { sku: string; name: string; unit_type: string };
export type OrderLine = { sku: string; text: string; qty: number };
export type Order = { client: string; signed: string; lines: OrderLine[]; note: string; questions: string[] };
export type RawOrder = {
  client: string;
  lines: { product_id: string | null; text: string; qty: number | null }[];
  note: string;
  questions: string[];
};

const norm = (s: string) =>
  s.toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’'`]/g, ' ').replace(/[ \t]+/g, ' ').trim();
const words = (s: string) => norm(s).split(/[^a-z0-9]+/).filter(Boolean);

const UNITS = 'cartons?|ctns?|crt|sacs?|bidons?|pieces?|pcs|caisses?|colis|unites?';
const FILLER = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'stp', 'svp', 'merci', 'please', 'aussi', 'encore', 'en', 'au', 'a']);
// Correction, habitude, prix ou unité à convertir : trop risqué pour une lecture mot à mot
const UNSURE =
  /\b(non|finalement|plutot|pas|sans|annul\w*|enleve\w*|retire\w*|remplac\w*|habitude|pareil|idem|meme|sauf|ou|si|kg|kilos?|tonnes?|litres?|fcfa|cfa|francs?|prix|moitie|demi\w*|douzaine)\b|\d ?(f|t|l|k)\b/;
const DELIVERY = /\b(livr\w*|demain|matin|soir|midi|aujourd|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|avant|apres|passer\w*|\d{1,2} ?h(?: ?\d\d)?)\b/;
const GENERIC = new Set(['restaurant', 'resto', 'boutique', 'dibiterie', 'boucherie', 'alimentation', 'superette', 'hotel', 'chez', 'ets', 'sarl', 'monsieur', 'madame', 'mr', 'mme', 'demo', 'le', 'la', 'les', 'de', 'du', 'des']);

/** Produit unique dont le nom contient tous les mots donnés (abréviations admises : « mozza »). */
export function matchProduct(text: string, products: CatalogItem[]): CatalogItem | undefined {
  const wanted = words(text).filter((w) => !FILLER.has(w));
  if (!wanted.length || wanted.every((w) => w.length < 3)) return undefined;
  const singular = (w: string) => (w.length > 3 ? w.replace(/s$/, '') : w);
  const found = products.filter((p) => {
    const name = words(p.name).map(singular);
    return wanted.map(singular).every((w) => name.some((n) => n === w || (w.length >= 4 && n.startsWith(w))));
  });
  return found.length === 1 ? found[0] : undefined;
}

/** Client unique correspondant à la signature. Vide si absent ou ambigu : on ne devine pas qui doit payer. */
export function matchClient(signed: string, clients: string[]): string {
  const exact = clients.filter((c) => norm(c) === norm(signed));
  if (exact.length === 1) return exact[0];
  const wanted = words(signed).filter((w) => !GENERIC.has(w) && w.length > 1);
  if (!wanted.length) return '';
  const found = clients.filter((c) => { const name = words(c); return wanted.every((w) => name.includes(w)); });
  return found.length === 1 ? found[0] : '';
}

export function readLocally(message: string, products: CatalogItem[], clients: string[]): Order | null {
  // « s'il y en a » : le stock est contrôlé de toute façon
  const text = norm(message.replace(/\r/g, '')).replace(/\bs(?:i|il)(?: il)? y en a\b/g, '');
  if (!text || text.length > 1500 || UNSURE.test(text)) return null;
  const lines: OrderLine[] = [];
  const note: string[] = [];
  let signed = clients.find((c) => norm(c).length > 5 && ` ${text.replace(/[^a-z0-9]+/g, ' ')} `.includes(` ${words(c).join(' ')} `)) ?? '';
  for (const raw of text.split(/[\n;+!?]|,(?!\d)|\.(?!\d)|\bet\b/)) {
    const part = raw.replace(/^[\s•*-]+/, '').trim();
    if (!part) continue;
    const by = part.match(/\b(?:c est|ici|de la part de)\s+([a-z][a-z ]*?)(?=\s+\d|$)/);
    if (by && !signed) signed = by[1].trim();
    const m = part.match(new RegExp(`(?:^|\\s)(\\d+)\\s*(?:x\\s*)?(?:(?:${UNITS})\\b\\s*)?(.*)$`));
    if (m && !DELIVERY.test(part.slice(m.index))) {
      const lead = part.slice(0, m.index).trim();
      if (DELIVERY.test(lead)) note.push(lead.replace(/\b(?:stp|svp)\b/g, '').trim());
      const product = matchProduct(m[2], products);
      const qty = Number(m[1]);
      if (!product || !(qty > 0 && qty <= 5000) || /\d/.test(m[2]) || matchProduct(lead, products)) return null;
      if (lines.some((l) => l.sku === product.sku)) return null;
      lines.push({ sku: product.sku, text: part, qty });
    } else if (DELIVERY.test(part)) {
      if (words(part).some((w) => w.length >= 4 && matchProduct(w, products))) return null;
      note.push(part);
    } else if (/\d/.test(part) || words(part).some((w) => w.length >= 4 && matchProduct(w, products))) {
      return null;
    }
  }
  if (!lines.length) return null;
  return { client: matchClient(signed, clients), signed, lines, note: note.join(', ').replace(/^./, (c) => c.toUpperCase()), questions: [] };
}

/** Contrôle de la réponse de l'IA : produits hors catalogue et quantités invalides restent à compléter. */
export function fromAi(raw: RawOrder, products: CatalogItem[], clients: string[]): Order {
  const lines: OrderLine[] = [];
  for (const l of raw.lines.slice(0, 40)) {
    const sku = products.some((p) => p.sku === l.product_id) ? l.product_id! : '';
    const qty = l.qty != null && Number.isFinite(l.qty) && l.qty > 0 && l.qty <= 5000 ? l.qty : 0;
    const same = sku ? lines.find((x) => x.sku === sku) : undefined;
    // Deux lectures du même produit : on additionne seulement deux quantités connues
    if (same) { same.qty = same.qty && qty ? same.qty + qty : 0; same.text += ` + ${l.text}`; }
    else lines.push({ sku, text: l.text.slice(0, 120), qty });
  }
  return {
    client: matchClient(raw.client, clients), signed: raw.client.slice(0, 80), lines,
    note: raw.note.slice(0, 200), questions: raw.questions.slice(0, 4).map((q) => q.slice(0, 200)),
  };
}

/** Produit réparti sur plusieurs lignes dont le total dépasse le stock (la première ligne d'aperçu porte le stock complet). */
export function overStock(
  asked: { product: string; qty: number }[],
  quoted: { sku: string; product: string; available: number }[],
): { name: string; asked: number; available: number } | null {
  for (const q of quoted) {
    const same = asked.filter((l) => l.product === q.sku);
    const total = same.reduce((s, l) => s + l.qty, 0);
    const available = Math.max(...quoted.filter((x) => x.sku === q.sku).map((x) => Number(x.available)));
    if (same.length > 1 && total > available) return { name: q.product, asked: total, available };
  }
  return null;
}

const INTERNAL =
  /\b(factur\w*|encaiss\w*|vers(?:e|es|ement\w*)|paye\w*|paie\w*|regle\w*|commercia\w*|transf\w*|recu\w*|recept\w*|sorti\w*|pris|retour\w*|stock\w*|combien|simul\w*|marge\w*|lots?|vend\w*|veut|veulent|demande|propose|prix|depots?|inventaire|brouillon|conteneur|dette|doit)\b|\d{5,}|\d[ .]\d{3}\b|\?/;
/** Message d'un client collé dans OURY (pas un ordre interne) : signature, politesse ou livraison, avec des quantités. */
export function looksLikeOrder(message: string, drafting = false): boolean {
  const t = norm(message);
  if (t.length < 12 || t.length > 1500 || INTERNAL.test(t)) return false;
  const items = t.match(new RegExp(`(?:^|[^a-z0-9])\\d{1,4}\\s*(?:x\\s*)?(?:(?:${UNITS})\\b\\s*)?(?:de |d )?(?!h\\b|${UNITS}|jours?\\b|fois\\b|heures?\\b)[a-z]{3,}`, 'g'))?.length ?? 0;
  if (!items) return false;
  const hello = /^(?:salam\w*|bonjour|bonsoir|asalam\w*|as+al\w*|slt|salut)\b/.test(t);
  const signed = /\b(?:c est|ici) (?!pour|bon|ok|tout|le |la |un |une |a |de )[a-z]{3,}/.test(t);
  const asks = /\b(?:il me faut|j ai besoin|on a besoin|besoin de|je (?:veux|voudrais|prends)|envoie[zr]? moi|envoyez|mettez|livr\w*|stp|svp|pour demain)\b/.test(t);
  return drafting ? items > 1 && (hello || signed) : items > 1 ? hello || signed || asks : (hello || signed) && asks;
}
