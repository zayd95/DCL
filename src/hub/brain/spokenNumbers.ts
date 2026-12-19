// Match complete French number phrases. Product references and lot numbers are
// left alone. In particular, never round a decimal or guess between two values.
const units =
  'zero un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize'.split(' ');
const tens = 'zero dix vingt trente quarante cinquante soixante'.split(' ');
const low = new Map<string, number>();
for (let n = 0; n < 100; n++) {
  const base = n >= 80 ? 80 : n >= 60 ? 60 : Math.floor(n / 10) * 10;
  const rest = n - base;
  const small = (v: number) => units[v] ?? 'dix ' + units[v - 10];
  const word =
    n < 20
      ? small(n)
      : (base === 80 ? 'quatre vingt' : tens[base / 10]) +
        (rest ? (rest % 10 === 1 && base !== 80 ? ' et ' : ' ') + small(rest) : '');
  low.set(word, n);
}
low.set('une', 1);
function underThousand(q: string): number | undefined {
  if (/^\d{1,3}$/.test(q)) return Number(q);
  const parts = q.split(/\bcent\b/);
  if (parts.length === 1) return low.get(q);
  if (parts.length !== 2) return;
  const h = parts[0] ? low.get(parts[0].trim()) : 1;
  const r = parts[1] ? low.get(parts[1].trim()) : 0;
  if (h && h <= 9 && r != null) return h * 100 + r;
}
export function spokenNumber(value: string) {
  const q = value
    .trim()
    .replace(/[-\s]+/g, ' ')
    .replace(/\b(cent|vingt|million)s\b/g, '$1');
  if (/^(?:\d+|\d{1,3}(?: \d{3})+)$/.test(q)) return Number(q.replaceAll(' ', ''));
  let tail = q,
    total = 0;
  for (const [scale, factor] of [
    ['million', 1000000],
    ['mille', 1000],
  ] as const) {
    const parts = tail.split(new RegExp('\\b' + scale + '\\b'));
    if (parts.length === 1) continue;
    if (parts.length > 2) return;
    const n = parts[0].trim() ? underThousand(parts[0].trim()) : 1;
    if (!n) return;
    total += n * factor;
    tail = parts[1].trim();
  }
  const r = tail ? underThousand(tail) : 0;
  if (r != null) return total + r;
}
const word = '(?:' + [...units, ...tens, 'une', 'vingts', 'cents?', 'mille', 'millions?'].join('|') + ')';
const phrase = new RegExp(
  '\\b(?:\\d+ +(?=(?:mille|millions?)\\b))?' + word + '(?:[ -](?:et[ -])?' + word + ')*\\b',
  'g',
);
export function numbers(line: string) {
  return line.replace(phrase, (raw, at) => {
    if (
      /(?:lot|reference|conteneur) $/.test(line.slice(0, at)) ||
      (/^(?:un|une)$/.test(raw) && !/^ cartons?\b/.test(line.slice(at + raw.length)))
    )
      return raw;
    return String(spokenNumber(raw) ?? raw);
  });
}
