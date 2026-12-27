import { supabase } from '../supabase';
import type { Entreprise, Modele } from './modeles';

/** Ce que les réglages disent de l'entreprise, prêt pour la facture. */
export function versEntreprise(r: Record<string, string>): Entreprise {
  const v = (k: string) => r[k]?.trim() || undefined;
  const [w, h, logo] = (v('company_logo') ?? '').split('|');
  const [couleur, accent] = (v('invoice_color') ?? '').split(',');
  return { nom: v('company_name') ?? '', adresse: v('company_address'), tel: v('company_phone'), email: v('company_email'), ninea: v('company_ninea'), rccm: v('company_rccm'), capital: v('company_capital'),
    ...(logo ? { logo, logoW: Number(w), logoH: Number(h) } : {}), paiement: v('company_payment'), pied: v('invoice_footer'), couleur: couleur || undefined, accent: accent || undefined, modele: v('invoice_template') as Modele | undefined };
}
let cache: { at: number; value: Promise<Entreprise> } | null = null;
export const oublier = () => { cache = null; };
export async function entreprise(): Promise<Entreprise> {
  if (cache && Date.now() - cache.at < 120_000) return cache.value;
  const value = (async () => {
    const { data, error } = await supabase.from('app_settings').select('key,value').or('key.like.company_%,key.like.invoice_%');
    if (error) throw new Error(error.message);
    return versEntreprise(Object.fromEntries((data ?? []).map((x: { key: string; value: string }) => [x.key, x.value])));
  })();
  cache = { at: Date.now(), value }; value.catch(oublier); return value;
}
/** Ce qu'il manque pour une facture complète. */
export const manque = (e: Entreprise) => [!e.logo && 'le logo', !e.adresse && 'l’adresse', !e.tel && 'le téléphone', !e.ninea && 'le NINEA', !e.rccm && 'le RCCM'].filter(Boolean) as string[];

const HEX = (r: number, g: number, b: number) => '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('');
/** Les deux couleurs qui comptent dans une image : la plus présente, puis la première vraiment différente. */
export function couleurs(px: Uint8ClampedArray): string[] {
  const seen = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]], hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    if (a < 200 || hi - lo < 40 || lo > 215) continue; // blanc, gris, noir : pas une couleur de marque
    const k = ((r >> 5) << 10) | ((g >> 5) << 5) | (b >> 5), c = seen.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    c.n++; c.r += r; c.g += g; c.b += b; seen.set(k, c);
  }
  const top = [...seen.values()].sort((a, b) => b.n - a.n).map((c) => ({ n: c.n, r: Math.round(c.r / c.n), g: Math.round(c.g / c.n), b: Math.round(c.b / c.n) }));
  if (!top.length) return [];
  const hue = (c: { r: number; g: number; b: number }) => (Math.atan2(Math.sqrt(3) * (c.g - c.b), 2 * c.r - c.g - c.b) * 180) / Math.PI;
  const far = top.find((c) => { const d = Math.abs(hue(c) - hue(top[0])) % 360; return Math.min(d, 360 - d) > 35 && c.n > top[0].n * 0.05; });
  return [top[0], ...(far ? [far] : [])].map((c) => HEX(c.r, c.g, c.b));
}
/** Prépare le logo choisi : fond blanc, marges retirées, taille pour une impression nette. */
export async function preparerLogo(file: File): Promise<{ valeur: string; couleurs: string[] }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Image illisible. Choisissez un PNG, un JPG ou un SVG.')); i.src = url; });
    const iw = img.naturalWidth || 800, ih = img.naturalHeight || 800, k = Math.min(1, 1200 / Math.max(iw, ih));
    const a = document.createElement('canvas'); a.width = Math.max(1, Math.round(iw * k)); a.height = Math.max(1, Math.round(ih * k));
    const x = a.getContext('2d', { willReadFrequently: true })!; x.fillStyle = '#fff'; x.fillRect(0, 0, a.width, a.height); x.drawImage(img, 0, 0, a.width, a.height);
    const d = x.getImageData(0, 0, a.width, a.height), p = d.data; let [x0, y0, x1, y1] = [a.width, a.height, -1, -1];
    for (let j = 0; j < a.height; j++) for (let i = 0; i < a.width; i++) { const o = (j * a.width + i) * 4; if (Math.min(p[o], p[o + 1], p[o + 2]) < 244) { if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j; } }
    if (x1 < 0) throw new Error('Ce logo est tout blanc : choisissez la version prévue pour un fond clair.');
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    for (const max of [900, 640, 440]) {
      const s = Math.min(1, max / Math.max(cw, ch)), b = document.createElement('canvas'); b.width = Math.round(cw * s); b.height = Math.round(ch * s);
      const y = b.getContext('2d')!; y.fillStyle = '#fff'; y.fillRect(0, 0, b.width, b.height); y.imageSmoothingQuality = 'high'; y.drawImage(a, x0, y0, cw, ch, 0, 0, b.width, b.height);
      const jpg = b.toDataURL('image/jpeg', 0.93);
      if (jpg.length < 180_000) return { valeur: `${b.width}|${b.height}|${jpg}`, couleurs: couleurs(p) };
    }
    throw new Error('Image trop lourde : choisissez un logo plus simple.');
  } finally { URL.revokeObjectURL(url); }
}
