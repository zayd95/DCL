import type { Source } from './stockStudy';
import { normalize } from './stockStudy';
import { fold } from './stockQuestion';

const count = (n: number) => n.toLocaleString('fr-FR') + ' carton' + (n === 1 ? '' : 's');
export function site(value?: string) {
  const name = fold(value || '');
  if (/^(alm2|alm 2|almadies ?(deux|2))$/.test(name)) return 'ALM2';
  if (name === 'foire') return 'FOIRE';
}
function label(code: string) {
  return code === 'ALM2' ? 'ALMADIES 2' : code;
}
export function fileStock(
  src: Source,
  byLot: boolean,
  depot?: string,
  product?: string,
  entityName?: string,
) {
  const columns = src.sheet.grid[src.header].map(fold);
  const lots = columns.flatMap((c, i) => (/^(lot|n lot|numero de lot|lot number)$/.test(c) ? [i] : []));
  const unit = columns.findIndex((c) => /^(unite|unit|conditionnement)$/.test(c));
  const entity = columns.findIndex((c) => /^(entite|societe|proprietaire)$/.test(c));
  const source = 'Fichier · ' + src.sheet.name + ' · lecture seule';
  if (byLot && lots.length !== 1)
    return source + '\nIl me faut une colonne Lot unique pour ventiler ces lignes.';
  if (depot && !site(depot)) return source + '\nQuel dépôt du fichier veux-tu consulter ?';
  const seen = new Set<string>();
  const groups = new Map<string, number>();
  let total = 0;
  if (entityName && entity < 0) return source + '\nLe tableau ne précise pas le propriétaire.';
  const rows = normalize(src).filter(
    (r) =>
      (!depot || site(r.depot) === site(depot)) &&
      (!product || fold(r.name).includes(fold(product)) || fold(r.sku) === fold(product)) &&
      (!entityName || fold(r.raw[entity] || '') === fold(entityName)),
  );
  if (!rows.length) return source + '\nAucune ligne correspondante dans le fichier.';
  if (src.columns.book != null && src.columns.expected != null)
    return source + '\nTu veux le stock ou la quantité annoncée ?';
  for (const r of rows) {
    const lot = r.raw[lots[0]]?.trim();
    const id = JSON.stringify([fold(r.depot), r.sku || fold(r.name), lot, r.raw[entity]]);
    if (
      r.book == null ||
      /^(?:sous )?total(?: general)?$/.test(fold(r.name || r.sku)) ||
      (!r.name && !r.sku && !lot) ||
      /^(sous )?total\b/.test(fold(r.raw.join(' '))) ||
      (unit >= 0 && !/^(cartons?|ctns?)$/.test(fold(r.raw[unit] || ''))) ||
      (byLot && !lot) ||
      seen.has(id)
    )
      return source + '\nLigne ' + r.line + ' ambiguë ou répétée. Je ne donne pas de total incertain.';
    seen.add(id);
    const key =
      [entity >= 0 ? r.raw[entity] || 'Entité à vérifier' : '', label(site(r.depot) || r.depot), byLot && lot]
        .filter(Boolean)
        .join(' · ') || 'Fichier';
    groups.set(key, (groups.get(key) || 0) + r.book);
    total += r.book;
  }
  const mixed = entity >= 0 && new Set(rows.map((r) => fold(r.raw[entity] || ''))).size > 1;
  return [
    source,
    !mixed && (src.supplier ? 'Quantité annoncée' : 'Stock') + ' · ' + count(total),
    ...(groups.size === 1 && !byLot && entity < 0 && !depot ? [] : [...groups])
      .slice(0, 50)
      .map(([key, n]) => key + ' · ' + count(n)),
    groups.size > 50 && 'Détail limité aux 50 premiers groupes.',
  ]
    .filter(Boolean)
    .join('\n');
}

export type Position = {
  lot_id: string;
  depot_code: string;
  product_name: string;
  lot_number: string;
  quantity: number | string;
  unit_type: string;
  fefo_status?: string;
};
export type Ownership = { id: string; reviews: { owner: string }[] };
export type StockDepot = { code: string; name: string };
type DepotMatch = { start: number; end: number; code: string };

function depotAliases(depot: StockDepot) {
  const code = fold(depot.code);
  const name = fold(depot.name);
  const canonical = site(depot.code);
  return [...new Set([code, name, name.replace(/ demo$/, ''), ...(canonical === 'ALM2'
    ? ['almadies 2', 'almadies deux', 'alm 2'] : [])])].filter((alias) => alias.length > 2);
}

export function stockDepotMatches(text: string, depots: StockDepot[]) {
  const query = ' ' + fold(text) + ' ';
  const matches: DepotMatch[] = [];
  for (const depot of depots) {
    for (const alias of depotAliases(depot)) {
      const term = ' ' + alias + ' ';
      for (let start = query.indexOf(term); start >= 0; start = query.indexOf(term, start + 1))
        matches.push({ start, end: start + term.length, code: depot.code });
    }
  }
  return [...new Set(matches.filter((match) => !matches.some((other) =>
    other.start <= match.start && other.end >= match.end &&
    (other.start < match.start || other.end > match.end)
  )).map(({ code }) => code))];
}

export function stockDepotFollowUp(text: string, depots: StockDepot[]) {
  const q = fold(text).replace(/^(?:et |and )?(?:a |au |at |in |dans |pour )?/, '')
    .replace(/ (?:seulement|uniquement|only)$/, '');
  return depots.some((depot) => depotAliases(depot).includes(q));
}

export function stockReport(
  rows: Position[],
  owners: Ownership[],
  depot?: string,
  entity?: string,
  product?: string,
  depots?: StockDepot[],
) {
  const code = depot && (depots ? depots.find((d) => d.code === depot)?.code : site(depot));
  if (depot && !code) return 'De quel dépôt parles-tu ?';
  const ownership = new Map(owners.map((l) => [l.id, l.reviews[0]?.owner?.trim().toUpperCase()]));
  const groups = new Map<string, { name: string; qty: number; unit: string; details: string[] }>();
  const source = 'Depotek · stock physique en dépôt';
  let unknown = false;
  for (const row of rows) {
    if (code && (depots ? row.depot_code : site(row.depot_code)) !== code) continue;
    if (product && !fold(row.product_name).includes(fold(product))) continue;
    const owner = ownership.get(row.lot_id);
    if (!owner) unknown = true;
    if (entity && owner !== entity) continue;
    const unit = row.unit_type;
    const depotName = site(row.depot_code) ? label(site(row.depot_code)!) :
      depots?.find((d) => d.code === row.depot_code)?.name || row.depot_code;
    const name = [depotName, owner || 'Propriétaire à vérifier'].join(
      ' · ',
    );
    const key = JSON.stringify([name, unit]);
    const group = groups.get(key) || { name, qty: 0, unit, details: [] };
    const n = Number(row.quantity);
    if (!Number.isFinite(n) || n <= 0 || !Number.isSafeInteger(Math.round(n * 1000)))
      return 'Quantité non vérifiable. Aucun total annoncé.';
    group.qty += Math.round(n * 1000);
    if (!Number.isSafeInteger(group.qty)) return 'Volume trop élevé pour fournir un total fiable.';
    group.details.push(row.product_name + ' · ' + row.lot_number + ' · ' + n.toLocaleString('fr-FR') +
      (row.fefo_status === 'EXPIRE' ? ' (périmé)' : row.fefo_status === 'INCONNU' ? ' (date inconnue)' : ''));
    groups.set(key, group);
  }
  const lines = [source];
  for (const g of groups.values())
    lines.push(
      g.name +
        ' · ' +
        (g.unit === 'carton' ? count(g.qty / 1000) : (g.qty / 1000).toLocaleString('fr-FR') + ' ' + g.unit),
      ...g.details.slice(0, 12),
      ...(g.details.length > 12 ? ['Détail limité aux 12 premiers lots.'] : []),
    );
  if (!groups.size)
    lines.push('Aucun lot identifié pour cette demande' + (entity ? ' chez ' + entity : '') + '.');
  if (groups.size) lines.push('Hors transit et cartons confiés. Réservations non vérifiées.');
  if (unknown) lines.push('Certains propriétaires restent à vérifier. Aucun rattachement supposé.');
  return lines.join('\n');
}


// Keep the last lookup local. Only a product literally named in the new
// message can be marked as a filter, never the rest of the catalogue.
export type StockScope = { depot?: string; entity?: string; product?: string; products: string[]; depots?: StockDepot[] };

export function productFollowUp(text: string, scope?: StockScope) {
  if (!scope) return;
  const q = fold(text);
  for (const product of scope.products) {
    const name = fold(product);
    if (!name || !q.endsWith(name)) continue;
    const prefix = q.slice(0, -name.length);
    if (/^(et )?((si )?on (se limite|filtre|regarde) |seulement |uniquement )?(pour |sur |au |aux )?(le |la |les |l )?$/.test(prefix))
      return product;
  }
}
