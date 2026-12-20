import { fold, type Topic } from './stockQuestion';
export const headers = ['Dépôt', 'SKU', 'Produit', 'Stock', 'Compté', 'S1', 'S2', 'S3', 'S4'];
export type Sheet = { name: string; grid: string[][]; sample?: boolean };
export const sampleSheet: Sheet = {
  name: 'Dépôts ODS · simulation',
  sample: true,
  grid: [
    headers,
    ['Foire', 'C10', 'Cuisses 10 kg', '42', '42', '70', '84', '77', '105'],
    ['Almadies 2', 'C10', 'Cuisses 10 kg', '390', '390', '84', '98', '91', '105'],
    ['Foire', 'FR', 'Frites', '18', '18', '21', '28', '28', '35'],
    ['Almadies 2', 'FR', 'Frites', '68', '68', '35', '42', '35', '42'],
    ['Foire', 'FV', 'Foie de veau', '92', '81', '35', '28', '28', '21'],
    ['Almadies 2', 'FV', 'Foie de veau', '127', '130', '56', '63', '63', '70'],
    ['Almadies 2', 'EM', 'Emmental', '49', '49', '14', '14', '21', '21'],
    ['Foire', '', 'Emmental', '63', '63', '7', '7', '0', '7'],
  ],
};
const aliases = {
  depot: ['depot', 'magasin', 'entrepot', 'warehouse', 'site'],
  sku: ['sku', 'code', 'reference', 'ref', 'code produit', 'article code'],
  name: ['produit', 'designation', 'libelle', 'article', 'product', 'item', 'description'],
  book: [
    'stock',
    'stock theorique',
    'stock systeme',
    'theorique',
    'stock disponible',
    'stock actuel',
    'stock comptable',
    'on hand',
  ],
  count: [
    'compte',
    'comptage',
    'stock physique',
    'physique',
    'stock compte',
    'counted',
    'reel',
    'stock reel',
  ],
  expected: [
    'prevu',
    'prevus',
    'attendu',
    'attendus',
    'quantite',
    'qte',
    'qte facturee',
    'quantity',
    'qty',
    'cartons',
    'facture',
    'annonce',
  ],
  received: ['recu', 'recus', 'receptionne', 'livre', 'received', 'qte recue'],
  week1: ['s1', 'ventes s1', 'semaine 1', 'w1', 'week 1'],
  week2: ['s2', 'ventes s2', 'semaine 2', 'w2', 'week 2'],
  week3: ['s3', 'ventes s3', 'semaine 3', 'w3', 'week 3'],
  week4: ['s4', 'ventes s4', 'semaine 4', 'w4', 'week 4'],
};
type Key = keyof typeof aliases;
const keys = Object.keys(aliases) as Key[];
const norm = (s: string) => fold(s).replace(/ (?:ctns?|cartons?|unites?)$/, '');
const val = (s: string) =>
  /^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)$/.test(s) && Number(s.replace(/\s/g, '')) <= 10000000
    ? Number(s.replace(/\s/g, ''))
    : null;
const nonempty = (row: string[]) => row?.some((s) => s?.trim());
export function inspect(sheet: Sheet) {
  const grid = sheet.grid;
  const i = grid.slice(0, 25).findIndex((row) => {
    const fields = (row || []).map((s) => norm(s || ''));
    return (
      [...aliases.sku, ...aliases.name, 'lot','n lot','numero de lot','lot number'].some((a) => fields.includes(a)) &&
      [...aliases.book, ...aliases.expected].some((a) => fields.includes(a))
    );
  });
  if (i < 0)
    throw Error(
      'Je cherche une ligne avec SKU ou Produit, puis Stock ou Quantité. Utilise le modèle Excel pour les colonnes.',
    );
  const columns = {} as Partial<Record<Key, number>>;
  grid[i].forEach((v, j) => {
    const key = keys.find((k) => aliases[k].includes(norm(v || '')));
    if (!key) return;
    if (columns[key] != null)
      throw Error('Deux colonnes correspondent à « ' + v + ' ». Garde une seule colonne par mesure.');
    columns[key] = j;
  });
  const supplier = columns.book == null;
  const rows = grid
    .slice(i + 1)
    .map((raw, k) => ({ raw, line: i + k + 2 }))
    .filter((r) => nonempty(r.raw));
  if (!rows.length || rows.length > 5000)
    throw Error('Utilise un fichier avec 1 à 5 000 lignes de données.');
  const missing = rows.filter(({ raw }) => !raw[columns.sku!]?.trim()).length;
  return {
    sheet,
    columns,
    rows,
    supplier,
    missing,
    header: i,
    blanks: grid.length - i - 1 - rows.length,
  };
}
export type Source = ReturnType<typeof inspect>;
export function plan(src: Source, topic: Topic, horizon: number) {
  return [
    'Contrôler ' +
      src.rows.length +
      ' ligne' +
      (src.rows.length === 1 ? '' : 's') +
      (src.missing ? ' · ' + src.missing + ' SKU manquant' + (src.missing > 1 ? 's' : '') : ''),
    src.supplier
      ? 'Comparer les quantités annoncées et reçues'
      : 'Rapprocher les références et les comptages',
    {
      forecast: 'Estimer les ventes et les besoins sur ' + horizon + ' jours',
      transfer: 'Réserver ' + horizon + ' jours à Almadies 2 avant tout transfert',
      audit: 'Classer les écarts par nombre de cartons',
      clean: 'Isoler les doublons et les valeurs à vérifier',
    }[topic],
  ];
}
export function normalize(src: Source) {
  const c = src.columns;
  return src.rows.map(({ raw, line }) => {
    const get = (k: Key) => (raw[c[k]!] || '').trim().replace(/\s+/g, ' ');
    const name = get('name'),
      sku = get('sku').toUpperCase(),
      site = get('depot');
    const depot = /^(alm2|alm 2|almadies? 2|almadies2)$/.test(fold(site))
      ? 'Almadies 2'
      : fold(site) === 'foire'
        ? 'Foire'
        : site;
    const book = get(src.supplier ? 'expected' : 'book');
    const count = get(src.supplier && c.received != null ? 'received' : 'count');
    const sales = (['week1', 'week2', 'week3', 'week4'] as Key[]).map(get);
    return {
      line,
      name,
      sku,
      depot,
      book: val(book),
      count: val(count),
      sales: sales.map(val),
      raw,
      invalidCount: !!count && val(count) == null,
      restored: false,
      tidy: raw.some((s) => s !== s.trim().replace(/\s+/g, ' ')) || depot !== site || sku !== get('sku'),
    };
  });
}
export type Row = ReturnType<typeof normalize>[number];
export function matchRows(rows: Row[], supplier: boolean) {
  const ids = new Map<string, Set<string>>(),
    labels = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, k: string, v: string) => {
    if (!map.has(k)) map.set(k, new Set());
    map.get(k)!.add(v);
  };
  for (const r of rows)
    if (r.sku && r.name) {
      add(ids, r.name.toLowerCase(), r.sku);
      add(labels, r.sku, r.name.toLowerCase());
    }
  const matched = rows.map((r) => {
    const found = ids.get(r.name.toLowerCase());
    if (!r.sku && found?.size === 1) return { ...r, sku: [...found][0], restored: true };
    return r;
  });
  const key = (r: Row) => JSON.stringify([fold(r.depot), r.sku]);
  const seen = new Map<string, number>();
  for (const r of matched) seen.set(key(r), (seen.get(key(r)) || 0) + 1);
  const accepted: Row[] = [],
    issues: { row: Row; reason: string }[] = [];
  for (const r of matched) {
    const reason = !r.sku
      ? 'SKU absent ou ambigu'
      : (labels.get(r.sku)?.size || 0) > 1
        ? 'Libellés contradictoires'
        : !supplier && !fold(r.depot)
          ? 'Dépôt absent'
          : seen.get(key(r))! > 1
            ? 'SKU répété au même dépôt'
            : r.book === null
              ? 'Quantité absente ou invalide'
              : r.invalidCount
                ? 'Comptage invalide'
                : '';
    if (reason) issues.push({ row: r, reason });
    else accepted.push(r);
  }
  return {
    accepted,
    issues,
    restored: accepted.filter((r) => r.restored),
    tidy: matched.filter((r) => r.tidy).length,
  };
}
export function project(rows: Row[], supplier: boolean, horizon: number, now: Date) {
  const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 0)).getUTCDate();
  const month = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)));
  const compared = rows.filter((r) => r.count !== null);
  const gaps = compared
    .map((r) => ({ ...r, diff: r.count! - r.book! }))
    .filter((r) => r.diff !== 0)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  const estimates = rows
    .flatMap((r) => {
      if (supplier || r.sales.some((n) => n === null) || (r.count !== null && r.count !== r.book))
        return [];
      const weeks = r.sales as number[],
        total = weeks.reduce((a, b) => a + b, 0),
        amt = r.book!;
      const min = Math.min(...weeks),
        max = Math.max(...weeks);
      return [
        {
          ...r,
          weeks,
          total,
          daysLeft: total > 0 ? (amt * 28) / total : Infinity,
          low: Math.floor((min * days) / 7),
          mid: Math.round((total * days) / 28),
          high: Math.ceil((max * days) / 7),
          need: Math.max(0, Math.ceil((total * horizon) / 28) - amt),
          reserve: Math.ceil((max * horizon) / 7),
        },
      ];
    })
    .sort((a, b) => a.daysLeft - b.daysLeft || a.line - b.line);
  return { compared, gaps, estimates, days, month };
}
export function allocate(estimates: ReturnType<typeof project>['estimates']) {
  const donors = new Map(estimates.filter((e) => e.depot === 'Almadies 2').map((e) => [e.sku, e]));
  return estimates
    .filter((e) => e.depot === 'Foire' && e.need > 0)
    .map((r) => {
      const from = donors.get(r.sku);
      const safe = from && from.total > 0 ? Math.max(0, from.book! - from.reserve) : 0;
      return { ...r, from, qty: Math.min(safe, r.need) };
    })
    .sort((a, b) => b.qty - a.qty);
}
export async function execute(
  src: Source,
  horizon: number,
  progress: (step: string) => Promise<void>,
  now = new Date(),
) {
  if (![7, 14, 30].includes(horizon)) throw Error('Horizon invalide');
  const rows = normalize(src);
  await progress(rows.length + ' lignes lues · ' + src.blanks + ' vides ignorées');
  const result = matchRows(rows, src.supplier);
  await progress(result.tidy + ' lignes normalisées · ' + result.restored.length + ' SKU retrouvés');
  await progress(result.accepted.length + ' lignes retenues · ' + result.issues.length + ' à revoir');
  const metrics = project(result.accepted, src.supplier, horizon, now);
  await progress(metrics.compared.length + ' comptages comparés · ' + metrics.gaps.length + ' écarts');
  const moves = allocate(metrics.estimates);
  await progress(
    metrics.estimates.length +
      ' prévisions · ' +
      moves.filter((m) => m.qty).length +
      ' transferts possibles',
  );
  return { ...result, ...metrics, moves, horizon };
}
export type Study = Awaited<ReturnType<typeof execute>>;
