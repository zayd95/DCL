import { privateStorage } from './privateStorage';
import type { Change, Meaning } from './meaning';
import { summary, names, type Snapshot, type Account, type Kind } from '../screens/repLedger';
import { norm, shortMemory } from './work';
import { numbers } from './spokenNumbers';
import { address } from './oury';

export type RepPlan = {
  id: string;
  name: string;
  undecided?: boolean;
  kind?: Kind;
  qty?: number;
  amount?: number;
  price?: number;
  method?: string;
  parent?: string;
  lot?: string;
  site?: string;
  ref?: string;
  due?: string;
};
export type RepAnswer = { text: string; plan?: RepPlan; options?: string[] };
const methods: Record<string, string> = {
  especes: 'espèces',
  wave: 'Wave',
  orange_money: 'Orange Money',
  cheque: 'chèque',
  virement: 'virement',
};
const fmt = (n: number) => new Intl.NumberFormat('fr-FR').format(n) + ' F';
const day = () => new Date().toISOString().slice(0, 10);
const balance = (n: number) => (n > 0 ? fmt(n) + ' dus' : n < 0 ? fmt(-n) + ' d’avance' : 'compte soldé');
const number = (v?: string) => (v ? Number(v.replaceAll(' ', '')) : undefined);
const clean = (s: string) =>
  norm(address(s))
    .replace(/[!?.,]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
const method = (v: string) =>
  Object.keys(methods).find((k) => new RegExp('\\b' + norm(methods[k]) + '\\b').test(v)) ??
  (/\b(?:cash|liquide|espece)\b/.test(v) ? 'especes' : undefined);
const positive = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
const valid = (p: RepPlan) =>
  !!p &&
  typeof p.id === 'string' &&
  typeof p.name === 'string' &&
  (p.name.length > 0 || p.kind === 'create') &&
  p.name.length <= 100 &&
  (!p.kind || Object.hasOwn(names, p.kind)) &&
  [p.qty, p.price, p.amount].every((n) => n === undefined || positive(n)) &&
  (!p.method || Object.hasOwn(methods, p.method)) &&
  [p.lot, p.site, p.ref, p.due, p.parent].every(
    (v) => v === undefined || (typeof v === 'string' && v.length <= 100),
  );
export function repMemory(
  scope: string,
  storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = privateStorage,
) {
  return shortMemory<RepPlan>('oury.rep.' + scope, 7 * 86400000, valid, storage);
}

export function priorities(book: Snapshot) {
  return book.accounts
    .map((a) => summary(a, book.events, day()))
    .sort((a, b) => b.late - a.late || b.check - a.check || b.balance - a.balance);
}
export function attention(book: Snapshot) {
  const list = priorities(book).filter((x) => x.late || x.check);
  if (!list.length) return;
  const x = list[0];
  return (
    x.name +
    ' · ' +
    (x.late ? fmt(x.late) + ' en retard' : x.check + ' cartons à vérifier') +
    (list.length > 1 ? ' · +' + (list.length - 1) : '')
  );
}
const listQuery =
  /^(?:(?:montre[- ]moi |affiche |donne[- ]moi |liste |qui sont |fais[- ]moi )?(?:(?:la liste|le point|un point|les comptes|la situation|le bilan) (?:sur |de )?)?(?:mes |les |nos |des )?commerciaux(?: en retard)?|qui (?:me doit|dois[- ]je relancer|est en retard).*commerciaux|relances commerciales|dettes des commerciaux)$/;
const personal =
  /\b(?:son compte|ses (?:cartons|versements|paiements|dettes|avances|ventes)|sa situation|sa dette|son solde|son avance|(?:il|elle) (?:a|lui|me|doit|reste|prend|verse|rapporte)|lui reste|et lui|ce commercial|cette commerciale|sa derniere tranche)\b/;
const action =
  /\b(?:versement|tranche|a verse|a paye|a regle|verse|paiement|encaisse|prend|a pris|a retire|sortie|confie|a revendu|a vendu|revente declaree|retour|a rendu|a retourne|rapporte)\b/;
const correction =
  /^(?:non|en fait|corrige|rectifie|plutot|finalement|remplace|ref|reference|lot|a credit|credit|depot[- ]vente|a la revente|des la sortie|prix|quantite|montant|especes|wave|par |en |virement|cheque|orange money|echeance|demain|a (?=\d)|\d+)\b/;
const create =
  /^(?:ajoute|cree|creer|ajouter|nouveau|nouvelle|enregistre)(?: un| une| le| la)? (?:nouveau |nouvelle )?commerciale?\s*/;
export function combinedDebts(text: string) {
  return /^(?:qui (?:me |nous )?doit(?: (?:de l argent|encore de l argent|combien|quoi))?|qui (?:je dois|dois[- ]je) relancer|(?:mes |nos )?(?:debiteurs|creances)(?: clients et commerciaux)?)$/.test(
    clean(text),
  );
}
export type DirectBalance = { client_name: string; balance_xof: number; overdue_xof: number };
export function collectionAnswer(
  book: Snapshot | undefined,
  direct?: DirectBalance[],
  partial = false,
): RepAnswer {
  const reps = book ? priorities(book).filter((x) => x.balance > 0) : undefined;
  const rows = direct
    ?.filter((x) => Number(x.balance_xof) > 0)
    .map((x) => ({ name: x.client_name, balance: Number(x.balance_xof), late: Number(x.overdue_xof) }));
  function block(
    title: string,
    values?: { name: string; balance: number; late: number }[],
    truncated = false,
  ) {
    if (!values) return title + ' · lecture indisponible';
    return [
      title +
        ' · ' +
        (truncated ? 'liste partielle' : fmt(values.reduce((n, x) => n + x.balance, 0)) + ' à recevoir'),
      ...values
        .slice(0, 3)
        .map((x) => x.name + ' · ' + fmt(x.balance) + (x.late ? ' dont ' + fmt(x.late) + ' en retard' : '')),
    ].join('\n');
  }
  return {
    text: [block('Commerciaux', reps), block('Clients directs', rows, partial)].join('\n\n'),
    options: reps?.length ? reps.slice(0, 3).map((x) => 'Compte commercial ' + x.name) : ['Mes commerciaux'],
  };
}
// Network fallback. Use the same detector for routing and extraction.
function isReply(q: string, prior: RepPlan) {
  return (
    correction.test(numbers(q)) ||
    (prior.kind === 'cash' && !!method(q) && !q.includes('?') && q.split(' ').length <= 3)
  );
}
export function repIntent(text: string, prior?: RepPlan) {
  const q = clean(text);
  if (combinedDebts(q)) return true;
  if (
    !q ||
    q.length > 320 ||
    /\b(?:clients?|facture|facturer|fournisseur|mes notes|retiens|simulation|simule|brief commercial|intelligence commerciale|veut|voudrait|demande|souhaite|peut prendre|si on|et si)\b/.test(
      q,
    )
  )
    return false;
  if (prior?.kind === 'create' && /^nom /.test(q)) return true;
  if (listQuery.test(q) || create.test(q) || /\b(?:commerciale?|commerciaux)\b/.test(q)) return true;
  if (
    prior?.kind &&
    (isReply(q, prior) || /^(?:annule|abandonne|je confirme|confirme|valide|reprends le brouillon)$/.test(q))
  )
    return true;
  if (
    prior &&
    (personal.test(q) ||
      (/^(?:versement|sortie|encaisse|retour|tranche)\b/.test(q) && !/\b(?:de|pour)\b/.test(q)))
  )
    return true;
  return /^(?:combien (?:me |nous )?doit |(?:compte|solde|situation|dette|avance|plafond) (?:de |d )|(?:versement|tranche|paiement) de |(?:combien de cartons|combien d argent) .+ (?:doit|a )|(?:[a-z -]+) (?:a verse|verse|prend|a retire|a pris|a vendu|a revendu|a rendu|a retourne|me doit|nous doit|a regle|a paye)\b)/.test(
    q,
  );
}
function directory(book: Snapshot, lateOnly = false): RepAnswer {
  const rows = priorities(book).filter((x) => !lateOnly || x.late || x.check);
  if (!rows.length)
    return {
      text: lateOnly
        ? 'Aucune échéance commerciale en retard ni carton à vérifier.'
        : 'Aucun commercial enregistré. Dis « Ajoute le commercial » suivi de son nom.',
      options: ['Nouveau commercial'],
    };
  const total = (fn: (x: (typeof rows)[number]) => number) => rows.reduce((n, x) => n + fn(x), 0);
  return {
    text: [
      rows.length +
        ' compte' +
        (rows.length > 1 ? 's' : '') +
        ' · ' +
        fmt(total((x) => Math.max(x.balance, 0))) +
        ' à recevoir',
      fmt(total((x) => Math.max(-x.balance, 0))) +
        ' d’avances · ' +
        total((x) => x.held) +
        ' cartons confiés',
      ...rows
        .slice(0, 6)
        .map(
          (x) =>
            x.name +
            ' · ' +
            balance(x.balance) +
            (x.late ? ' dont ' + fmt(x.late) + ' en retard' : '') +
            (x.held ? ' · ' + x.held + ' confiés' : ''),
        ),
      ...(rows.length > 6 ? ['Les 6 premiers sont classés par retard.'] : []),
    ].join('\n'),
    options: rows.slice(0, 5).map((x) => 'Compte commercial ' + x.name),
  };
}
function profile(book: Snapshot, a: Account, q: string): RepAnswer {
  const x = summary(a, book.events, day());
  const credits = x.entries.filter((e) => e.kind === 'cash');
  const held = x.entries.filter((e) => e.held > 0);
  const recent = /versement|paiement|tranche|paye|verse/.test(q)
    ? credits
    : /cartons|confie|invendu/.test(q)
      ? held
      : x.entries;
  const details = [
    x.name + ' · ' + balance(x.balance),
    fmt(x.late) + ' en retard · ' + x.held + ' cartons confiés (' + fmt(x.value) + ')',
    x.room == null
      ? 'Aucun plafond défini'
      : x.room < 0
        ? 'Plafond dépassé de ' + fmt(-x.room)
        : fmt(x.room) + ' disponibles sur le plafond',
    ...(x.check ? [x.check + ' cartons à contrôler aujourd’hui.'] : []),
    ...recent
      .slice(0, 3)
      .map((e) =>
        [
          e.stamp?.slice(0, 10),
          names[e.kind],
          e.ref,
          e.qty && e.qty + ' cartons',
          e.held && e.held + ' restants',
          e.amount && fmt(Math.abs(e.amount)),
          methods[e.method],
          e.due && 'échéance ' + e.due,
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    ...(!recent.length ? ['Aucun mouvement correspondant.'] : []),
    ...(credits.some((e) => e.method === 'cheque')
      ? ['Le solde inclut des chèques inscrits. Compensation à vérifier.']
      : []),
  ];
  return {
    text: details.join('\n'),
    plan: { id: a.id, name: a.name },
    options: ['Versement du commercial ' + a.name, 'Sortie du commercial ' + a.name],
  };
}
export function preview(plan: RepPlan, book: Snapshot): RepAnswer {
  if (!valid(plan)) return { text: 'Vérifie les chiffres et le nom. Le brouillon précédent reste inchangé.' };
  if (plan.kind === 'create')
    return {
      plan,
      text: 'Nouveau commercial · ' + plan.name + '\nVérifie le nom et le plafond avant de créer le compte.',
    };
  const a = book.accounts.find((a) => a.id === plan.id && a.name === plan.name);
  if (!a) return { text: 'Ce compte a changé. Redonne le nom complet du commercial.' };
  if (plan.ref && book.events.some((e) => e.account === a.id && norm(e.ref) === norm(plan.ref!)))
    return { text: 'Cette référence figure déjà dans le journal. Vérifie le reçu.' };
  if (plan.undecided)
    return {
      plan,
      text: plan.name + ' · Dette dès la sortie ou à la revente ?',
      options: ['Dès la sortie', 'À la revente'],
    };
  if (!plan.kind) return profile(book, a, '');
  const x = summary(a, book.events, day());
  const { kind, qty, amount, price, method: m } = plan;
  const source = x.entries.find((e) => e.held > 0 && String(e.id) === plan.parent);
  if ((kind === 'return' || kind === 'sold') && (!source || (qty && qty > source.held)))
    return {
      text:
        'Vérifie le bon de dépôt-vente et les cartons encore confiés.' +
        (source ? ' Il reste ' + source.held + ' cartons.' : ''),
    };
  const product = qty && (source?.price || price) ? qty * (source?.price || price!) : 0;
  if (!Number.isSafeInteger(product)) return { text: 'Vérifie le prix et la quantité.' };
  const delta = kind === 'cash' ? -(amount || 0) : kind === 'credit' || kind === 'sold' ? product : 0;
  const note =
    kind === 'cash' && !amount
      ? 'Quel montant a-t-il versé ?'
      : kind === 'cash' && !m
        ? 'Par quel moyen de paiement ?'
        : kind !== 'cash' && !qty
          ? 'Combien de cartons ?'
          : (kind === 'credit' || kind === 'deposit') && !price
            ? 'Quel prix par carton ?'
            : '';
  if (kind === 'cash') {
    const detail = amount ? fmt(amount) + (m ? (m === 'especes' ? ' en ' : ' par ') + methods[m] : '') : '';
    const who = detail ? detail + ' pour ' + x.name + '.' : x.name + ' · ' + balance(x.balance);
    const result =
      amount && x.balance === amount
        ? 'Après validation, le compte sera soldé.'
        : 'Après validation, il restera ' + balance(x.balance - (amount || 0)) + '.';
    return {
      plan,
      text: [
        who,
        plan.ref && 'Reçu ' + plan.ref,
        note || result,
        m === 'cheque' ? 'Vérifie la compensation auprès de la banque avant de confirmer.' : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }
  const caption = [
    names[kind],
    qty && qty + ' cartons',
    price && fmt(price) + '/carton',
    amount && fmt(amount),
    m && methods[m],
    plan.lot,
    plan.site,
    plan.ref,
    source?.ref,
    plan.due,
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    text: [
      x.name + ' · ' + balance(x.balance),
      caption,
      note ||
        (kind === 'deposit'
          ? fmt(product) + ' confiés. Dette à la revente seulement.'
          : kind === 'return'
            ? 'Vérifie l’état des cartons avant de les remettre en stock.'
            : 'Après validation · ' + balance(x.balance + delta)),
      m === 'cheque' ? 'Chèque à vérifier auprès de la banque avant de compter la somme disponible.' : '',
      (kind === 'credit' || kind === 'deposit') && x.room != null && product > x.room
        ? 'Plafond dépassé. Sortie bloquée.'
        : '',
      'Brouillon uniquement.',
    ]
      .filter(Boolean)
      .join('\n'),
    plan,
  };
}

const moneyDigits = /\b(\d{1,3}(?: \d{3})+|\d+)\b/g;
export function repAnswer(raw: string, book: Snapshot, prior?: RepPlan): RepAnswer {
  const q = clean(raw);
  if (listQuery.test(q)) return directory(book, /retard|relance/.test(q));
  if (q === 'nouveau commercial')
    return {
      text: 'Vérifie le nom et le plafond avant de créer le compte.',
      plan: { id: '', name: '', kind: 'create' },
    };
  if (create.test(q) || (prior?.kind === 'create' && /^nom /.test(q))) {
    const name = address(raw)
      .replace(/[.!?]+$/, '')
      .slice((q.match(create)?.[0] || 'nom ').length)
      .trim();
    if (!name || name.length > 100 || !/^[-\p{L}\d’' .]+$/u.test(name))
      return { text: 'Dis « Ajoute le commercial » suivi de son nom complet.' };
    const found = book.accounts.filter((a) => norm(a.name) === norm(name));
    return found.length
      ? { text: 'Ce commercial existe déjà.', options: ['Compte commercial ' + found[0].name] }
      : preview({ kind: 'create', id: '', name }, book);
  }
  if (
    prior &&
    /^(?:reprends le brouillon|reprends le dossier commercial|reprends le brouillon commercial|confirme|je confirme|valide)$/.test(
      q,
    )
  )
    return preview(prior, book);
  const parts = ' ' + q.replace(/[,:]/g, ' ') + ' ';
  const named = book.accounts.filter((a) => q === 'compte commercial ' + norm(a.name));
  const exact = named.length ? named : book.accounts.filter((a) => parts.includes(' ' + norm(a.name) + ' '));
  const matches = exact.length
    ? exact
    : book.accounts.filter((a) =>
        norm(a.name)
          .split(/ +/)
          .some(
            (n) =>
              n.length >= 3 &&
              !/^(?:les|des|commercial|client|sarl|foire|compte|vente|depot|wave)$/.test(n) &&
              parts.includes(' ' + n + ' '),
          ),
      );
  const subject = q.match(
    /^(?:(?:le |la )?commerciale? )?([a-z -]+?) (?:a (?:pris|retire|paye|regle|revendu|vendu|rendu|retourne|verse)|prend|verse|me doit|nous doit)\b/,
  )?.[1];
  if (
    subject &&
    !/^(?:il|elle|qui|combien|que|quel montant)$/.test(subject) &&
    matches.length === 1 &&
    subject !== norm(matches[0].name) &&
    !norm(matches[0].name).split(' ').includes(subject)
  ) {
    return {
      text: 'Vérifie le nom complet du commercial avant de continuer.',
      options: ['Compte commercial ' + matches[0].name],
    };
  }
  const explicit = /\bcommerciale?\b/.test(q);
  const edit = !!prior?.kind && isReply(q, prior) && !explicit;
  const a =
    matches.length === 1
      ? matches[0]
      : !matches.length &&
          !explicit &&
          prior &&
          (edit ||
            personal.test(q) ||
            (/^(?:versement|sortie|encaisse|retour|tranche)\b/.test(q) && !/\b(?:de|pour)\b/.test(q)))
        ? book.accounts.find((r) => r.id === prior.id && r.name === prior.name)
        : undefined;
  if (!a) {
    if (!matches.length && /^(?:commerciaux|commercial|commerciale|les comptes commerciaux)$/.test(q))
      return directory(book);
    return {
      text: matches.length
        ? 'Plusieurs comptes correspondent. Choisis le nom complet.'
        : 'Je ne trouve pas de compte commercial certain. Précise le nom complet ou dis « Ajoute le commercial » suivi de son nom.',
      options: matches.slice(0, 5).map((a) => 'Compte commercial ' + a.name),
    };
  }
  const line = numbers(q.replace(norm(a.name), ' ').replace(/\b(?:almadies (?:2|deux)|alm2)\b/g, 'almadies'))
    .replace(/\s+/g, ' ')
    .trim();
  if (
    !edit &&
    (!action.test(line) ||
      /^(?:combien|qui|quel|quand|montre|est.ce|historique|donne|dernier|ses |sa |solde|liste)/.test(q) ||
      /[?]$/.test(raw.trim()) ||
      /\b(?:reste|doit|historique|dernier|derniere|deja|a t il|a t elle)\b/.test(q))
  )
    return profile(book, a, q);
  const bad = {
    text: 'Je garde le compte inchangé. Précise une opération et un montant ou une quantité à la fois.',
  };
  if (
    /\d[.,]\d|(?:^| )[-+−]\s*\d|\b(?:moins|environ|ou|virgule|demi|usd|eur|demande|si|sauf|jamais|annule|pas)\b/.test(
      line.replace(/\bpas \d+$/, ''),
    )
  )
    return bad;
  const cash = /\b(?:versement|verse|tranche|paiement|encaisse|paye|regle)\b/.test(line);
  const goods = /\b(?:cartons?|prend|pris|sortie|revendu|rendu|retour|confie|vendu)\b/.test(line);
  if (cash && goods)
    return {
      text: 'Sépare la sortie du versement pour éviter de compter la tranche deux fois. Commence par le mouvement de cartons.',
    };
  if (edit && prior?.id !== a.id)
    return { text: 'La correction vise un autre compte. Reprends le dossier ou abandonne-le.' };
  const draft: RepPlan = edit && prior?.id === a.id ? { ...prior } : { id: a.id, name: a.name };
  const sold = /\b(?:revendu|a vendu|revente declaree)\b/.test(line);
  const back = /\b(?:rendu|retourne|retour|rapporte)\b/.test(line);
  const deposit = /\b(?:depot[- ]vente|a la revente|apres revente|confie)\b/.test(line);
  const credit = /\b(?:credit|des la sortie|a la sortie)\b/.test(line);
  if (
    [sold, back, deposit, credit].filter(Boolean).length > 1 ||
    (cash && (deposit || credit || back || sold))
  )
    return bad;
  if (edit && ((sold && draft.kind !== 'sold') || (back && draft.kind !== 'return'))) return bad;
  if (!edit || !draft.kind) {
    draft.kind = cash ? 'cash' : back ? 'return' : sold ? 'sold' : deposit ? 'deposit' : 'credit';
  } else if (credit || deposit) {
    if (!['credit', 'deposit'].includes(draft.kind)) return bad;
    draft.kind = deposit ? 'deposit' : 'credit';
    delete draft.undecided;
  }
  const ticket = line.match(/\b(?:ref|reference|recu|bon) (?:numero )?([a-z0-9_-]+)/)?.[1];
  const lot = line.match(/\blot ([a-z0-9_-]+)/)?.[1];
  const due = line.match(/\b(\d{4}-\d\d-\d\d)\b/)?.[1];
  const input = line
    .replace(/\b(?:lot|ref|reference|recu|bon) (?:numero )?[a-z0-9_-]+/g, '')
    .replace(/\b\d{4}-\d\d-\d\d\b/g, '')
    .replace(/(?:,? pas | au lieu de )\d+$/, '');
  const amounts = Array.from(input.matchAll(moneyDigits), (m) => number(m[1])!);
  if (ticket) {
    if (book.events.some((e) => e.account === a.id && norm(e.ref) === norm(ticket)))
      return {
        text:
          'Cette référence figure déjà dans le compte de ' + a.name + '. Vérifie le reçu avant de continuer.',
      };
    draft.ref = ticket.toUpperCase();
  }
  if (draft.kind === 'create') return { text: 'Ouvre le formulaire de création pour renseigner le compte.' };
  if (draft.kind === 'cash') {
    if (goods || amounts.length > 1 || lot || due) return bad;
    if (amounts.length) draft.amount = amounts[0];
    const m = method(input);
    if (m) draft.method = m;
    if ((input.match(/\b(?:cheque|especes?|wave|cash|virement|orange money)\b/g) || []).length > 1)
      return bad;
  } else {
    if (cash || method(input)) return bad;
    const qty = number(input.match(/(\d{1,3}(?: \d{3})+|\d+) cartons?\b/)?.[1]);
    const price = number(input.match(/\b(?:prix(?: de)?|a) (\d{1,3}(?: \d{3})+|\d+)\b/)?.[1]);
    if (amounts.length > Number(qty != null) + Number(price != null) && amounts.length > 1) return bad;
    if (price != null && (draft.kind === 'sold' || draft.kind === 'return'))
      return { text: 'Le prix est fixé par le bon de dépôt-vente. Précise seulement la quantité.' };
    if (qty != null) draft.qty = qty;
    if (price != null) draft.price = price;
    if (qty == null && price == null && amounts.length === 1) {
      if (!draft.qty || draft.kind === 'sold' || draft.kind === 'return' || /\bquantite\b/.test(input))
        draft.qty = amounts[0];
      else if (!draft.price || /\bprix\b/.test(input)) draft.price = amounts[0];
      else return bad;
    }
    if (lot) draft.lot = lot.toUpperCase();
    if (/\bfoire\b/.test(line) && /\balmadies\b/.test(line)) return bad;
    if (/\bfoire\b/.test(line)) draft.site = 'FOIRE';
    if (/\balmadies\b/.test(line)) draft.site = 'ALM2';
    if (due) draft.due = due;
    if (draft.kind === 'return' || draft.kind === 'sold') {
      const held = book.events.filter(
        (e) =>
          e.account === a.id &&
          e.held > 0 &&
          (!draft.lot || norm(e.lot) === norm(draft.lot)) &&
          (!draft.site || e.depot === draft.site),
      );
      if (held.length !== 1)
        return {
          text: held.length
            ? 'Plusieurs bons. Précise le lot et le dépôt.'
            : 'Aucun bon correspondant avec des cartons encore confiés.',
          plan: { ...draft, parent: undefined },
        };
      draft.parent = String(held[0].id);
    }
    if (!edit && !credit && !deposit && !back && !sold) draft.undecided = true;
  }
  if (draft.undecided && valid(draft))
    return {
      text:
        a.name +
        ' · ' +
        (draft.qty ? draft.qty + ' cartons. ' : '') +
        'Dette dès la sortie ou seulement à la revente ?',
      plan: draft,
      options: ['Dès la sortie', 'À la revente'],
    };
  return preview(draft, book);
}

export function preset(plan: RepPlan, book: Snapshot) {
  if (!valid(plan) || !plan.kind || plan.undecided)
    throw Error('Reprends le dossier commercial avant de continuer.');
  const values: Record<string, string> = {};
  if (plan.kind === 'create') {
    if (book.accounts.some((a) => norm(a.name) === norm(plan.name))) throw Error('Ce compte existe déjà.');
    return { name: plan.name };
  }
  const a = book.accounts.find((a) => a.id === plan.id && a.name === plan.name);
  if (!a) throw Error('Compte modifié ou indisponible.');
  if (plan.kind === 'sold' || plan.kind === 'return') {
    const parent = book.events.find((e) => e.account === a.id && String(e.id) === plan.parent && e.held > 0);
    if (!parent || (plan.qty && plan.qty > parent.held))
      throw Error('Le stock confié a changé. Vérifie le bon.');
    values.parent = plan.parent!;
  }
  for (const key of ['qty', 'price', 'amount', 'ref', 'method', 'due'] as const)
    if (plan[key] != null) values[key] = String(plan[key]);
  if (plan.lot) {
    const matches = book.stock.filter((s) => {
      const [, lot, , site] = s.label.split(' · ');
      return norm(lot || '') === norm(plan.lot!) && (!plan.site || site === plan.site);
    });
    if (matches.length === 1) values.stock = matches[0].lot + '|' + matches[0].depot;
  }
  return values;
}

// A semantic turn proposes fields only. Resolve identities and balances against
// the live ledger. No model-generated ID or computed balance is accepted.
export function commercialChange(
  action: Meaning['action'],
  fields: Change,
  book: Snapshot,
  prior?: RepPlan,
): RepAnswer {
  const unknown = { text: 'Quel commercial exactement ? Le brouillon reste inchangé.' };
  const unclear = { text: 'Précise ce que tu veux modifier. Le brouillon reste inchangé.' };
  if (action === 'rep_list') return directory(book);
  const { person, amount, method, qty, price, lot, depot, terms, ref } = fields;
  const matches = person
    ? book.accounts.filter((x) => norm(x.name) === norm(person))
    : book.accounts.filter((x) => x.id === prior?.id && x.name === prior?.name);
  if (matches.length !== 1) {
    if (person) return repAnswer('Compte commercial ' + person, book);
    return unknown;
  }
  const a = matches[0];
  if (action === 'rep_account') return profile(book, a, '');
  if (prior?.kind && a.id !== prior.id) return unknown;
  const cash = action === 'rep_payment' || (action === 'continue' && prior?.kind === 'cash');
  const issue =
    action === 'rep_issue' || (action === 'continue' && ['deposit', 'credit'].includes(prior?.kind || ''));
  if (!cash && !issue) return unclear;
  const plan: RepPlan = prior?.kind ? { ...prior } : { id: a.id, name: a.name };
  if (cash) {
    if (
      (plan.kind && plan.kind !== 'cash') ||
      Object.keys(fields).some((k) => !['person', 'amount', 'method', 'ref'].includes(k))
    )
      return unclear;
    plan.kind = 'cash';
    if (amount) plan.amount = Number(amount);
    if (method) plan.method = method;
  } else {
    if (
      (plan.kind && !['credit', 'deposit'].includes(plan.kind)) ||
      Object.keys(fields).some((k) => !['person', 'qty', 'price', 'lot', 'depot', 'terms', 'ref'].includes(k))
    )
      return unclear;
    if (!plan.kind) {
      plan.kind = 'credit';
      plan.undecided = true;
    }
    if (terms === 'deposit' || terms === 'credit') {
      plan.kind = terms;
      delete plan.undecided;
    }
    if (qty) plan.qty = Number(qty);
    if (price) plan.price = Number(price);
    if (lot) plan.lot = lot;
    if (depot) {
      const code = norm(depot);
      if (code === 'foire') plan.site = 'FOIRE';
      else if (['almadies 2', 'almadies deux', 'alm2'].includes(code)) plan.site = 'ALM2';
      else return { text: 'Quel dépôt pour cette sortie ?' };
    }
  }
  if (ref) plan.ref = ref;
  return preview(plan, book);
}
