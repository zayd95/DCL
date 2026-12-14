import { buyers, fmt } from './decisions';
import { analyse, type Lot } from './model';
import { summary, type Snapshot } from '../screens/repLedger';

const clean = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.?!]+$/, '')
    .trim();

export function salesQuestion(text: string) {
  const q = clean(text)
    .replace(/^(est ce que |est-ce que )/, '')
    .replace('peut-il', 'peut il');
  if (
    /^(brief(ing)? commercial( du jour)?|intelligence commerciale|qui (dois.je |faut.il )?relancer( aujourd hui)?|priorites commerciales|mes commerciaux)$/.test(
      q,
    )
  )
    return { kind: 'brief' } as const;
  if (
    /^(a qui (vendre|proposer)|qui (appeler|contacter)|opportunites (de vente|commerciales))/.test(
      q,
    )
  )
    return {
      kind: 'buyers',
      product: q
        .replace(
          /^(a qui (vendre|proposer)|qui (appeler|contacter)|opportunites (de vente|commerciales))\s*/,
          '',
        )
        .replace(/^(du |le |les |la |des |de la |de l |pour |: )/, '')
        .replace(/^(aujourd hui|en priorite|maintenant)$/, ''),
    } as const;
  const account = q.match(
    /^(?:compte commercial |(?:compte|solde|plafond|situation) (?:du commercial |commercial |de |d ))(.+)$/,
  );
  if (account && !/^(stock|caisse|banque|la |mon |tresorerie)/.test(account[1]))
    return { kind: 'account', name: account[1] } as const;
  const ask = q.match(
    /^(?:simulation |simule |le commercial )?(.+?) (?:veut|demande|peut(?: il)? prendre|souhaite prendre|prendrait|:)(?: prendre)? (\d+) cartons?(.*)$/,
  );
  if (ask && !/^(vends|livre|enregistre|sors|donne|facture) /.test(q)) {
    const payment = ask[3].match(/[, ]+(?:il |elle )?(?:verse|paie|paye|avance) (\d{1,3}(?: \d{3})+|\d+)(?: f(?:cfa)?| xof)?(?: aujourd hui)?(?: et le reste (?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche))?$/);
    const terms = payment ? ask[3].slice(0,payment.index) : ask[3];
    const price = terms.match(
      /^ (?:a|pour) (\d{1,3}(?: \d{3})+|\d+)(?: f(?:cfa)?| xof)?(?: (?:le carton|par carton|l unite|chacun))?$/,
    );
    return {
      kind: 'simulation',
      name: ask[1],
      qty: Number(ask[2]),
      upfront: payment ? Number(payment[1].replaceAll(' ', '')) : 0,
      price:
        price && !ask[3].startsWith(' pour ')
          ? Number(price[1].replaceAll(' ', ''))
          : 0,
    } as const;
  }
  return null;
}

type Question = NonNullable<ReturnType<typeof salesQuestion>>;
const plural = (n: number) => (n > 1 ? 's' : '');
const example = 'Exemple · Moussa veut 50 cartons à 15 000 F le carton';

export function accountAnswer(
  q: Extract<Question, { name: string }>,
  book: Snapshot,
  today: string,
) {
  const matches = book.accounts.filter((a) => clean(a.name) === q.name);
  if (matches.length !== 1 && q.kind === 'simulation') {
    const amount = q.qty * q.price;
    if (!Number.isSafeInteger(amount) || amount <= 0 || q.qty > 2147483647)
      return 'Précise la quantité et le prix unitaire en FCFA. ' + example;
    if (!Number.isSafeInteger(q.upfront) || q.upfront > amount)
      return 'Versement à vérifier. Séparer une éventuelle avance de la vente.';
    return '**Simulation hors compte · ' + fmt(amount) + '**\nSi versement confirmé de ' +
      fmt(q.upfront) + ', reste ' + fmt(amount - q.upfront) +
      '.\nCompte commercial introuvable ou ambigu. Dette, avance, plafond et stock non vérifiés. Aucune sortie enregistrée.';
  }
  if (matches.length !== 1)
    return (
      'Compte commercial introuvable ou ambigu. Précise le nom complet enregistré. ' +
      example
    );
  const s = summary(matches[0], book.events, today);
  const lines = [
    '**' + s.name + ' · compte commercial**',
    s.balance < 0
      ? fmt(-s.balance) + ' d’avance'
      : fmt(s.balance) + ' dus, dont ' + fmt(s.late) + ' en retard',
    s.held + ' carton' + plural(s.held) + ' en dépôt-vente · ' + fmt(s.value),
    s.room === null
      ? 'Aucun plafond défini.'
      : 'Plafond ' +
        fmt(s.ceiling) +
        ' · ' +
        (s.room < 0
          ? 'dépassé de ' + fmt(-s.room)
          : fmt(s.room) + ' disponibles'),
  ];
  if (s.late) {
    const refs = s.entries.filter(
      (e) => e.outstanding > 0 && e.due && e.due < today,
    );
    lines.push(
      'À relancer · ' +
        refs
          .slice(0, 3)
          .map((e) => e.ref + ' (' + fmt(e.outstanding) + ')')
          .join(', '),
    );
  }
  if (s.check)
    lines.push(
      s.check +
        ' carton' +
        plural(s.check) +
        ' à justifier avant une nouvelle sortie.',
    );
  if (s.entries.some((e) => e.method === 'cheque'))
    lines.push('Chèques inclus au journal. Vérifier leur compensation.');
  if (q.kind === 'simulation') {
    const total = q.qty * q.price;
    if (!Number.isSafeInteger(total) || total <= 0 || q.qty > 2147483647)
      return 'Précise la quantité et le prix unitaire en FCFA. ' + example;
    if (!Number.isSafeInteger(q.upfront) || q.upfront > total)
      return 'Versement à vérifier. Séparer une éventuelle avance de la vente.';
    const net = total - q.upfront;
    const exposure = s.balance + s.value + net;
    if (q.upfront) lines.push('Si versement confirmé · ' + fmt(q.upfront) + ' versés · ' + fmt(net) + ' restant sur la vente avant imputation des avances.');
    if (s.balance > 0 && net > 0)
      lines.unshift('**Crédit à suspendre** · dette existante à régulariser avant une nouvelle sortie à crédit, même sous plafond.');
    if (s.entries.some(e=>e.method==='cheque')) lines.push('La simulation suppose les chèques honorés. Confirmer avant décision.');
    if (!Number.isSafeInteger(exposure))
      return 'Montant hors limites. Vérifie le prix et la quantité.';
    lines.unshift(
      '**Simulation · ' +
        q.qty +
        ' × ' +
        fmt(q.price) +
        ' = ' +
        fmt(total) +
        '**',
      'Exposition après sortie · ' +
        fmt(Math.max(0, exposure)) +
        (exposure < 0 ? ' · avance restante ' + fmt(-exposure) : ''),
    );
    if (s.room !== null && net > s.room) {
      lines.push(
        'Dépassement projeté · ' +
          fmt(net - s.room) +
          '. Capacité théorique sous plafond seul · ' +
          Math.max(0, Math.floor((s.room + q.upfront) / q.price)) +
          ' carton' +
          plural(Math.max(0, Math.floor((s.room + q.upfront) / q.price))) +
          '.',
      );
    } else if (s.room !== null)
      lines.push(
        'Reste sous plafond après sortie · ' + fmt(s.room - net) + '.',
      );
    lines.push('Plafond indicatif. Vérifier le stock et obtenir la décision de la direction. Aucune sortie enregistrée.');
  }
  return lines.join('\n');
}

export function salesLeads(lots: Lot[], today: string, product = '') {
  const history = lots.map((l) => analyse(l, today));
  const buyer = buyers(history, today);
  const seen = new Set<string>();
  const leads: string[] = [];
  for (const l of history.sort(
    (a, b) => (a.days ?? Infinity) - (b.days ?? Infinity),
  )) {
    if (
      !l.productId ||
      !l.review ||
      !l.review.owner ||
      l.stock <= 0 ||
      l.variance ||
      l.paid === null ||
      l.days === null ||
      l.days <= 0 ||
      l.review.expected !== l.received ||
      !clean(l.product).includes(product)
    )
      continue;
    const key = JSON.stringify([l.owner, l.productId, l.unit]);
    const b = buyer(l);
    if (!b || seen.has(key)) continue;
    seen.add(key);
    leads.push(
      '• **' +
        b.name +
        '** · ' +
        l.product +
        ' · ' +
        l.owner +
        '\n' +
        b.qty +
        ' ' +
        l.unit +
        plural(b.qty) +
        ' sur ' +
        b.refs.size +
        ' facture' +
        plural(b.refs.size) +
        ' soldée' +
        plural(b.refs.size) +
        '. Lot ' +
        l.lot +
        ' · ' +
        l.stock +
        ' ' +
        l.unit +
        plural(l.stock) +
        ' · DLC dans ' +
        l.days +
        ' j.\n' +
        (l.landed
          ? 'Coût rendu estimé · ' +
            fmt(Math.ceil(l.landed)) +
            ' par ' +
            l.unit +
            '.'
          : 'Coût à compléter avant de chiffrer.'),
    );
    if (leads.length === 3) break;
  }
  return leads.length
    ? '**Vente directe · achats soldés sur 90 jours**\n' +
        leads.join('\n') +
        '\nDemande à confirmer. Aucun message envoyé.'
    : 'Aucune piste vérifiée' +
        (product ? ' pour « ' + product + ' »' : '') +
        '. Vérifier les lots disponibles, leur propriétaire, la DLC et les factures soldées des 90 derniers jours.';
}

export async function commercialReply(
  q: Question,
  read: <T>(fn: string, args: Record<string, unknown>) => Promise<T>,
) {
  const today = new Date().toISOString().slice(0, 10);
  if (q.kind === 'buyers')
    return salesLeads(
      await read<Lot[]>('pilot_snapshot', {}),
      today,
      q.product,
    );
  if (q.kind !== 'brief')
    return accountAnswer(q, await read<Snapshot>('rep_snapshot', {}), today);
  const [book, lots] = await Promise.all([
    read<Snapshot>('rep_snapshot', {}),
    read<Lot[]>('pilot_snapshot', {}).catch(() => null),
  ]);
  const reps = book.accounts.map((a) => summary(a, book.events, today));
  const late = reps.filter((r) => r.late > 0).sort((a, b) => b.late - a.late);
  const held = reps
    .filter((r) => r.check > 0)
    .sort((a, b) => b.check - a.check);
  const lines = [
    '**Commerciaux · ' +
      fmt(late.reduce((n, r) => n + r.late, 0)) +
      ' en retard**',
  ];
  if (!reps.length) lines.push('Aucun compte commercial enregistré.');
  for (const r of late.slice(0, 3)) {
    const oldest = r.entries
      .filter((e) => e.outstanding > 0 && e.due && e.due < today)
      .sort((a, b) => a.due!.localeCompare(b.due!))[0];
    lines.push(
      '• ' +
        r.name +
        ' · ' +
        fmt(r.late) +
        ' à relancer · ' +
        oldest.ref +
        ' échue le ' +
        oldest.due,
    );
  }
  for (const r of held.slice(0, 3))
    lines.push(
      '• ' +
        r.name +
        ' · vérifier la revente ou le retour de ' +
        r.check +
        ' carton' +
        plural(r.check) +
        '.',
    );
  if (late.length > 3 || held.length > 3)
    lines.push('Trois premières priorités par catégorie.');
  if (lots) lines.push(salesLeads(lots, today));
  else {
    lines.push('Ventes directes indisponibles. Réessaie « À qui vendre ? ».');
  }
  lines.push(
    'Pour simuler une sortie, écris par exemple « Moussa veut 50 cartons à 15 000 F le carton ».',
  );
  return lines.join('\n');
}
