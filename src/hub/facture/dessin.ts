// Une page de facture = une liste de tracés en points (1/72 pouce), dessinés à l'identique à l'écran, à l'impression et dans le PDF.
import { BOLD, REGULAR } from './metrics';

export type Trace =
  | { t: 'texte'; x: number; y: number; s: string; size: number; bold?: boolean; color: string; align?: 'left' | 'right' | 'center' }
  | { t: 'rect'; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; sw?: number; r?: number }
  | { t: 'trait'; x1: number; y1: number; x2: number; y2: number; color: string; w: number; dash?: number }
  | { t: 'image'; x: number; y: number; w: number; h: number; src: string };
export interface Page { w: number; h: number; traces: Trace[] }

const CP: Record<string, number> = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
const NEAR: Record<string, string> = { 'ŋ': 'ng', 'Ŋ': 'Ng', 'ɓ': 'b', 'Ɓ': 'B', 'ɗ': 'd', 'Ɗ': 'D', 'ƴ': 'y', 'Ƴ': 'Y', '−': '-', '→': '>', '×': '×', '\u2011': '-' };
/** Garde ce que la police du PDF sait écrire ; le reste devient la lettre la plus proche (ŋ : ng, ɓ : b). */
export const propre = (t: string) => [...String(t ?? '').replace(/[\u00a0\u202f\u2009\t\r\n]+/g, ' ')].map((c) => {
  const n = c.codePointAt(0)!;
  if ((n >= 32 && n < 127) || (n >= 160 && n < 256) || CP[c]) return c;
  if (NEAR[c]) return NEAR[c];
  return [...c.normalize('NFD')].filter((x) => x.charCodeAt(0) < 256).join('');
}).join('');
export const code = (c: string) => CP[c] ?? c.charCodeAt(0);
export const largeur = (t: string, size: number, bold = false) => { let n = 0; for (const c of propre(t)) n += (bold ? BOLD : REGULAR)[code(c) - 32] ?? 556; return (n * size) / 1000; };
/** Coupe aux espaces, et dans un mot trop long s'il le faut. */
export function lignes(t: string, max: number, size: number, bold = false): string[] {
  const out: string[] = [];
  for (const part of String(t ?? '').split('\n')) {
    let cur = '';
    for (let word of propre(part).split(' ').filter(Boolean)) {
      while (largeur(word, size, bold) > max) {
        let n = word.length - 1; while (n > 1 && largeur(word.slice(0, n), size, bold) > max) n--;
        if (cur) { out.push(cur); cur = ''; }
        out.push(word.slice(0, n)); word = word.slice(n);
      }
      const next = cur ? cur + ' ' + word : word;
      if (largeur(next, size, bold) > max) { out.push(cur); cur = word; } else cur = next;
    }
    if (cur) out.push(cur);
  }
  return out;
}

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const light = (h: string) => { const [r, g, b] = rgb(h).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** Assez foncé pour porter du texte blanc, ou pour se lire sur du blanc. */
export function fonce(h: string): string {
  let c = /^#[0-9a-f]{6}$/i.test(h) ? h : '#1a237e';
  for (let i = 0; i < 40 && 1.05 / (light(c) + 0.05) < 4.5; i++) c = '#' + rgb(c).map((v) => Math.round(v * 0.93).toString(16).padStart(2, '0')).join('');
  return c;
}
/** La même couleur, mélangée à du blanc (0 = couleur pure, 1 = blanc). */
export const pale = (h: string, k: number) => '#' + rgb(h).map((v) => Math.round(v + (255 - v) * k).toString(16).padStart(2, '0')).join('');
