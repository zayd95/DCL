import { fold } from './stockQuestion';
import { normalize, type Source } from './stockStudy';
import { site } from './inventory';

export type DeliveryLine = {
  product: string;
  lot: string;
  expected: string;
  expiry: string;
  received: string;
};
export type Delivery = { reference: string; depot: string; container: string; lines: DeliveryLine[] };
export type Reading = {
  name: string;
  content: string;
  delivery: Delivery;
  blocked?: string;
  summary: string;
};
const single = (items: string[]) => {
  const values = [...new Set(items.filter(Boolean))];
  return values.length === 1 ? values[0] : '';
};
const date = (s: string) => (/^\d{4}-\d\d-\d\d$/.test(s) ? s : '');
const ref = (s: string) => (/^[\w./-]{1,50}$/.test(s) ? s : '');
const quantity = (s: string) => (/^[1-9]\d{0,5}$/.test(s) ? s : '');

// Never use generated prose as a source of stock quantities or physical counts.
export function readDelivery(name: string, content: string, src?: Source, multiple = false): Reading {
  const body = content
    .split('\n')
    .filter((s) => !s.startsWith('**') && !s.startsWith('Lecture locale'))
    .join('\n')
    .trim();
  const labels = (pattern: string) =>
    Array.from(
      body.matchAll(new RegExp('^[ \\t]*(?:' + pattern + ')[ \\t]*[:=][ \\t]*(.{1,80})$', 'gim')),
      (m) => m[1].trim(),
    );
  const label = (pattern: string) => single(labels(pattern));
  const headers = src?.sheet.grid[src.header].map(fold) || [];
  const cell = (row: string[], pattern: RegExp) => {
    const indices = headers.flatMap((h, i) => (pattern.test(h) ? [i] : []));
    return indices.length === 1 ? row[indices[0]]?.trim() || '' : '';
  };
  const rows = src ? normalize(src) : [];
  const unit = /^(unite|unit|conditionnement)$/;
  const lines: DeliveryLine[] = src
    ? rows.slice(0, 40).map((r) => ({
        product: r.sku || r.name,
        lot: ref(cell(r.raw, /^(lot|n lot|numero de lot)$/)),
        expected:
          src.supplier && (!cell(r.raw, unit) || /^cartons?$/i.test(cell(r.raw, unit)))
            ? quantity(String(r.book))
            : '',
        expiry: date(cell(r.raw, /^(dlc|expiration|date d expiration)$/)),
        received: '',
      }))
    : [
        {
          product: label('produit|product|sku|article'),
          lot: ref(label('lot|n° de lot')),
          expected: quantity(
            label('cartons|cartons pr[eé]vus|pr[eé]vus|quantit[eé]').replace(/ +cartons?$/i, ''),
          ),
          expiry: date(label('DLC|expiration')),
          received: '',
        },
      ];
  const delivery = {
    reference: ref(
      src
        ? single(rows.map((r) => cell(r.raw, /^(b l|bl|bon de livraison|reference bl)$/)))
        : label('BL|B/L|bon de livraison|r[eé]f[eé]rence'),
    ),
    container: ref(
      src
        ? single(rows.map((r) => cell(r.raw, /^(conteneur|container)$/)))
        : label('conteneur|container'),
    ),
    depot: site(src ? single(rows.map((r) => r.depot)) : label('d[eé]p[oô]t|site')),
    lines,
  };
  const mixed = [
    /^(b l|bl|bon de livraison|reference bl)$/,
    /^(conteneur|container)$/,
    /^(societe|entite|proprietaire)$/,
  ].some((re) => new Set(rows.map((r) => fold(cell(r.raw, re))).filter(Boolean)).size > 1);
  const conflicting =
    !src &&
    [
      'produit|product|article',
      'lot|n° de lot',
      'd[eé]p[oô]t|site',
      'conteneur|container',
      'BL|B/L|bon de livraison',
    ].some((k) => new Set(labels(k)).size > 1);
  const blocked = conflicting
    ? 'Plusieurs références ou lots détectés. Utilise un tableau avec une ligne par lot.'
    : multiple
      ? 'Sépare les pièces pour préparer une seule livraison à la fois.'
      : content.includes('Extrait tronqué') || rows.length > 40
        ? 'Extrait incomplet. Joins un bon complet de 40 lots maximum.'
        : src && !src.supplier
          ? 'Cet inventaire est un solde. Pour éviter de le compter deux fois, joins le bon de livraison.'
          : mixed || new Set(rows.map((r) => r.depot).filter(Boolean)).size > 1
            ? 'Sépare les bons par conteneur, dépôt et propriétaire.'
            : rows.some((r) => cell(r.raw, unit) && !/^cartons?$/i.test(cell(r.raw, unit)))
              ? 'Seuls les lots en cartons peuvent être réceptionnés ici.'
              : undefined;
  const summary = body
    .replace(/^Page \d+\s*/, '')
    .replace(/\s+/g, ' ')
    .slice(0, 155);
  return { name, content, delivery: { ...delivery, depot: delivery.depot || '' }, blocked, summary };
}

export function deliveryIntent(text: string) {
  const q = fold(text);
  return (
    /\b(ajoute|ajouter|integre|integrer|mets|mettre|rentre|entrer|importe|importer|entre|enregistre)\b.*\bstocks?\b|\b(preparer?|enregistrer?|valider?) (?:la |cette )?reception\b/.test(
      q,
    ) && !/\b(pas|sans|ne|jamais|annule|pourquoi|comment|si)\b/.test(q)
  );
}

export function readingSummary(reading: Reading) {
  const { reference, lines, depot, container } = reading.delivery;
  const first = lines[0];
  if (!first?.product && !first?.expected && !reference && !container)
    return reading.summary + (reading.summary.length === 155 ? '…' : '');
  return [
    [reference && '**' + reference + '**', container, depot === 'ALM2' ? 'Almadies 2' : depot]
      .filter(Boolean)
      .join(' · '),
    ...lines
      .slice(0, 4)
      .map((l) =>
        [
          [l.product && '**' + l.product + '**', l.expected && l.expected + ' cartons annoncés']
            .filter(Boolean)
            .join(' · '),
          [l.lot && 'Lot ' + l.lot, l.expiry && 'DLC ' + l.expiry.split('-').reverse().join('/')]
            .filter(Boolean)
            .join(' · '),
        ]
          .filter(Boolean)
          .join('\n'),
      ),
    lines.length > 4 && 'Et ' + (lines.length - 4) + ' autres lignes.',
    '\nConfirme les quantités reçues avant de solder la facture.',
  ]
    .filter(Boolean)
    .join('\n');
}
