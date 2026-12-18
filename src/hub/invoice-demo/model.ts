export const sample = {
  company: 'Atelier Démo SARL',
  client: 'Moussa Démo',
  product: 'Contreplaqué laminé',
  depot: 'FOIRE · démo',
  quantity: 5,
  price: 45000,
} as const;

export type Draft = { quantity: number; price: number; stock: number; revision: number };
export type Issued = Draft & { number: string; issuedAt: string };
export type State = {
  stock: number; revision: number; draft: Draft | null;
  issued: Issued | null; showIssued: boolean; notice: string; review: boolean;
};
export const fresh = (): State => ({
  stock: 12, revision: 0, draft: null, issued: null, showIssued: false, notice: '', review: false,
});
export const total = (d: Pick<Draft, 'quantity' | 'price'>) => d.quantity * d.price;
export const money = (n: number) => new Intl.NumberFormat('fr-FR').format(n) + ' F CFA';

function draft(s: State, q: number, p: number): State {
  if (!Number.isSafeInteger(q) || q < 1 || !Number.isSafeInteger(p) || p < 1 || p > 1e8)
    return { ...s, notice: 'Indique une quantité et un prix unitaire valides.' };
  return { ...s, showIssued: false, review: false, notice: '',
    draft: { quantity: q, price: p, stock: s.stock, revision: s.revision } };
}

export const begin = (s: State) => s.issued
  ? find(s)
  : draft(s, sample.quantity, sample.price);

export function find(s: State): State {
  return s.issued
    ? { ...s, draft: null, showIssued: true, review: false, notice: 'Facture retrouvée. Aucune nouvelle sortie de stock.' }
    : { ...s, notice: 'Aucune facture émise pour Moussa dans cette démo.' };
}

export function message(s: State, input: string): State {
  const q = input.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[\u202f\u00a0]/g, ' ').trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  if (/^(oui|ok|confirme(?: la facture)?|je confirme|valide(?: la facture)?|emets la facture)$/.test(q))
    return { ...s, notice: 'Pour émettre, vérifie la carte et touche « Émettre la facture ».' };
  if (/^(retrouve|cherche|ouvre|montre)(?: moi|[- ]moi)? (?:la )?facture(?: de moussa(?: demo)?)?$/.test(q)) return find(s);
  const qty = q.match(/^(?:mets|passe a|corrige (?:la quantite )?a) (\d+)(?: feuilles?)?$/);
  if (qty && s.draft) return draft(s, Number(qty[1]), s.draft.price);
  const price = q.match(/^(?:mets|corrige|change) (?:le )?prix a (\d(?:\d| \d)*)(?: f(?: ?cfa)?| francs?)?$/);
  if (price && s.draft) return draft(s, s.draft.quantity, Number(price[1].replaceAll(' ', '')));
  const order = q.match(/^(?:prepare (?:une|la) facture pour|facture) (\d+) feuilles?(?: de (?:bois|contreplaque) lamine)? a moussa(?: demo)? a (\d(?:\d| \d)*)(?: f(?: ?cfa)?| francs?)?(?: chacune| l unite)?$/);
  if (order) return s.issued ? find(s) : draft(s, Number(order[1]), Number(order[2].replaceAll(' ', '')));
  return { ...s, notice: s.draft
    ? 'Pour corriger cette carte, essaie « mets 4 feuilles » ou « mets le prix à 42 000 F ».'
    : 'Essaie « Facture 5 feuilles à Moussa à 45 000 F » ou « Retrouve la facture de Moussa ».' };
}

export function issue(s: State, issuedAt: string): State {
  if (s.issued) return find(s);
  const d = s.draft;
  if (!d) return s;
  if (d.revision !== s.revision || d.stock !== s.stock)
    return { ...s, draft: { ...d, stock: s.stock, revision: s.revision }, review: true,
      notice: 'Le stock a changé. Vérifie la carte mise à jour avant d’émettre.' };
  if (d.quantity > s.stock)
    return { ...s, notice: 'Stock insuffisant. Corrige la quantité avant d’émettre.' };
  return {
    ...s, stock: s.stock - d.quantity, revision: s.revision + 1, draft: null, review: false,
    issued: { ...d, number: 'DEMO-0001', issuedAt }, showIssued: true,
    notice: 'Facture de démonstration créée. Aucun mouvement réel.',
  };
}

export const externalChange = (s: State): State => s.issued ? s : ({
  ...s, stock: Math.max(0, s.stock - 2), revision: s.revision + 1,
  notice: 'Mouvement simulé : 2 feuilles sorties dans une autre session.',
});
