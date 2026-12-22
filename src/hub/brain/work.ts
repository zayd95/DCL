import { privateStorage } from './privateStorage';
import type { Change } from './meaning';
import { numbers } from './spokenNumbers';
import { address } from './oury';

export const titles = {
  reception: 'Réception',
  vente: 'Facture',
  transfert: 'Transfert',
  encaissement: 'Encaissement',
};
export type Kind = keyof typeof titles;
const prompts = {
  product: 'Quel produit ?',
  qty: 'Combien de cartons ?',
  depot: 'À quel dépôt ?',
  lot: 'Quel est le numéro du lot ?',
  from: 'De quel dépôt partent les cartons ?',
  to: 'Vers quel dépôt ?',
  client: 'Quel client direct ?',
  price: 'Quel prix par carton en FCFA ?',
  amount: 'Quel montant en FCFA ?',
  method: 'Par quel moyen de paiement ?',
};
type Field = keyof typeof prompts;
type Values = Partial<Record<Field, string>>;
const fields: Record<Kind, Field[]> = {
  reception: ['product', 'qty', 'depot', 'lot'],
  transfert: ['product', 'qty', 'from', 'to'],
  vente: ['client', 'product', 'qty', 'price', 'depot'],
  encaissement: ['client', 'amount', 'method'],
};
const methods: Record<string, string> = {
  especes: 'Espèces',
  wave: 'Wave',
  orange_money: 'Orange Money',
  virement: 'Virement',
  cheque: 'Chèque',
};
export type Work = { kind: Kind; values: Values; id: string; at: number; last?: Field };
export type Feedback = { text: string; work?: Work };
export const missing = (w: Work) => fields[w.kind].find((k) => !w.values[k]);
export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const clean = (s: string) =>
  norm(address(s.trim()))
    .replace(/[.!? ]+$/, '')
    .replace(/\balmadies (?:deux|2)\b/g, 'almadies 2');
const kinds = Object.keys(titles) as Kind[];
const labels: Record<Kind, RegExp> = {
  reception: /\b(?:reception|arrivage|livraison)\b/,
  vente: /\b(?:vente|facture|facturation)\b/,
  transfert: /\btransfert\b/,
  encaissement: /\b(?:encaissement|paiement)\b/,
};
const ttl = 7 * 86400000;
const validField = (k: Field, v: string) => {
  if (!v || typeof v !== 'string' || v.length > 90) return false;
  if (k === 'qty' || k === 'price' || k === 'amount')
    return /^\d+$/.test(v) && Number.isSafeInteger(+v) && +v > 0 && +v <= 2147483647;
  if (k === 'method') return Object.hasOwn(methods, v);
  if (k === 'lot') return /^[a-z0-9][a-z0-9./_-]{0,49}$/i.test(v);
  return /^[\p{L}\d][\p{L}\d ./'’_-]*$/u.test(v);
};
function valid(w: Work) {
  return (
    w &&
    kinds.includes(w.kind) &&
    typeof w.id === 'string' &&
    Number.isSafeInteger(w.at) &&
    w.at <= Date.now() &&
    Date.now() - w.at < ttl &&
    w.values &&
    Object.keys(w.values).every(
      (k) => fields[w.kind].includes(k as Field) && validField(k as Field, w.values[k as Field]!),
    ) &&
    (!w.last || fields[w.kind].includes(w.last))
  );
}
const fmt = (s: string) => new Intl.NumberFormat('fr-FR').format(+s) + ' F';
export function describe(w: Work) {
  const { client, qty, product, price, lot, depot, from, to, amount, method } = w.values;
  return [
    titles[w.kind],
    client,
    qty ? qty + ' cartons' + (product ? ' de ' + product : '') : product,
    price && fmt(price) + '/carton',
    price && qty && 'Total ' + fmt(String(+qty * +price)),
    lot && 'lot ' + lot,
    depot,
    from && 'de ' + from,
    to && 'vers ' + to,
    amount && fmt(amount),
    method && methods[method],
  ]
    .filter(Boolean)
    .join(' · ');
}
export function feedback(work: Work, prefix = ''): Feedback {
  const next = missing(work);
  return {
    work,
    text:
      prefix +
      describe(work) +
      '\n' +
      (next
        ? prompts[next]
        : work.values.method === 'cheque'
          ? 'Chèque à vérifier. Une remise ne prouve pas l’encaissement.'
          : 'Vérifie le brouillon avant de valider.'),
  };
}
function start(q: string): Kind | undefined {
  const t = q
    .replace(/^(?:peux[- ]tu |tu peux |je (?:veux|voudrais) |on va )?/, '')
    .replace(/^(?:prepare|commence|cree|fais|enregistre|note|demarre)(?:[- ]moi)? /, '')
    .replace(/^(?:une? |la |le |ma |mon |l )/, '');
  if (
    /^(?:reception(?:ne|ner)?|arrivage|livraison|(?:j ai|on a|nous avons) (?:recu|receptionne|decharge)|(?:je viens|on vient|nous venons) de recevoir|on recoit|je recois|recu)\b/.test(
      t,
    )
  )
    return 'reception';
  if (
    /^(?:transfert|transfere|transferer|envoie|envoyer)\b/.test(t) &&
    !/\benvoyes?\b.*\brecus?\b/.test(t) &&
    (!/^envoi/.test(t) || /cartons?/.test(t))
  )
    return 'transfert';
  if (
    /^(?:facture[rz]?|vente(?: directe)?|vends|vendre|je vends|j ai vendu|on a vendu)\b/.test(t) &&
    !/\b(?:pdf|imprime|numero|hier|impayee|annule|derniere)\b/.test(t)
  )
    return 'vente';
  if (/^(?:encaisse(?:ment|r)?|paiement)\b/.test(t)) return 'encaissement';
}
const number = String.raw`(\d{1,3}(?: \d{3})+|\d+)`;
const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);
function parse(kind: Kind, text: string, w?: Work): Values | string {
  const next = w && missing(w);
  const fix =
    /^(?:pas\b|mets\b|je voulais dire\b|non\b|corrige\b|finalement\b|en fait\b|plutot\b|remplace\b|rectifie\b|c etait\b)/.test(
      text,
    );
  const old = text
    .match(/(?: au lieu de | pas |^remplace |^pas )(\d+(?: \d{3})*)\b/)?.[1]
    ?.replaceAll(' ', '');
  const q = numbers(
    text
      .replace(/ et pas /, ' pas ')
      .replace(/ au lieu de .+$/, '')
      .replace(
        /^(?:non[, ]+)?(?:corrige|finalement|en fait|plutot|rectifie|c est|c etait|mets|ce sont|il y a|je voulais dire)\b[, :]*(?:c est |plutot )?|^non[, ]+/,
        '',
      )
      .replace(/^pas .+? (?:mais|plutot) /, '')
      .replace(/^remplace .+? par /, '')
      .replace(/[, ]+pas .+$/, ''),
  )
    .replace(/\b(?:fcfa|xof|francs?(?: cfa)?|f)\b/g, ' ')
    .replace(/[:,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const bad =
    'Je garde les données précédentes. Précise une seule valeur avec son libellé, par exemple « quantité 45 ».';
  if (
    /\b(?:deux|trois|plusieurs) produits\b/.test(text) ||
    /\d[.,]\d|(?:^| )[-+−] *\d|\b(?:moins|virgule|entre|environ|ou|sauf|peut etre|pas|aucun|demi)\b/.test(
      text.replace(/^pas .+? (?:mais|plutot) /, '').replace(/[, ]+pas .+$/, ''),
    ) ||
    (q.match(/\bcartons?\b/g) || []).length > 1 ||
    /\b(?:eur|euro|usd|dollars?|tonnes?|palettes?)\b/.test(text)
  )
    return bad;
  if (kind !== 'vente' && kind !== 'encaissement' && /\b(?:prix|fcfa|francs|montant)\b/.test(text))
    return bad;
  const v: Values = {};
  const places = Array.from(q.matchAll(/\b(almadies 2|foire|alm2)\b/g), (m) =>
    m[1] === 'foire' ? 'Foire' : 'Almadies 2',
  );
  if (places.length > 2 || (places.length > 1 && kind !== 'transfert')) return bad;
  if (places.length) {
    if (kind === 'transfert') {
      if (places.length === 2) [v.from, v.to] = places;
      else if (
        /\b(?:depuis|de|depart|origine) (?:foire|alm)/.test(q) ||
        (next === 'from' && !/\b(?:vers|a|destination)\b/.test(q))
      )
        v.from = places[0];
      else v.to = places[0];
    } else v.depot = places[0];
  }
  const rest = q
    .replace(
      /\b(?:(?:au depot de|au depot|au|a|de|depuis|vers|depot|destination|depart) )?(?:almadies 2|foire|alm2)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  const lot = rest.match(/\blot (?:numero |n° ?)?([a-z0-9./_-]+)/);
  if (lot) v.lot = lot[1].toUpperCase();
  const line = rest.replace(/\blot (?:numero |n° ?)?[a-z0-9./_-]+/, '').trim();
  const qty =
    line.match(new RegExp(number + ' cartons?\\b')) ||
    line.match(/\b(?:quantite|nombre de cartons) (?:de |a )?(\d+)\b/);
  const price =
    line.match(new RegExp('(?:^| )(?:prix(?: unitaire)?(?: est| de| a)?|a) ' + number + '(?: |$)')) ||
    line.match(new RegExp(number + ' (?:le carton|par carton|l unite)'));
  if (qty) v.qty = qty[1].replaceAll(' ', '');
  if (price && kind === 'vente') v.price = price[1].replaceAll(' ', '');
  const product = line.match(
    /(?:\bcartons? (?:de |d |du )?|\bproduit )(.+?)(?= (?:a |pour |prix |client |quantite |vers |lot |au |chez |depot |dlc |chambre |fournisseur |conteneur |[0-9]+ (?:le|par) )|$)/,
  )?.[1];
  if (product && !/^(?:a|pour|vers|chez|prix|au|client|depot|lot|de|du|quantite)(?: |$)/.test(product))
    v.product = product;
  if ((line.match(/\b(?:especes?|liquide|cash|wave|orange money|virement|cheque)\b/g) || []).length > 1)
    return bad;
  const method = line.match(/\b(especes?|liquide|cash|wave|orange money|virement|cheque)\b/);
  if (method) v.method = /^espece|cash|liquide/.test(method[1]) ? 'especes' : method[1].replace(' ', '_');
  if (kind === 'encaissement') {
    if ((line.match(/\d+(?: \d{3})*/g) || []).length > 1) return bad;
    const money = line.match(new RegExp(number));
    if (money) v.amount = money[1].replaceAll(' ', '');
  }
  if (kind === 'vente' || kind === 'encaissement') {
    const who = line
      .replace(/\b(?:par|en|via) (?:especes?|liquide|cash|wave|orange money|virement|cheque)\b/, '')
      .trim()
      .match(
        /(?:\b(?:pour|client|chez) |^(?:facture|encaisse) (?:a )?|(?:\d+|paiement|encaissement) (?:de |d )| a )([a-z][a-z .-]*?)(?= (?:\d|a |prix |quantite |produit |montant |par |en |via )|$)/,
      )?.[1];
    if (who && !/^(?:pour|de|a|le|la|un|une|moi|client|par|en|via|prix|du|des)(?: |$)/.test(who))
      v.client = cap(who);
  }
  if (!Object.keys(v).length && fix && w && /^(?:du |des |de la |de l )/.test(rest))
    v.product = rest.replace(/^(?:du |des |de la |de l )/, '');
  if (!Object.keys(v).length && w) {
    const single = rest.match(new RegExp('^' + number + '$'));
    const candidates = fields[kind].filter(
      (k) => ['qty', 'amount', 'price'].includes(k) && w.values[k] && (!old || w.values[k] === old),
    );
    const target = fix || old ? (candidates.length === 1 ? candidates[0] : undefined) : next;
    if (single && target && ['qty', 'price', 'amount'].includes(target))
      v[target] = single[1].replaceAll(' ', '');
    else if (next === 'lot' && !fix && /^[a-z0-9./_-]+$/.test(rest) && !start(rest))
      v.lot = rest.toUpperCase();
    else if (
      next &&
      (next === 'client' || next === 'product') &&
      rest.length < 65 &&
      !start(rest) &&
      !fix &&
      !/^(?:oui|non|merci|ok|valide|reprends|annule|continue|je |on |il |tu |et |dis |montre|fais |salut|bonjour|quelle|combien|qui |pourquoi|comment|quand|stock|caisse|donne|mes |que |ou |rappelle|aide)/.test(
        rest,
      )
    )
      v[next] = cap(rest);
  }
  if (!Object.keys(v).length) return bad;
  if (
    Object.keys(v).some((k) => !fields[kind].includes(k as Field) || !validField(k as Field, v[k as Field]!))
  )
    return bad;
  const all = { ...w?.values, ...v };
  if (all.from && all.to && norm(all.from) === norm(all.to))
    return 'Le départ et l’arrivée doivent être différents. Quel dépôt faut-il corriger ?';
  if (all.qty && all.price && !Number.isSafeInteger(+all.qty * +all.price)) return bad;
  return v;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function workspace(scope: string, storage: () => StorageLike = privateStorage) {
  const key = 'oury.work.1.' + scope;
  let volatile: Work[] | undefined;
  let focus: string | undefined;
  function save(rows: Work[]) {
    try {
      if (rows.length) storage().setItem(key, JSON.stringify(rows));
      else storage().removeItem(key);
      volatile = undefined;
    } catch {
      volatile = rows;
    }
  }
  function list(): Work[] {
    try {
      const raw = volatile ?? JSON.parse(storage().getItem(key) || '[]');
      if (!Array.isArray(raw)) return [];
      const rows = raw.filter(valid).slice(0, 4);
      if (rows.length !== raw.length) save(rows);
      return rows;
    } catch {
      return [];
    }
  }
  function remove(id: string) {
    const rows = list();
    if (!rows.some((w) => w.id === id)) return false;
    save(rows.filter((w) => w.id !== id));
    if (focus === id) focus = undefined;
    return true;
  }
  function turn(text: string, allowed: (kind: Kind) => boolean = () => true): Feedback | undefined {
    const q = clean(text);
    const rows = list().filter((w) => allowed(w.kind));
    const active = rows.find((w) => w.id === focus);
    const named = kinds.find((k) => labels[k].test(q));
    const resume =
      /^(?:reprends|reprendre|continue|poursuis|on reprend|ou en (?:est|etait)[ -]on|on en etait ou|rappelle[- ]moi)(?: (?:sur |avec )?(?:(?:la|le|ma|mon|cette|ce|l|derniere?|de) )*(?:brouillon|operation|facture|reception|vente|transfert|paiement|encaissement)(?: en cours| en attente| de tout a l heure| d hier)?)?$/.test(
        q,
      );
    const cancel =
      /^(?:annule|efface|oublie|supprime|abandonne|laisse tomber)(?: (?:le |ce |mon |la |ma |l )?(?:brouillon|operation|brouillon de (?:reception|vente|transfert|encaissement)))?$/.test(
        q,
      );
    const menu = () => ({
      text: rows.length
        ? 'Quel brouillon veux-tu reprendre ?\n' + rows.map(describe).join('\n')
        : 'Aucun brouillon en cours sur cet appareil.',
    });
    if (/^(?:mes brouillons|mes operations en cours|qu est ce qui reste en attente)$/.test(q)) return menu();
    if (resume || cancel) {
      if (!rows.length && !/brouillon|operation/.test(q) && !named) return;
      const w = named
        ? rows.find((x) => x.kind === named)
        : (active ?? (rows.length === 1 ? rows[0] : undefined));
      if (!w) return named ? { text: 'Aucun brouillon de ce type sur cet appareil.' } : menu();
      if (cancel) {
        remove(w.id);
        return { text: 'Brouillon supprimé. Aucune opération enregistrée.' };
      }
      focus = w.id;
      return feedback(w, 'On reprend. ');
    }
    if (/^(?:confirme|je confirme|oui|ok|valide|enregistre|vas[- ]y)$/.test(q) && active)
      return feedback(active, 'Aucune écriture à la voix. ');
    if (/^(?:annule|efface|oublie|supprime)\b/.test(q)) return;
    if (/\b(?:mot de passe|code pin|cle api|password|carte bancaire|numero de carte)\b/.test(q))
      return { text: 'Garde tes codes et informations bancaires hors des brouillons.' };
    if (
      !q ||
      q.length > 450 ||
      /^(?:bonjour|salut|merci|mes notes|retiens|qui|pourquoi|comment|quels?|quelle|combien|ou |verifie|que |montre|est[- ]ce|et si|si |simule|caisse|stock|cloture|brief|audit|rappelle|fais[- ]moi le point|et hier|et aujourd|priorites|regles|donne|on en est|qu est ce|peux[- ]tu me dire)/.test(
        q,
      )
    )
      return;
    const kind = start(q);
    if (kind && !allowed(kind)) return { text: 'Ton rôle ne permet pas de préparer cette opération.' };
    const correction =
      /^(?:non\b|corrige\b|finalement\b|plutot\b|en fait\b|rectifie\b|remplace\b|je voulais dire\b|c etait\b|pas\b|mets\b)/.test(
        q,
      );
    const specific =
      /^(?:(?:le |la |au |a |du |vers |depuis |de |pour |c est )?(?:lot|client|prix|montant|quantite|produit|depot|foire|almadies|wave|especes|par virement)|.*\bcartons?\b)/.test(
        q,
      );
    const w = kind
      ? rows.find((r) => r.kind === kind)
      : (active ?? (rows.length === 1 ? rows[0] : undefined));
    if (!kind) {
      if (
        /^((?:mon |ma |le |la )?(?:solde|compte|priorite)|note pour moi|souviens|rappelle|lis mes notes|quel|a qui|quoi |mes dossiers|aide|regarde|fais )/.test(
          q,
        )
      )
        return;
      if (
        /^(?:et |pour )?(?:hier|aujourd hui)$/.test(q) ||
        /^(?:reprends|continue|oublie) (?:la |le |ma )?simulation/.test(q)
      )
        return;
      if (!w) return rows.length && (correction || specific) ? menu() : undefined;
      if (!active && !correction && !specific) return;
      if (!active && !correction && /\b(?:veut|demande|simulation|simule|combien)\b/.test(q)) return;
      if (!correction && !specific && (!missing(w) || text.includes('?'))) return;
    }
    const target = kind ?? w!.kind;
    if (/^(?:non[, ]+)?(?:corrige|rectifie)$/.test(q) && w)
      return { work: w, text: 'Que veux-tu corriger ? ' + describe(w) };
    if (
      /\b(?:commercial|revente|depot[- ]vente|avance|verse|tranche|acompte|a credit|veut|demande)\b/.test(q)
    )
      return;
    if (
      /\b(?:dlc|peremption|expire|chambre|fournisseur|conteneur|cout|reference bancaire|echeance|tva|remise)\b/.test(
        q,
      )
    )
      return { text: 'Ce détail nécessite le formulaire dans Opérations. Je n’ai rien modifié.' };
    if (
      !kind &&
      !correction &&
      w &&
      missing(w) === 'lot' &&
      /^(?:salut|merci|bonjour|ok|oui|non|stop|attends|apres|ensuite|audit|termine|valide|pause)$/.test(q)
    )
      return;
    const proposal = parse(target, q, w);
    if (typeof proposal === 'string' && !w && /\d/.test(q))
      return {
        text: 'Je n’ai pas pu isoler les chiffres. Donne-moi une seule ligne, avec la quantité en cartons ou le montant en FCFA.',
      };
    if (typeof proposal === 'string' && w) return { text: proposal + '\n' + feedback(w).text, work: w };
    if (w && kind && typeof proposal !== 'string' && !correction)
      return feedback(
        w,
        'Un brouillon existe déjà. Dis « corrige » avec la nouvelle valeur ou « annule le brouillon » pour repartir. ',
      );
    const changes = typeof proposal === 'string' ? {} : proposal;
    const keys = Object.keys(changes) as Field[];
    const work: Work = {
      kind: target,
      id: crypto.randomUUID(),
      at: Date.now(),
      values: { ...w?.values, ...changes },
      last: keys.length === 1 ? keys[0] : undefined,
    };
    const before = keys.filter((k) => w?.values[k] && w.values[k] !== changes[k]);
    const recap = before.length ? 'Corrigé. ' : w ? '' : 'Brouillon · ';
    save([work, ...list().filter((row) => row.kind !== target)]);
    focus = work.id;
    return feedback(work, (volatile ? 'Mémoire temporaire uniquement. ' : '') + recap);
  }
  function apply(kind: Kind, changes: Change, expected?: string): Feedback {
    const before = list().find((row) => row.kind === kind);
    if (before?.id !== expected) return { text: 'Reprends le brouillon avant de le modifier.' };
    const values: Values = { ...before?.values };
    for (const [key, value] of Object.entries(changes)) {
      const field = (key === 'person' ? 'client' : key) as Field;
      if (!fields[kind].includes(field) || !value || !validField(field, value))
        return { text: 'Ce détail ne correspond pas à ce brouillon. Que veux-tu corriger ?', work: before };
      values[field] = value;
    }
    if (values.from && values.to && norm(values.from) === norm(values.to))
      return { text: 'Les deux dépôts sont identiques. Lequel faut-il corriger ?', work: before };
    if (values.qty && values.price && !Number.isSafeInteger(+values.qty * +values.price))
      return { text: 'Vérifie la quantité et le prix.', work: before };
    const work: Work = { id: crypto.randomUUID(), kind, values, at: Date.now() };
    if (!valid(work)) return { text: 'Précise la valeur à retenir.', work: before };
    save([work, ...list().filter((row) => row.kind !== kind)]);
    focus = work.id;
    return feedback(work);
  }
  return {
    apply,
    current: () => list().find((row) => row.id === focus),
    turn,
    list,
    remove,
    focused: () => !!focus && list().some((w) => w.id === focus),
    pause: () => {
      focus = undefined;
    },
  };
}

type Catalog = {
  products: { name: string; sku: string; unit_type: string }[];
  depots: { name: string; code: string }[];
  clients: { name: string }[];
};
// Resolve against the current catalogue at hand-off only. Never persist database
// identifiers, silently choose between similar names, or change the unit.
export function resolveWork(work: Work, catalog: Catalog): Record<string, string> {
  if (!valid(work) || missing(work)) throw Error('Reprends le brouillon avant de continuer.');
  const v = { ...work.values };
  function match<T extends { name: string }>(
    rows: T[],
    text: string,
    code: (item: T) => string,
    label: string,
  ) {
    const exact = rows.filter((r) => [norm(r.name), norm(code(r))].includes(norm(text)));
    if (exact.length === 1) return exact[0];
    const choices = rows.filter((r) => norm(r.name).includes(norm(text))).slice(0, 4);
    throw Error(
      label +
        ' à préciser · ' +
        text +
        '. ' +
        (choices.length ? 'Dans le catalogue : ' + choices.map((r) => r.name).join(', ') + '. ' : '') +
        'Dis « ' +
        label.toLowerCase() +
        ' » suivi du nom exact.',
    );
  }
  if (v.product) {
    const p = match(catalog.products, v.product, (r) => r.sku, 'Produit');
    if (!/^cartons?$/i.test(p.unit_type))
      throw Error('Ce produit ne se vend pas au carton. Vérifie son unité dans Opérations.');
    v.product = p.sku;
  }
  const newClient = work.kind === 'vente' && v.client && !catalog.clients.some(c =>
    norm(c.name).includes(norm(v.client!)) || norm(v.client!).includes(norm(c.name)));
  if (v.client && !newClient) v.client = match(catalog.clients, v.client, (r) => r.name, 'Client').name;
  for (const k of ['depot', 'from', 'to'] as const)
    if (v[k]) v[k] = match(catalog.depots, v[k]!, (r) => r.code, 'Dépôt').code;
  if (v.from && v.from === v.to) throw Error('Les deux dépôts correspondent au même site.');
  return { ...v, ...(newClient ? {newClient:v.client!} : {}), ouryWork: work.id };
}

export function workScope(profile: {
  id: string;
  role: string;
  depot_id?: string | null;
  direction?: string | null;
}) {
  return JSON.stringify([profile.id, profile.role, profile.depot_id, profile.direction]);
}

// Never put reports, amounts from the ledger or transcripts in this cache.
export function shortMemory<T>(
  key: string,
  ttl: number,
  check: (x: T) => boolean,
  store: () => StorageLike = privateStorage,
) {
  let fallback: { until: number; value: T } | undefined;
  function put(value?: T) {
    fallback = value ? { value, until: Date.now() + ttl } : undefined;
    try {
      if (fallback) store().setItem(key, JSON.stringify(fallback));
      else store().removeItem(key);
      fallback = undefined;
    } catch {
      /* session only */
    }
  }
  function get(): T | undefined {
    try {
      const entry = fallback ?? JSON.parse(store().getItem(key) || 'null');
      if (!entry) return;
      if (
        Number.isSafeInteger(entry.until) &&
        entry.until > Date.now() &&
        entry.until <= Date.now() + ttl &&
        check(entry.value)
      )
        return entry.value;
      put();
    } catch {
      put();
    }
  }
  return { get, put };
}
