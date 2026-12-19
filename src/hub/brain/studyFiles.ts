import { headers, inspect, sampleSheet, type Source, type Study } from './stockStudy';

export async function readSheet(file: File) {
  if (file.size > 4 * 1024 * 1024) throw Error('Limite le fichier à 4 Mo.');
  const x = await import('xlsx');
  const csv = /\.(?:csv|tsv)$/i.test(file.name);
  const content = csv ? (await file.text()).replace(/^\uFEFF/, '') : await file.arrayBuffer();
  const book = x.read(content, {
    type: csv ? 'string' : 'array',
    raw: true,
    sheetRows: 5030,
    cellHTML: false,
  });
  const tabs = book.SheetNames.filter((n) => book.Sheets[n]?.['!ref']);
  if (tabs.length !== 1)
    throw Error('Envoie une seule feuille de stock pour éviter de mélanger les périodes.');
  const tab = book.Sheets[tabs[0]];
  const range = x.utils.decode_range(tab['!fullref'] || tab['!ref']!);
  if (range.e.r >= 5025 || range.e.c >= 80)
    throw Error('Fichier trop large. Garde jusqu’à 5 000 lignes et 80 colonnes.');
  range.s = { r: 0, c: 0 };
  const grid = x.utils.sheet_to_json<string[]>(tab, {
    range,
    header: 1,
    raw: false,
    defval: '',
    blankrows: true,
  });
  return inspect({ name: file.name, grid });
}
export async function downloadStudy(src?: Source, study?: Study) {
  const x = await import('xlsx'),
    book = x.utils.book_new();
  const add = (name: string, rows: unknown[][]) =>
    x.utils.book_append_sheet(book, x.utils.aoa_to_sheet(rows), name);
  if (src && study) {
    add('Contrôle', [
      [
        ...(src.supplier ? ['Dépôt', 'SKU', 'Produit', 'Prévus', 'Reçus'] : headers),
        'Ligne source',
        'SKU retrouvé',
        'Écart',
      ],
      ...study.accepted.map((r) => [
        r.depot,
        r.sku,
        r.name,
        r.book,
        r.count,
        ...(src.supplier ? [] : r.sales),
        r.line,
        r.restored ? 'Oui' : '',
        r.count == null ? null : r.count - r.book!,
      ]),
    ]);
    add('À vérifier', [
      ['Ligne', 'Motif', ...src.sheet.grid[src.header]],
      ...study.issues.map(({ row, reason }) => [row.line, reason, ...row.raw]),
    ]);
    add('Source', src.sheet.grid);
  } else add('Exemple fictif', sampleSheet.grid);
  x.writeFile(book, study ? 'OURY-controle.xlsx' : 'OURY-modele.xlsx');
}
