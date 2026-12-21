import { readDiscussion, unavailable, type Discussion, type Knowledge } from './discussion';
import { numbers } from './spokenNumbers';
import { norm, missing, type Work } from './work';
import type { RepPlan } from './repDesk';

import { actions, keys, values } from './contract';
type Key = (typeof keys)[number];
export type Meaning = {
  action: (typeof actions)[number];
  fields: { key: Key; quote: string; value: (typeof values)[number] }[];
};
export type Context = { kind: string; expect: string; known: string[]; question: string; document?:boolean; documentTurn?:boolean; productFollowUp?:boolean; stockAdviceFollowUp?:boolean; inventory?:boolean; attached?:boolean; source?:'file'|'stock' };
export type Change = Partial<Record<Key, string>>;
export function frame(work?: Work, rep?: RepPlan, question = ''): Context {
  if (work)
    return { kind: work.kind, expect: missing(work) || 'review', known: Object.keys(work.values), question };
  if (rep) {
    const expect =
      rep.kind === 'cash'
        ? !rep.amount
          ? 'amount'
          : !rep.method
            ? 'method'
            : 'review'
        : rep.undecided
          ? 'terms'
          : rep.kind === 'credit' || rep.kind === 'deposit'
            ? !rep.qty
              ? 'qty'
              : !rep.price
                ? 'price'
                : 'review'
            : rep.kind === 'sold' || rep.kind === 'return'
              ? !rep.qty
                ? 'qty'
                : 'review'
              : 'none';
    return {
      kind:
        rep.kind === 'cash'
          ? 'rep_payment'
          : rep.kind === 'credit' || rep.kind === 'deposit'
            ? 'rep_issue'
            : 'rep_account',
      expect,
      known: Object.keys(rep).filter((k) => k !== 'id'),
      question,
    };
  }
  return { kind: 'none', expect: 'none', known: [], question };
}

// Extract from the original turn, never from numbers supplied by the model.
export function grounded(text: string, meaning: Meaning): Change | undefined {
  const source = norm(text);
  const patch: Change = {};
  if (
    !meaning ||
    !actions.includes(meaning.action) ||
    !Array.isArray(meaning.fields) ||
    meaning.fields.length > 9
  )
    return;
  const used = new Set<string>();
  for (const item of meaning.fields) {
    if (!item || !keys.includes(item.key) || typeof item.quote !== 'string' || !values.includes(item.value))
      return;
    const { key, value } = item;
    const quote = item.quote.trim();
    const part = norm(quote);
    if (!part || quote.length > 90 || patch[key] || !source.includes(part)) return;
    if (key === 'method' && /^\d+$/.test(part)) return;
    if (key === 'method' || key === 'terms') {
      if (
        key === 'terms'
          ? !['credit', 'deposit'].includes(value)
          : !['especes', 'cheque', 'wave', 'orange_money', 'virement'].includes(value)
      )
        return;
      patch[key] = value;
    } else if (['qty', 'sold', 'price', 'amount'].includes(key)) {
      const i = source.indexOf(part);
      if (
        value !== 'literal' ||
        used.has(part) ||
        /[\p{L}\d]$|[+−-]\s*$|\d[.,]$|\d\s+$/u.test(source.slice(0, i)) ||
        /^[\p{L}\d]|^[.,]\d|^\s+\d{3}\b/u.test(source.slice(i + part.length))
      )
        return;
      used.add(part);
      // The router may quote a full noun phrase. Keep the exact-quote and
      // number-boundary checks above, then strip only a compatible unit.
      const quantity = key === 'qty' || key === 'sold';
      const unit = quantity
        ? /\s+((?:cartons? )?(?:confies?|revendus?|vendus?)|cartons?)$/
        : /\s*(?:fcfa|francs?(?: cfa)?|xof|f)$/;
      const digits = numbers(part.replace(unit, '').trim());
      if (!/^(?:\d+|\d{1,3}(?: \d{3})+)$/.test(digits)) return;
      const n = Number(digits.replaceAll(' ', ''));
      if (
        !numbers(source)
          .replace(/(\d)\s+(?=\d{3}\b)/g, '$1')
          .match(/\b\d+\b/g)
          ?.includes(String(n))
      )
        return;
      if (!Number.isSafeInteger(n) || n < 1 || n > 2147483647) return;
      patch[key] = String(n);
    } else {
      if (value !== 'literal' || !/^[\p{L}\d][\p{L}\d ./'’_-]*$/u.test(quote)) return;
      patch[key] = quote;
    }
  }
  return patch;
}
export const askAgain = 'Je garde le brouillon tel quel. Quel détail veux-tu préciser ?';
export async function interpret(
  text: string,
  context: Context,
  token: () => Promise<string | undefined>,
  options?: {
    history: Discussion[];
    discussing: boolean;
    language: string;
    detailed: boolean;
    spoken: boolean;
    display?: (text: string) => void;
    stockEvidence?: string;
  },
): Promise<Meaning | Knowledge | undefined> {
  if (!text || text.length > 5000) return {text:unavailable};
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const access = await token();
    if (!access) return {text:unavailable};
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(), 9500);
    const response = await fetch('/api/interpret', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + access },
      body: JSON.stringify({ text, context, ...options }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(46000)]),
      redirect: 'error',
    });
    clearTimeout(timer);
    // A saturated router must not reinterpret a correction through another service.
    if (response.status === 429)
      return { text: '⚠️ Trop de demandes en ce moment. Réessaie dans un instant. Aucun brouillon modifié.' };
    if (response.status === 401 || response.status === 403)
      return { text: '⚠️ Accès non autorisé pour cette session.' };
    if (response.status >= 500) return { text: unavailable };
    if (response.ok && response.headers.get('content-type')?.includes('application/x-ndjson')) {
      return readDiscussion(response, text, options?.display).catch(() => ({ text: unavailable }));
    }
    if (response.ok) {
      const result=(await response.json()).meaning;
      if (result && actions.includes(result.action) && Array.isArray(result.fields)) return result;
    }
    return {text:unavailable};
  } catch {
    return {text:'⚠️ Connexion interrompue ou délai dépassé. Aucun brouillon modifié. Réessaie.'};
  } finally {
    clearTimeout(timer);
  }
}
