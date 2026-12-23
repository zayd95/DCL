import { analyse, type Lot } from '../pilot/model';
import { fmt } from '../pilot/decisions';
import { summary, type Snapshot } from '../screens/repLedger';

const DAY = 86400000;
const age = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / DAY;
const median = (a: number[]) => {
  const ordered = [...a].sort((x, y) => x - y);
  return (
    (ordered[Math.floor((a.length - 1) / 2)] +
      ordered[Math.floor(a.length / 2)]) /
    2
  );
};

// Count purchase days once even if an invoice spans several lots.
export function reorder(lots: Lot[], today: string, concise = false) {
  const history = new Map<
    string,
    {
      name: string;
      product: string;
      owner: string;
      days: Set<string>;
      sku: string;
      open: boolean;
    }
  >();
  const available = new Set<string>();
  for (const lot of lots) {
    const l = analyse(lot, today);
    if (!l.productId || !l.review?.owner) continue;
    const sku = JSON.stringify([l.owner, l.productId, l.unit]);
    if (
      l.stock > 0 &&
      l.days !== null &&
      l.days > 0 &&
      !l.variance &&
      l.review.expected === l.received &&
      l.paid !== null
    )
      available.add(sku);
    for (const s of l.sales) {
      if (
        !s.clientId ||
        s.commercial ||
        !s.issued ||
        age(today, s.issued) > 180 ||
        age(today, s.issued) < 0
      )
        continue;
      const key = JSON.stringify([sku, s.clientId]);
      const item = history.get(key) ?? {
        name: s.client,
        product: l.product,
        owner: l.owner,
        sku,
        days: new Set<string>(),
        open: false,
      };
      if (
        !s.eligible ||
        !s.uniqueClient ||
        !s.settled ||
        s.amount !== s.paid ||
        s.amount <= 0 ||
        s.qty <= 0 ||
        l.variance
      )
        item.open = true;
      item.days.add(s.issued);
      history.set(key, item);
    }
  }
  const results: { delta: number; text: string }[] = [];
  for (const item of history.values()) {
    if (item.open || !available.has(item.sku) || item.days.size < 3) continue;
    const dates = [...item.days].sort();
    const intervals = dates.slice(1).map((d, i) => age(d, dates[i]));
    const cycle = Math.round(median(intervals));
    const since = age(today, dates.at(-1)!);
    const delta = cycle - since;
    if (
      !Number.isFinite(delta) ||
      cycle < 1 ||
      delta > 7 ||
      delta < -cycle ||
      intervals.some((n) => Math.abs(n - cycle) > cycle / 2)
    )
      continue;
    results.push({
      delta,
      text: concise
        ? item.name+' · '+item.product+' ('+item.owner+') · cycle '+cycle+' j · '+
          (delta<=0?'besoin à vérifier aujourd’hui':'besoin possible dans '+delta+' j')+' · commande à confirmer avant toute sortie'
        :
        '• **' +
        item.name +
        '** · ' +
        item.product +
        ' (' +
        item.owner +
        ')\n' +
        dates.length +
        ' jours d’achat sur 180 j · rythme médian ' +
        cycle +
        ' j · dernier achat le ' +
        dates.at(-1) +
        '. ' +
        (delta <= 0
          ? 'Vérifier le besoin aujourd’hui.'
          : 'Prochain besoin possible dans ' + delta + ' j.'),
    });
  }
  return [
    ...(concise?[]:['**Réassort · estimations à 7 jours**']),
    ...results
      .sort((a, b) => a.delta - b.delta)
      .slice(0, 3)
      .map((x) => x.text),
    ...(results.length
      ? []
      : [
          'Pas de cycle fiable avec stock disponible. Il faut au moins trois dates d’achat régulières et soldées.',
        ]),
  ].join('\n');
}

export function capital(book: Snapshot, today: string, concise = false) {
  const accounts = book.accounts
    .map((a) => {
      const s = summary(a, book.events, today);
      const exposure = Math.max(0, s.balance + s.value);
      const ageMax = Math.max(
        0,
        ...s.entries
          .filter((e) => e.outstanding > 0 && e.due)
          .map((e) => age(today, e.due!)),
      );
      return { ...s, exposure, ageMax };
    })
    .filter((s) => s.exposure > 0)
    .sort((a, b) => b.exposure - a.exposure);
  const total = accounts.reduce((n, a) => n + a.exposure, 0);
  return [
    ...(concise && accounts.length ? [] : ['**Exposition commerciale · ' + fmt(total) + '**']),
    ...accounts
      .slice(0, 3)
      .map(
        (s) =>
          (concise ? s.name+' · ' :
          '• **' +
          s.name +
          '** · ' +
          fmt(s.exposure) +
          ' (' +
          Math.round((100 * s.exposure) / total) +
          ' %)\n') +
          (s.balance < 0
            ? fmt(-s.balance) + ' d’avance'
            : fmt(s.balance) + ' dus') +
          ' · ' +
          fmt(s.value) +
          ' confiés au prix de sortie.' +
          (s.late
            ? ' Relancer ' +
              fmt(s.late) +
              ' · retard maximal ' +
              s.ageMax +
              ' j.'
            : '') +
          (s.check ? ' Vérifier ' + s.check + ' carton(s).' : '') +
          (s.room !== null && s.room <= 0 ? ' Plafond atteint.' : ''),
      ),
    ...(concise ? [] : ['Avances déduites par compte. Chèques à confirmer en banque.']),
  ].join('\n');
}

export function margins(lots: Lot[], today: string, concise = false) {
  const results: { score: number; text: string }[] = [];
  for (const lot of lots) {
    const l = analyse(lot, today);
    if (
      !l.productId ||
      !l.review?.owner ||
      !l.landed ||
      l.variance ||
      l.review.expected !== l.received ||
      l.paid === null ||
      l.stock < 1 ||
      l.days === null ||
      l.days <= 0 ||
      l.days > 30 ||
      l.unit !== 'carton'
    )
      continue;
    const prices = l.sales
      .filter(
        (s) =>
          !s.commercial &&
          s.settled &&
          s.paid === s.amount &&
          s.amount > 0 &&
          s.qty > 0 &&
          s.issued &&
          age(today, s.issued) >= 0 &&
          age(today, s.issued) <= 90,
      )
      .map((s) => s.amount / s.qty);
    if (!prices.length) continue;
    const price = Math.floor(median(prices)),
      unit = price - Math.ceil(l.landed);
    const qty = Math.ceil(l.stock / l.days);
    results.push({
      score: qty * unit,
      text: concise
        ? l.product+' · '+l.owner+' · lot '+l.lot+' · '+l.stock+' cartons · DLC dans '+l.days+
          ' j · cible '+qty+' par jour · '+(unit>0?'marge estimée '+fmt(qty*unit)+'/jour au prix historique':'prix à revoir')
        :
        '• **' +
        l.product +
        '** · ' +
        l.owner +
        ' · lot ' +
        l.lot +
        ' · DLC dans ' +
        l.days +
        ' j\n' +
        qty +
        ' carton(s)/jour pour écouler ' +
        l.stock +
        ' · prix médian ' +
        fmt(price) +
        ' sur ' +
        prices.length +
        ' vente(s) soldée(s). ' +
        (unit > 0
          ? 'Marge brute estimée ' +
            fmt(unit) +
            ' par carton, soit ' +
            fmt(qty * unit) +
            ' pour ce volume.'
          : 'Prix à revoir, coût rendu ' +
            fmt(Math.ceil(l.landed)) +
            ' par carton.'),
    });
  }
  return [
    ...(concise?[]:['**Marge et DLC · 30 jours**']),
    ...results
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((x) => x.text),
    results.length
      ? concise ? '' : 'Scénario au prix historique du lot sur 90 jours. Demande et état du stock à confirmer.'
      : 'Aucun lot éligible avec coût rendu et prix soldé vérifiables.',
  ].join('\n');
}

export type Intent = 'reorder' | 'capital' | 'margins' | 'all';
export async function runAgents(
  intent: Intent,
  read: <T>(fn: string, args: Record<string, unknown>) => Promise<T>,
  today = new Date().toISOString().slice(0, 10),
) {
  const [lots, book] = await Promise.allSettled([
    intent === 'capital' ? null : read<Lot[]>('pilot_snapshot', {}),
    intent === 'capital' || intent === 'all'
      ? read<Snapshot>('rep_snapshot', {})
      : null,
  ]);
  const reports: string[] = [];
  if (intent !== 'capital') {
    if (lots.status === 'fulfilled' && lots.value) {
      if (intent !== 'margins') reports.push(reorder(lots.value, today));
      if (intent !== 'reorder') reports.push(margins(lots.value, today));
    } else
      reports.push(
        'Données des ventes indisponibles. Vérifie la connexion et les droits.',
      );
  }
  if (intent === 'all' || intent === 'capital')
    reports.push(
      book.status === 'fulfilled' && book.value
        ? capital(book.value, today)
        : 'Comptes commerciaux indisponibles. Vérifie la connexion et les droits.',
    );
  return reports.join('\n\n');
}
