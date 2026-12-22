import { privateStorage } from './privateStorage';
import { salesQuestion } from '../pilot/commercial';
import { numbers } from './spokenNumbers';
import { norm, shortMemory } from './work';

type Input = {
  reference: string;
  cartons?: number;
  prix?: number;
  versement?: number;
  mode?: 'credit' | 'depot';
  produit?: string;
  site?: string;
};
type Result = { question: string } | { args: Input };
function valid(x: Input) {
  return (
    typeof x?.reference === 'string' &&
    x.reference.trim().length > 0 &&
    x.reference.length <= 90 &&
    [x.produit, x.site].every((s) => s === undefined || (typeof s === 'string' && s.length <= 90)) &&
    [x.cartons, x.prix, x.versement].every((n) => n === undefined || (Number.isSafeInteger(n) && n >= 0)) &&
    x.cartons !== 0 &&
    x.prix !== 0 &&
    (!x.mode || x.mode === 'credit' || x.mode === 'depot')
  );
}
const amount = (x: string) => Number(x.replaceAll(' ', ''));
export function negotiation(
  scope: string,
  store: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = privateStorage,
) {
  const pending = shortMemory<Input>('oury.offer.' + scope, 7 * 86400000, valid, store);
  function update(input: Input): Result {
    if (!valid(input)) return { question: 'Précise le commercial, la quantité et le prix unitaire.' };
    const { reference, cartons, prix, mode, versement } = input;
    if (cartons && prix && mode) {
      if (!Number.isSafeInteger(cartons * prix) || (versement ?? 0) > cartons * prix)
        return { question: 'Vérifie le prix et le versement. Sépare les avances sur compte.' };
      pending.put();
      return { args: input };
    }
    pending.put(input);
    const known = [
      reference,
      cartons && cartons + ' cartons',
      prix && prix + ' F par carton',
      versement && versement + ' F proposés',
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      question:
        'Simulation · ' +
        known +
        '\n' +
        (!cartons
          ? 'Combien de cartons ?'
          : !prix
            ? 'Quel prix par carton en francs ?'
            : 'La dette commence dès la sortie ou seulement à la revente ?'),
    };
  }
  function spoken(raw: Record<string, unknown>): Result | undefined {
    const prior = raw.reprendre === true ? pending.get() : undefined;
    if (raw.reprendre === true && !prior) return;
    if (prior && raw.reference && norm(prior.reference) !== norm(String(raw.reference)))
      return { question: 'Autre commercial. Redonne ses conditions séparément.' };
    const { reference, cartons, prix, mode, versement, produit, site } = { ...prior, ...raw } as Input;
    return update({ reference, cartons, prix, mode, versement, produit, site });
  }
  function text(t: string): Result | undefined {
    const q = numbers(
      norm(t)
        .replace(/[.!?]+$/, '')
        .replace(/^(?:non[, ]+|plutot |finalement |corrige )+/, ''),
    );
    const prior = pending.get();
    if (/\b(?:cheque|avance sur compte|environ|moins|virgule)\b|\d[.,]\d|[-+−]\s*\d/.test(q)) {
      if (prior && /verse|cheque|cartons|prix/.test(q))
        return {
          question: 'Je garde la simulation en attente. Donne un montant précis hors chèque à compenser.',
        };
      return;
    }
    const mode = /\b(?:revente|depot[- ]vente)\b/.test(q)
      ? 'depot'
      : /\b(?:a credit|credit|des la sortie|a la sortie|immediatement)\b/.test(q)
        ? 'credit'
        : undefined;
    const base = q.replace(
      /(?:,? )(?:en |a )?(?:depot[- ]vente|credit|des la sortie|a la sortie|a la revente)$/,
      '',
    );
    const sale = salesQuestion(base);
    if (
      sale?.kind === 'simulation' &&
      /^[a-z .-]+ (?:veut|demande|souhaite prendre|peut prendre|prendrait) (?:prendre )?\d+ cartons?(?: (?:a )?[\d ]+(?: f| fcfa| le carton)?(?:,? (?:il |elle )?(?:verse|paie) [\d ]+(?: f| fcfa)?)?)?$/.test(
        base,
      )
    ) {
      return update({
        reference: sale.name,
        cartons: sale.qty,
        prix: sale.price || undefined,
        versement: sale.upfront,
        mode,
      });
    }
    if (!prior) return;
    if (/^reprends (?:ma |la )?(?:derniere )?simulation$/.test(q)) return update(prior);
    if (
      /^(?:a la revente|apres (?:la )?revente|depot[- ]vente|a la sortie|des la sortie|immediatement|a credit|credit|seulement a la revente)$/.test(
        q,
      ) &&
      mode
    )
      return update({ ...prior, mode });
    const qty = q.match(/^(\d+) cartons?$/);
    if (qty) return update({ ...prior, cartons: Number(qty[1]) });
    const paid = q.match(
      /^(?:il |elle )?(?:verse|paie|paye|versement) (\d{1,3}(?: \d{3})+|\d+)(?: f| fcfa)?$/,
    );
    if (paid) return update({ ...prior, versement: amount(paid[1]) });
    const price = base.match(
      /^((?:a |prix |le prix ))?(\d{1,3}(?: \d{3})+|\d+)(?: f| fcfa| francs)?(?: le carton| par carton)?(?:,? (?:il |elle )?(?:verse|paie) (\d{1,3}(?: \d{3})+|\d+)(?: f| fcfa)?)?$/,
    );
    if (price && (!prior.prix || price[1] || base.includes('carton')))
      return update({
        ...prior,
        prix: amount(price[2]),
        versement: price[3] ? amount(price[3]) : prior.versement,
        mode: mode ?? prior.mode,
      });
  }
  return { text, spoken, get: pending.get, clear: () => pending.put() };
}
