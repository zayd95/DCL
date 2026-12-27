import type { OpForm } from '../nav';
import { expiredLot, showPrioritySale, taskSummary } from '../screens/taskSummary';

// « Ce qui compte aujourd'hui » : les alertes du moteur, classées, chacune avec le geste qui la règle.
export interface Alert {
  id: string; kind: string; severity: 'info' | 'warning' | 'critical'; title: string; body: string;
  action: { tool: string } | null; link: string | null; dedupe_key?: string | null;
}
export interface Shortcut { label: string; form: OpForm | 'team'; preset: Record<string, string> }
export type Act =
  | ({ type: 'form' } & Shortcut)
  | { type: 'link'; label: string; href: string }
  | { type: 'approve'; label: string }
  | { type: 'open'; label: string };
export interface TodayItem { id: string; title: string; detail: string; value: string; urgent: boolean; act: Act }

/** Opération qui règle l'alerte (au lieu d'un simple « Noté »). */
export function shortcut(t: Pick<Alert, 'kind' | 'title' | 'body' | 'dedupe_key'>): Shortcut | null {
  const k = t.dedupe_key ?? '';
  const [topic, id = ''] = k.split(':');
  switch (topic) {
    case 'compte': return { label: 'Choisir son rôle', form: 'team', preset: {} };
    case 'sanschambre': return { label: 'Ranger le lot', form: 'deplacer', preset: { lot_id: id } };
    case 'cout': return { label: 'Saisir le coût', form: 'completer', preset: { lot_id: id } };
    case 'dlc': return { label: 'Saisir la DLC', form: 'completer', preset: { lot_id: id } };
    case 'chambre': return { label: 'Changer de chambre', form: 'deplacer', preset: {} };
    case 'location': return { label: 'Gérer la location', form: 'fin_location', preset: { contract: id } };
    case 'conteneur': return { label: /attendu (demain|le)/.test(t.title) ? 'Ouvrir' : 'Décharger', form: 'conteneur', preset: { container: id } };
    case 'frais': return { label: 'Saisir les frais', form: 'conteneur', preset: { container: id } };
    case 'caisse': case 'ecart': return { label: topic === 'caisse' ? 'Clôturer' : 'Revoir', form: 'caisse', preset: { day: id } };
  }
  if (t.kind === 'creance') {
    const client = t.title.replace(/^(Relancer|Promesse non tenue :)\s+/, '').trim();
    return { label: 'Encaisser', form: 'encaissement', preset: { client } };
  }
  if (expiredLot(t as never)) return { label: 'Retirer du stock', form: 'inventaire', preset: { lot_id: id, counted: '0', loss: 'oui', reason: 'Lot expiré' } };
  if (showPrioritySale(t as never)) return { label: 'Vendre en priorité', form: 'vente', preset: {} };
  return null;
}

// Du plus pressant au moins pressant. Une alerte critique passe devant dans tous les cas.
const ORDER = ['conteneur', 'equipe', 'document', 'fefo', 'creance', 'rupture', 'caisse', 'credit', 'anomalie', 'reappro', 'frais', 'chambre', 'location', 'donnees', 'technique'];
const rank = (t: Alert) => { const i = ORDER.indexOf(t.kind); return (t.severity === 'critical' ? 0 : 100) + (i < 0 ? 50 : i); };
const money = (t: Alert) => Number((t.body.match(/^([\d\s,.]+) FCFA en retard/)?.[1] ?? '0').replace(/\D/g, ''));

const short: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^(Conteneur \S+) .+$/, (m) => m[1]], [/^Frais à saisir : c(onteneur .+)$/, (m) => 'C' + m[1]], [/^(Caisse du \S+) .+$/, (m) => m[1]],
  [/^Commander : (.+)$/, (m) => m[1]], [/^Rupture : (.+)$/, (m) => m[1]], [/^Lot expiré à retirer : (.+)$/, (m) => m[1]],
  [/^Nouveau compte à valider : (.+)$/, (m) => m[1]], [/^Limite de crédit dépassée : (.+)$/, (m) => m[1]],
  [/^Dérogation sur une vente : (.+)$/, (m) => m[1]], [/^Perte déclarée : (.+)$/, (m) => m[1]],
  [/^Chambre presque pleine : (.+?) \(.+\)$/, (m) => m[1]], [/^Promesse non tenue : (.+)$/, (m) => m[1]],
];
const upper = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
const DETAIL: Record<string, (t: Alert) => string> = {
  reappro: (t) => 'À commander · ' + (t.body.match(/soit (\d+ j) de ventes/)?.[1] ?? t.body.match(/^Stock ([^,]+?)(?: pour|,)/)?.[1] ?? 'stock bas') + (/soit/.test(t.body) ? ' de stock' : ' en stock'),
  rupture: () => 'Plus de stock',
  conteneur: (t) => {
    const boxes = [...t.body.matchAll(/: ([\d\s]+) cartons?/g)].reduce((n, m) => n + Number(m[1].replace(/\D/g, '')), 0);
    return upper(t.title.replace(/^Conteneur \S+ /, '')) + (boxes ? ` · ${boxes.toLocaleString('fr-FR')} cartons` : '');
  },
  frais: () => 'Fret et douane à saisir, coût incomplet',
  caisse: (t) => t.title.startsWith('Écart') ? 'Écart à expliquer' : 'À clôturer · ' + (t.body.match(/^([\d\s]+)FCFA/)?.[1] ?? '').trim() + ' F en espèces',
  equipe: () => 'Demande un accès',
  anomalie: (t) => /^Dérogation/.test(t.title) ? 'Vente passée malgré un blocage' : 'Perte déclarée · ' + (t.body.match(/soit ([\d\s]+FCFA)/)?.[1] ?? t.body),
  credit: () => 'Crédit dépassé, ventes bloquées',
  chambre: (t) => 'Presque pleine · ' + (t.body.match(/Remplissage ([\d,]+ %)/)?.[1] ?? ''),
};

export function todayItem(t: Alert, canOpen: (form: OpForm) => boolean): TodayItem {
  const s = taskSummary(t);
  let title = s?.title ?? t.title;
  for (const [re, f] of short) { const m = title.match(re); if (m) { title = f(m); break; } }
  const detail = s?.detail ?? (/^Promesse non tenue/.test(t.title) ? 'Promesse de paiement non tenue' : DETAIL[t.kind]?.(t)) ?? t.body.split(/(?<=\.)\s/)[0];
  const sc = shortcut(t);
  const act: Act = t.action && t.kind !== 'document' ? { type: 'approve', label: t.action.tool === 'bon_commande' ? 'Préparer le bon' : 'Valider' }
    : t.kind === 'creance' && t.link && /^https:\/\/wa\.me\//.test(t.link) ? { type: 'link', label: 'Relancer', href: t.link }
    : !t.action && sc && (sc.form === 'team' || canOpen(sc.form)) ? { type: 'form', ...sc, label: sc.label === 'Vendre en priorité' ? 'Vendre' : sc.label }
    : { type: 'open', label: t.action ? 'Vérifier' : 'Voir' };
  return { id: t.id, title, detail, value: s?.value ?? '', urgent: t.severity === 'critical', act };
}

/** Cinq lignes au plus, deux par sujet, pour que tout tienne en un coup d'œil. */
export function today(alerts: Alert[], canOpen: (form: OpForm) => boolean, max = 5): TodayItem[] {
  const per = new Map<string, number>();
  return [...alerts].sort((a, b) => rank(a) - rank(b) || money(b) - money(a)).filter((t) => {
    const n = (per.get(t.kind) ?? 0) + 1;
    per.set(t.kind, n);
    return n <= 2;
  }).slice(0, max).map((t) => todayItem(t, canOpen));
}

export function headline(total: number, urgent: number) {
  if (!total) return 'Rien d’urgent. Tout est à jour.';
  const s = total > 1 ? 's' : '';
  return `${total} chose${s} à régler${urgent ? `, dont ${urgent} urgente${urgent > 1 ? 's' : ''}` : ''}.`;
}
