// Montant en toutes lettres, comme sur une facture : « un million deux cent quarante mille francs CFA ».
const U = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
const D = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];
function dizaine(n: number, fin: boolean): string {
  if (n < 20) return U[n];
  const d = Math.floor(n / 10), base = d === 7 || d === 9, u = base ? n - (d - 1) * 10 : n % 10;
  if (!u) return D[d] + (d === 8 && fin ? 's' : '');
  return D[d] + ((u === 1 || u === 11) && d < 8 ? ' et ' : '-') + U[u];
}
/** `fin` : rien ne suit le nombre, sauf « millions » ou « milliards » (deux cents, mais deux cent mille). */
function centaine(n: number, fin: boolean): string {
  const c = Math.floor(n / 100), r = n % 100;
  return [c ? (c > 1 ? U[c] + ' ' : '') + 'cent' + (c > 1 && !r && fin ? 's' : '') : '', r || !c ? dizaine(r, fin) : ''].filter(Boolean).join(' ');
}
export function enLettres(montant: number): string {
  const n = Math.round(Math.abs(montant));
  if (!n) return 'zéro';
  const out: string[] = [];
  const g = Math.floor(n / 1e9), m = Math.floor(n / 1e6) % 1000, k = Math.floor(n / 1000) % 1000, r = n % 1000;
  if (g) out.push((g > 999 ? enLettres(g) : centaine(g, true)) + ' milliard' + (g > 1 ? 's' : ''));
  if (m) out.push(centaine(m, true) + ' million' + (m > 1 ? 's' : ''));
  if (k) out.push(k === 1 ? 'mille' : centaine(k, false) + ' mille');
  if (r) out.push(centaine(r, true));
  return out.join(' ');
}
/** « un million de francs CFA », « mille francs CFA », « un franc CFA ». */
export const francs = (n: number) => { const t = enLettres(n); return t + (/(million|milliard)s?$/.test(t) ? ' de' : '') + (Math.round(Math.abs(n)) < 2 ? ' franc CFA' : ' francs CFA'); };
