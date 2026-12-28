// Les noms et téléphones ne partent pas vers le modèle : client CLT12, commercial COM3, téléphone TEL1,
// puis sont remis en place dans les réponses et dans les opérations proposées.
const strip = (c: string) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Repli sans accents ni majuscules, à longueur constante (les positions restent valables). */
const fold = (s: string) => [...s].map((c) => (strip(c).length === c.length ? strip(c) : c)).join('');
const WORD = /[\p{L}\d]/u;

// Mots courants présents dans des raisons sociales : jamais lus comme un client à eux seuls
const COMMON = new Set(`restaurant resto boutique dibiterie boucherie alimentation superette supermarche marche hotel chez ets sarl suarl groupe
monsieur madame mme les des une aux pour avec sur par est pas que qui dans son ses mon mes nos vos cher client clients demo test general generale
commerce commercial distribution service services traders trading import export food foods viande viandes poisson poissons poulet poulets foie foies
fromage fromages buffle boeuf huile riz lait mouton agneau cuisse ailes carton cartons stock depot froid froide grand grande petit petite nouveau
nouvelle bon bonne freres fils famille maison centre ville port plage gare route rue dakar senegal almadies sodida yoff pikine medina plateau
prix vente ventes facture credit argent jour mois semaine point fast king royal star soleil lagon oury diallo`.split(/\s+/));

export type Names = ReturnType<typeof names>;
export function names(clients: string[], products: string[] = [], reps: string[] = [], /** nos sociétés : elles restent lisibles, sinon « ODS vend à BOXUS » n'a plus de vendeur */ ours: { code: string; name: string }[] = []) {
  const nous = new Set(ours.flatMap((s) => [fold(s.code), ...fold(s.name).split(/[^\p{L}\d]+/u)])), notre = new Set(ours.map((s) => fold(s.name.trim())));
  const tidy = (l: string[], tag: string) => [...new Set(l.map((c) => c.trim()).filter((c) => c.length > 1))].map((name, i) => ({ name, code: `${tag}${i + 1}` }));
  const list = [...tidy(clients.filter((c) => !notre.has(fold(c.trim()))), 'CLT'), ...tidy(reps, 'COM')];
  const real = new Map(list.map((x) => [x.code, x.name]));
  const byLength = list.map(({ name, code }) => ({ code, key: fold(name) })).sort((a, b) => b.key.length - a.key.length);
  const goods = new Set(products.flatMap((p) => fold(p).split(/[^\p{L}\d]+/u)));
  const parts = new Map<string, string[]>();
  list.forEach(({ name, code }) => {
    for (const w of new Set(fold(name).split(/[^\p{L}\d]+/u)))
      if (w.length > 2 && !/^\d+$/.test(w) && !COMMON.has(w) && !goods.has(w) && !nous.has(w)) parts.set(w, [...(parts.get(w) ?? []), code]);
  });
  const words = new Map(list.map((x) => [x.code, fold(x.name).split(/[^\p{L}\d]+/u).filter(Boolean)]));
  const phones: string[] = [];
  /** Ce que la personne a tapé pour chaque code : « Moussa » pour Moussa Traders. */
  const ecrits = new Map<string, string>();

  /** partial : reconnaître aussi « Mor » seul (texte de l'utilisateur, pas les données). */
  const mask = (text: string, partial = false): string => {
    let out = text.replace(/(?<![\d])(?:\+|00)?(?:221[ .-]?)?[37]\d(?:[ .-]?\d){7}(?!\d)/g, (p) => {
      const at = phones.indexOf(p);
      return `TEL${at < 0 ? phones.push(p) : at + 1}`;
    });
    const spans: [number, number, string][] = [];
    const folded = fold(out);
    for (const { code, key } of byLength) {
      for (let at = folded.indexOf(key); at >= 0; at = folded.indexOf(key, at + key.length)) {
        const end = at + key.length;
        if (WORD.test(folded[at - 1] ?? ' ') || WORD.test(folded[end] ?? ' ')) continue;
        if (COMMON.has(key) || spans.some(([a, b]) => at < b && end > a)) continue;
        spans.push([at, end, code]);
      }
    }
    if (partial) for (const m of folded.matchAll(/[\p{L}\d]+/gu)) {
      const codes = parts.get(m[0]);
      const end = m.index + m[0].length;
      if (!codes || spans.some(([a, b]) => m.index < b && end > a)) continue;
      // « Moussa traders », « Kindy Diallo » : les mots voisins du même nom sont couverts aussi
      const near = (code: string) => {
        const own = new Set(words.get(code));
        let a = m.index, b = end;
        for (let x; (x = folded.slice(b).match(/^[ -]+([\p{L}\d]+)/u)) && own.has(x[1]);) b += x[0].length;
        for (let x; (x = folded.slice(0, a).match(/([\p{L}\d]+)[ -]+$/u)) && own.has(x[1]);) a -= x[0].length;
        return { code, a, b };
      };
      const found = codes.map(near);
      const widest = Math.max(...found.map((x) => x.b - x.a));
      const best = found.filter((x) => x.b - x.a === widest);
      const { a, b } = best[0];
      if (spans.some(([x, y]) => a < y && b > x)) continue;
      spans.push([a, b, best.length > 6 ? 'CLIENT_AMBIGU' : best.map((x) => x.code).join('/')]);
    }
    for (const [a, b, code] of spans) if (partial) for (const c of [code, ...code.split('/')]) ecrits.set(c, out.slice(a, b));
    for (const [a, b, code] of spans.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + code + out.slice(b);
    // « Moussa Fall » : deux mots du même client voisins ne donnent qu'un code
    return out.replace(/\b((?:CLT|COM)\d+)(?:\s+\1\b)+/g, '$1');
  };
  const unmask = (text: string): string => text
    .replace(/\b(?:CLT|COM)\d+\b/g, (raw) => real.get(raw) ?? raw)
    .replace(/\bTEL(\d+)\b/g, (raw, n) => phones[Number(n) - 1] ?? raw);
  const walk = (v: unknown, f: (s: string) => string): unknown =>
    typeof v === 'string' ? f(v) : Array.isArray(v) ? v.map((x) => walk(x, f))
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, f)])) : v;

  return {
    mask, unmask,
    /** « CLT2 Diop » : la personne a écrit « Moussa Diop », pas « Moussa Traders Diop ». Un code seul rend le vrai nom. */
    ecrit: (text: string) => (/^\s*(?:CLT|COM)\d+(?:\/(?:CLT|COM)\d+)*\s*$/.test(text) ? unmask(text)
      : unmask(text.replace(/\b(?:CLT|COM)\d+(?:\/(?:CLT|COM)\d+)*\b/g, (code) => ecrits.get(code) ?? code))),
    maskData: (v: unknown) => walk(v, (s) => mask(s)),
    unmaskData: <T,>(v: T) => walk(v, unmask) as T,
    /** Texte reçu par morceaux : un code coupé entre deux morceaux est retenu jusqu'à la suite. */
    stream(write: (s: string) => void) {
      let held = '';
      return {
        push(s: string) {
          held += s;
          const cut = held.match(/(?:C(?:L(?:T\d*)?|O(?:M\d*)?)?|T(?:E(?:L\d*)?)?)$/);
          const at = cut && !WORD.test(held[cut.index! - 1] ?? ' ') ? cut.index! : held.length;
          if (at) write(unmask(held.slice(0, at)));
          held = held.slice(at);
        },
        end() { if (held) write(unmask(held)); held = ''; },
      };
    },
  };
}
