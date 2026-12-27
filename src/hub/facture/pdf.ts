// Écrit le PDF directement, sans bibliothèque : prêt tout de suite, même avec une connexion faible, et léger à envoyer.
import { code, largeur, propre, type Page } from './dessin';

const n = (x: number) => String(Math.round(x * 100) / 100);
const col = (h: string) => [1, 3, 5].map((i) => n(parseInt(h.slice(i, i + 2), 16) / 255)).join(' ');
const hex = (s: string) => '<' + [...propre(s)].map((c) => code(c).toString(16).padStart(2, '0')).join('') + '>';
const utf16 = (s: string) => '<feff' + [...s].flatMap((c) => c.split('')).map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('') + '>';
const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
/** Largeur et hauteur d'un JPEG, lues dans le fichier. */
export function taille(jpeg: Uint8Array): { w: number; h: number; canaux: number } {
  for (let i = 2; i < jpeg.length - 9;) {
    if (jpeg[i] !== 0xff) { i++; continue; }
    const m = jpeg[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: jpeg[i + 5] * 256 + jpeg[i + 6], w: jpeg[i + 7] * 256 + jpeg[i + 8], canaux: jpeg[i + 9] };
    i += 2 + jpeg[i + 2] * 256 + jpeg[i + 3];
  }
  throw new Error('Logo illisible');
}
const round = (x: number, y: number, w: number, h: number, r: number) => {
  const k = r * 0.5523;
  return `${n(x + r)} ${n(y)} m ${n(x + w - r)} ${n(y)} l ${n(x + w - r + k)} ${n(y)} ${n(x + w)} ${n(y + r - k)} ${n(x + w)} ${n(y + r)} c ${n(x + w)} ${n(y + h - r)} l ${n(x + w)} ${n(y + h - r + k)} ${n(x + w - r + k)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)} c ${n(x + r)} ${n(y + h)} l ${n(x + r - k)} ${n(y + h)} ${n(x)} ${n(y + h - r + k)} ${n(x)} ${n(y + h - r)} c ${n(x)} ${n(y + r)} l ${n(x)} ${n(y + r - k)} ${n(x + r - k)} ${n(y)} ${n(x + r)} ${n(y)} c h`;
};

export function ecrirePdf(pages: Page[], titre: string, auteur = ''): Uint8Array<ArrayBuffer> {
  const images = [...new Set(pages.flatMap((p) => p.traces.flatMap((o) => (o.t === 'image' ? [o.src] : []))))];
  const parts: Uint8Array[] = [], at: number[] = []; let size = 0;
  const enc = new TextEncoder();
  const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (id: number, body: string, stream?: Uint8Array) => { at[id] = size; put(`${id} 0 obj\n${body}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
  // 1 catalogue, 2 pages, 3-4 polices, 5 infos, puis images, puis page + contenu
  const img0 = 6, page0 = img0 + images.length;
  put('%PDF-1.4\n%'); put(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 10]));
  obj(1, '<< /Type /Catalog /Pages 2 0 R /Lang (fr) /ViewerPreferences << /DisplayDocTitle true >> >>');
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${page0 + i * 2} 0 R`).join(' ')}] >>`);
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  obj(5, `<< /Title ${utf16(titre)} /Author ${utf16(auteur)} /Producer (DEPOTEK) >>`);
  images.forEach((src, i) => {
    const b = bytes(src.slice(src.indexOf(',') + 1)), s = taille(b);
    obj(img0 + i, `<< /Type /XObject /Subtype /Image /Width ${s.w} /Height ${s.h} /ColorSpace /${s.canaux === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${b.length} >>`, b);
  });
  pages.forEach((p, i) => {
    const Y = (y: number) => p.h - y;
    const c = p.traces.map((o) => {
      if (o.t === 'texte') { const w = o.align && o.align !== 'left' ? largeur(o.s, o.size, o.bold) * (o.align === 'right' ? 1 : 0.5) : 0; return `BT /F${o.bold ? 2 : 1} ${n(o.size)} Tf ${col(o.color)} rg ${n(o.x - w)} ${n(Y(o.y))} Td ${hex(o.s)} Tj ET`; }
      if (o.t === 'trait') return `${col(o.color)} RG ${n(o.w)} w [${o.dash ? n(o.dash) : ''}] 0 d ${n(o.x1)} ${n(Y(o.y1))} m ${n(o.x2)} ${n(Y(o.y2))} l S [] 0 d`;
      if (o.t === 'image') return `q ${n(o.w)} 0 0 ${n(o.h)} ${n(o.x)} ${n(Y(o.y + o.h))} cm /I${images.indexOf(o.src)} Do Q`;
      const path = o.r ? round(o.x, Y(o.y + o.h), o.w, o.h, Math.min(o.r, o.w / 2, o.h / 2)) : `${n(o.x)} ${n(Y(o.y + o.h))} ${n(o.w)} ${n(o.h)} re`;
      return `${o.fill ? col(o.fill) + ' rg ' : ''}${o.stroke ? `${col(o.stroke)} RG ${n(o.sw ?? 0.7)} w ` : ''}${path} ${o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'}`;
    }).join('\n');
    const body = enc.encode(c);
    obj(page0 + i * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.w)} ${n(p.h)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${images.length ? ` /XObject << ${images.map((_, k) => `/I${k} ${img0 + k} 0 R`).join(' ')} >>` : ''} >> /Contents ${page0 + i * 2 + 1} 0 R >>`);
    obj(page0 + i * 2 + 1, `<< /Length ${body.length} >>`, body);
  });
  const count = page0 + pages.length * 2, xref = size;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${Array.from({ length: count - 1 }, (_, i) => String(at[i + 1]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF`);
  const all = new Uint8Array(size); let k = 0; for (const b of parts) { all.set(b, k); k += b.length; }
  return all;
}
