import { shortMemory } from './work';
import type { Memory, Route } from './conversation';
import type { Draft } from './shift';
import { numbers } from './spokenNumbers';
import { norm } from './work';
function route(r: Route) {
  if (!r) return r === null;
  if (r.kind === 'priorites') return true;
  if (r.kind === 'caisse' || r.kind === 'depot') return typeof r.yesterday === 'boolean';
  return (r.kind === 'conteneur' || r.kind === 'lot') && /^[A-Z0-9][A-Z0-9./_-]{1,62}$/.test(r.reference);
}
export function continuity(scope: string) {
  return {
    topic: shortMemory<Memory>(
      'oury.topic.' + scope,
      86400000,
      (m) =>
        route(m.last) &&
        Array.isArray(m.containers) &&
        m.containers.length <= 2 &&
        m.containers.every((s) => /^[A-Z]{4}\d{7}$/.test(s)),
    ),
    cash: shortMemory<Draft>(
      'oury.count.' + scope,
      600000,
      (d) =>
        d.request.focus === 'cloture' &&
        Number.isSafeInteger(d.started) &&
        d.started <= Date.now() &&
        Date.now() - d.started <= 600000 &&
        d.values.length < 4 &&
        d.values.every((n) => Number.isSafeInteger(n) && n >= 0),
      () => sessionStorage,
    ),
  };
}

export function countInput(t: string) {
  return numbers(
    norm(t)
      .replace(/[.!?]$/, '')
      .replace(/^(?:j ai compte|c est|on a|il y a) /, ''),
  );
}
export function countCorrection(d: Draft, raw: string) {
  const q = countInput(raw);
  const m = q.match(
    /^(?:non[, ]+|corrige |finalement |plutot |en fait )+(?:(?:le |les |la |j ai )?(compte|fonds?|ouverture|depenses|banque|depot bancaire) )?(?:c est |a |de )?(\d{1,3}(?: \d{3})+|\d+)(?: francs?(?: cfa)?| fcfa| f)?$/,
  );
  if (!m) return;
  const index = !m[1]
    ? d.values.length - 1
    : m[1] === 'compte'
      ? 0
      : /^fond|ouverture/.test(m[1])
        ? 1
        : m[1] === 'depenses'
          ? 2
          : 3;
  const n = Number(m[2].replaceAll(' ', ''));
  if (index < 0 || index >= d.values.length || !Number.isSafeInteger(n)) return;
  const values = [...d.values];
  values[index] = n;
  return { ...d, values };
}

// A realtime tool call and its transcription can arrive in either order.
// Use the person's final transcript rather than reconstructed tool arguments.
export function spokenTurn() {
  let item: string | undefined;
  let finish: (value: string) => void = () => {};
  let result = Promise.resolve('');
  function start(id?: string) {
    finish('');
    item = id;
    result = new Promise((resolve) => {
      finish = resolve;
    });
  }
  function bind(id?: string) {
    item ??= id;
  }
  function complete(id: string, value: string) {
    if (item === id) finish(value.trim());
  }
  async function read(ms = 1600) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        result,
        new Promise<string>((resolve) => {
          timer = setTimeout(() => resolve(''), ms);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  return { start, bind, complete, read, stop: () => finish('') };
}
