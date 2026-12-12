// The alert remains the source of truth. Only lift values from known phrases
// for display. The full message and all action presets stay untouched.
type Alert = {
  kind: string;
  title: string;
  body: string;
  dedupe_key?: string | null;
};

export const expiredLot = (t: Alert) =>
  t.kind === 'fefo' &&
  (t.dedupe_key?.endsWith(':EXPIRE') ||
    /expiré|périmé|ne peut plus être vendu/i.test(t.title + ' ' + t.body));

export const showPrioritySale = (t: Alert) =>
  t.kind === 'fefo' && !expiredLot(t);

export function taskSummary(t: Alert) {
  if (t.kind === 'creance' && t.title.startsWith('Relancer ')) {
    const amount = t.body.match(
      /^(\d{1,3}(?:[\s,.]\d{3})+|\d+)\s*FCFA en retard/i,
    );
    if (amount) {
      const days = t.body.match(/(jusqu['’]à |dépassée de )(\d+) j/i);
      return {
        title: t.title.slice('Relancer '.length),
        detail: !days
          ? 'Impayé'
          : days[1].startsWith('jusqu')
            ? 'Retard jusqu’à ' + days[2] + ' j'
            : days[2] + ' j de retard',
        value: amount[1].replace(/[\s,.]/g, ' ') + ' F',
      };
    }
  }
  if (t.kind === 'fefo') {
    if (expiredLot(t))
      return { title: t.title, detail: 'Lot expiré', value: '' };
    const days = t.body.match(/(?:DLC|expire) dans (\d+) j/i);
    if (days) {
      const qty = t.body.match(
        /(?:^|[:·]\s*)(\d[\d ]*(?:[.,]\d+)?\s+(?:cartons?|kg|pièces?|sacs?))\b/i,
      );
      return {
        title: t.title
          .replace(/ à surveiller$/, '')
          .replace(/^Lot à écouler : /, ''),
        detail:
          days[1] === '0' ? 'DLC aujourd’hui' : 'DLC dans ' + days[1] + ' j',
        value: qty?.[1] ?? '',
      };
    }
  }
  if (t.kind === 'document' && t.title.endsWith(' à vérifier')) {
    const lines = t.body.match(/^(\d+ lignes?)\s+reconnue/i);
    if (lines)
      return {
        title: t.title.replace(/ à vérifier$/, ''),
        detail: 'À vérifier',
        value: lines[1],
      };
  }
  return null;
}
