export type Receipt = {
  ref: string | null;
  day: string;
  amount: number;
  source: string;
  document: string;
  method: string;
};
export type Channel =
  'cheque' | 'virement' | 'wave' | 'orange_money' | 'especes' | 'autre';
export const channels: Record<Channel, string> = {
  virement: 'Virement',
  cheque: 'Chèque',
  wave: 'Wave',
  orange_money: 'Orange Money',
  especes: 'Espèces',
  autre: 'Autre',
};
export function parseRows(
  raw: string,
  start: string,
  end: string,
  source: string,
): Receipt[] {
  if (!raw.trim()) throw Error('Aucune ligne dans ' + source);
  return raw
    .trim()
    .split(/\r?\n/)
    .map((line, i) => {
      const cells = line.split(/[;\t]/).map((s) => s.trim());
      const [day, ref, value] = cells;
      const digits = value?.replace(/[ \u00a0\u202f]/g, '') ?? '';
      const amount = Number(digits);
      if (
        cells.length !== 3 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0, 10) !== day ||
        day < start ||
        day > end ||
        !/^\d+$/.test(digits) ||
        !Number.isSafeInteger(amount) ||
        amount <= 0
      )
        throw Error(
          source + ' · vérifier la ligne ' + (i + 1) + ' et la période.',
        );
      return {
        day,
        ref,
        amount,
        source,
        document: 'Ligne ' + (i + 1),
        method: '',
      };
    });
}
export function reconcile(
  journal: Receipt[],
  proof: Receipt[],
  office?: Receipt[],
) {
  const buckets = new Map<string, Receipt[][]>();
  const lists = office ? [journal, proof, office] : [journal, proof];
  lists.forEach((list, index) =>
    list.forEach((row, i) => {
      const ref = row.ref?.trim().toUpperCase();
      const key = ref ? 'ref:' + ref : 'missing:' + index + ':' + i;
      const bucket = buckets.get(key) ?? lists.map(() => [] as Receipt[]);
      bucket[index].push(row);
      buckets.set(key, bucket);
    }),
  );
  return [...buckets.values()]
    .map((group) => {
      const rows = group.flat();
      const status = !rows[0].ref?.trim()
        ? 'Référence absente'
        : group.some((g) => g.length > 1)
          ? 'Doublon ou paiement ventilé'
          : !group[0].length
            ? 'Absent de DEPOTEK'
            : !group[1].length
              ? 'Pièce indépendante manquante'
              : rows.some((r) => r.amount !== rows[0].amount)
                ? 'Montants différents'
                : !group.every((g) => g.length)
                  ? 'Absent du relevé du bureau'
                  : rows.some((r) => r.day !== rows[0].day)
                    ? 'Dates différentes'
                    : 'Concordance exacte';
      return { status, rows, match: status === 'Concordance exacte' };
    })
    .sort((a, b) => Number(a.match) - Number(b.match));
}
