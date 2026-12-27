// Les modèles de facture. Tout vient des réglages de l'entreprise : ce qui n'est pas renseigné n'apparaît pas.
import { fonce, largeur, lignes, pale, type Page, type Trace } from './dessin';
import { francs } from './lettres';

export type Modele = 'classique' | 'moderne' | 'sobre' | 'ticket';
export const MODELES: { value: Modele; label: string; sub: string }[] = [
  { value: 'classique', label: 'Classique', sub: 'Tableau encadré, place pour le cachet' },
  { value: 'moderne', label: 'Moderne', sub: 'Aux couleurs de votre logo' },
  { value: 'sobre', label: 'Sobre', sub: 'Peu d’encre, très lisible' },
  { value: 'ticket', label: 'Ticket', sub: 'Imprimante de caisse 80 mm' },
];
export interface Entreprise { nom: string; adresse?: string; tel?: string; email?: string; ninea?: string; rccm?: string; capital?: string; logo?: string; logoW?: number; logoH?: number; paiement?: string; pied?: string; couleur?: string; accent?: string; modele?: Modele }
export interface Facture {
  numero: string; stockage?: boolean; date: string; echeance: string; annulee?: boolean; note?: string | null;
  client: { nom: string; tel?: string | null };
  lignes: { nom: string; detail?: string; qte: string; pu: number; total: number }[];
  paiements: { date: string; mode: string; montant: number }[];
  total: number; paye: number;
}
const NOIR = '#16181d', GRIS = '#5b6270', FILET = '#c9ced8';
export const nombre = (n: number) => Math.round(n).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
export const jour = (d: string) => new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/^1 /, '1er ');
export const telephone = (t?: string | null) => { const d = String(t ?? '').replace(/[^\d+]/g, ''); const m = d.match(/^(?:\+?221)?(\d{2})(\d{3})(\d{2})(\d{2})$/); return m ? `+221 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : String(t ?? '').trim(); };
const legal = (e: Entreprise) => [e.capital && `Capital ${/^[\d\s.]+$/.test(e.capital) ? nombre(Number(e.capital.replace(/\D/g, ''))) + ' FCFA' : e.capital}`, e.rccm && `RCCM ${e.rccm}`, e.ninea && `NINEA ${e.ninea}`].filter(Boolean) as string[];
const contact = (e: Entreprise) => [e.tel && `Tél. ${telephone(e.tel)}`, e.email].filter(Boolean) as string[];
const titre = (f: Facture) => (f.stockage ? 'FACTURE STOCKAGE' : 'FACTURE');
const reste = (f: Facture) => (f.annulee ? 0 : Math.max(0, f.total - f.paye));
const mode = (m: string) => (/^(wave|orange)/i.test(m) ? m : m.toLowerCase());
const montant = (n: number) => nombre(n) + ' FCFA';

/** Un crayon : la page en cours, et de quoi écrire dessus. */
class Crayon {
  pages: Page[] = []; o: Trace[] = [];
  constructor(public w: number, public h: number) { this.page(); }
  page() { this.o = []; this.pages.push({ w: this.w, h: this.h, traces: this.o }); }
  t(x: number, y: number, s: string, size: number, o: { b?: boolean; c?: string; a?: 'left' | 'right' | 'center' } = {}) { if (s) this.o.push({ t: 'texte', x, y, s, size, bold: o.b, color: o.c ?? NOIR, align: o.a }); }
  /** Plusieurs lignes ; rend le y de la dernière. */
  bloc(x: number, y: number, s: string, max: number, size: number, o: { b?: boolean; c?: string; a?: 'left' | 'right' | 'center'; lh?: number } = {}) {
    const l = lignes(s, max, size, o.b), lh = o.lh ?? size * 1.35; l.forEach((x_, i) => this.t(x, y + i * lh, x_, size, o)); return y + Math.max(0, l.length - 1) * lh;
  }
  r(x: number, y: number, w: number, h: number, o: { f?: string; s?: string; r?: number; sw?: number }) { this.o.push({ t: 'rect', x, y, w, h, fill: o.f, stroke: o.s, r: o.r, sw: o.sw }); }
  l(x1: number, y1: number, x2: number, y2: number, c = FILET, w = 0.7, dash?: number) { this.o.push({ t: 'trait', x1, y1, x2, y2, color: c, w, dash }); }
  logo(e: Entreprise, x: number, y: number, maxW: number, maxH: number, a: 'left' | 'right' | 'center' = 'left') {
    if (!e.logo || !e.logoW || !e.logoH) return { w: 0, h: 0 };
    const k = Math.min(maxW / e.logoW, maxH / e.logoH), w = e.logoW * k, h = e.logoH * k;
    this.o.push({ t: 'image', x: a === 'left' ? x : a === 'right' ? x - w : x - w / 2, y, w, h, src: e.logo }); return { w, h };
  }
}

/** Hauteur du cadre du client : un nom long passe à la ligne, un téléphone absent ne laisse pas de vide. */
const cadre = (f: Facture, w: number, marge: number) => marge + (lignes(f.client.nom, w, 11.4, true).length - 1) * 11.4 * 1.35 + (f.client.tel ? 13.5 : 0);

/** Qui vend : logo, nom, adresse, téléphone, numéros légaux. Rend le bas du bloc. */
function entete(p: Crayon, e: Entreprise, x: number, y: number, max: number, c: string) {
  const g = p.logo(e, x, y, 150, 74);
  const beside = g.w > 0 && g.w <= g.h * 1.6; // logo haut ou carré : le texte se met à côté
  const tx = beside ? x + g.w + 14 : x, tw = max - (beside ? g.w + 14 : 0);
  const rows: [string, number, boolean, string][] = [...lignes(e.nom, tw, 13.5, true).map((s) => [s, 13.5, true, c] as [string, number, boolean, string]),
    ...[...lignes(e.adresse ?? '', tw, 8.8), ...lignes(contact(e).join(' · '), tw, 8.8)].filter(Boolean).map((s) => [s, 8.8, false, GRIS] as [string, number, boolean, string])];
  const height = rows.reduce((s, r) => s + r[1] * 1.38, 0);
  let ty = beside ? y + Math.max(0, (g.h - height) / 2) : y + (g.h ? g.h + 8 : 0);
  for (const [s, size, b, col] of rows) { ty += size * 1.38; p.t(tx, ty - size * 0.3, s, size, { b, c: col }); }
  return Math.max(ty, y + g.h);
}

interface Style { corps: (p: Crayon, y: number, h: number, i: number) => void; tete: (p: Crayon, y: number) => void; haut: number; fin?: (p: Crayon, y0: number, y1: number) => void }
const M = 42, W = 595.28, H = 841.89, R = W - M;
const COLS = { qte: R - 172, pu: R - 92, total: R - 8, nom: M + 8 };
const NOMW = COLS.qte - COLS.nom - 78;

/** Le tableau, sur autant de pages qu'il faut. Rend le y de la fin. */
function tableau(p: Crayon, f: Facture, y: number, st: Style, bas: number, suite: () => number) {
  const head = () => { st.tete(p, y); y += st.haut; };
  let y0 = y; head();
  f.lignes.forEach((l, i) => {
    const nom = lignes(l.nom, NOMW, 9.8, true), det = lignes(l.detail ?? '', NOMW, 8);
    const h = 9 + nom.length * 12.4 + det.length * 10.4 + (det.length ? 2 : 4);
    if (y + h > bas) { st.fin?.(p, y0, y); p.page(); y = suite(); y0 = y; head(); }
    st.corps(p, y, h, i);
    let ty = y + 15.5;
    p.t(COLS.qte, ty, l.qte, 9.6, { a: 'right' }); p.t(COLS.pu, ty, nombre(l.pu), 9.6, { a: 'right' }); p.t(COLS.total, ty, nombre(l.total), 9.8, { a: 'right', b: true });
    for (const s of nom) { p.t(COLS.nom, ty, s, 9.8, { b: true }); ty += 12.4; }
    ty -= 1.4; for (const s of det) { p.t(COLS.nom, ty, s, 8, { c: GRIS }); ty += 10.4; }
    y += h;
  });
  st.fin?.(p, y0, y);
  return y;
}
const intitules = (p: Crayon, y: number, c: string, size = 8.2) => { p.t(COLS.nom, y, 'Désignation', size, { b: true, c }); p.t(COLS.qte, y, 'Quantité', size, { b: true, c, a: 'right' }); p.t(COLS.pu, y, 'Prix unit. (FCFA)', size, { b: true, c, a: 'right' }); p.t(COLS.total, y, 'Montant (FCFA)', size, { b: true, c, a: 'right' }); };

/** Pied de chaque page : mentions légales et numéro de page. */
function pieds(p: Crayon, e: Entreprise, f: Facture, c: string, trait = true) {
  p.pages.forEach((pg, i) => {
    p.o = pg.traces;
    const l = legal(e).length ? lignes([e.nom, ...legal(e)].join(' · '), W - 2 * M - 40, 7.8) : [];
    const y = H - 32 - Math.max(0, l.length - 1) * 9.6;
    if (trait && l.length) p.l(M, y - 13, R, y - 13, pale(c, 0.55), 0.7);
    l.forEach((s, k) => p.t(W / 2, y + k * 9.6, s, 7.8, { c: GRIS, a: 'center' }));
    if (p.pages.length > 1) p.t(R, H - 18, `${f.numero} · page ${i + 1}/${p.pages.length}`, 7.4, { c: GRIS, a: 'right' });
    if (f.annulee) { p.r(W / 2 - 120, 372, 240, 44, { f: '#ffffff', s: '#b3261e', sw: 2.2, r: 6 }); p.t(W / 2, 402, 'ANNULÉE', 26, { b: true, c: '#b3261e', a: 'center' }); }
  });
}

/** Totaux, somme en lettres, paiement, note. Rend le bas. */
function fin(p: Crayon, e: Entreprise, f: Facture, y: number, c: string, total: (y: number) => number, cachet: boolean) {
  const x = R - 216; let ty = total(y);
  for (const v of f.paiements) { p.t(x + 8, ty + 14, `Payé le ${jour(v.date)}, ${mode(v.mode)}`, 8.4, { c: GRIS }); p.t(R - 8, ty + 14, '- ' + nombre(v.montant), 9, { a: 'right', c: GRIS }); ty += 15; }
  if (f.paiements.length || f.paye) {
    p.l(x, ty + 6, R, ty + 6); const r = reste(f);
    p.t(x + 8, ty + 21, r ? 'Reste à payer' : f.annulee ? 'Rien à payer' : 'Facture réglée', 10.4, { b: true, c: r ? NOIR : '#1b7f3b' }); if (r) p.t(R - 8, ty + 21, montant(r), 10.8, { b: true, a: 'right' }); ty += 28;
  }
  // À gauche : la somme en lettres, puis comment payer
  const lw = x - M - 26; let ly = y + 14;
  const mots = francs(f.total);
  p.t(M, ly, 'Arrêtée la présente facture à la somme de :', 8.6, { c: GRIS }); ly = p.bloc(M, ly + 13, mots[0].toUpperCase() + mots.slice(1) + '.', lw, 9.4, { b: true }) + 20;
  if (e.paiement && reste(f)) { p.t(M, ly, 'Règlement', 8.6, { b: true, c }); ly = p.bloc(M, ly + 12.5, e.paiement, lw, 8.8, { c: NOIR }) + 18; }
  if (f.note) { p.t(M, ly, 'Note', 8.6, { b: true, c }); ly = p.bloc(M, ly + 12.5, f.note, lw, 8.8) + 18; }
  let yy = Math.max(ty + 10, ly);
  if (cachet) {
    yy = Math.max(yy + 8, Math.min(yy + 40, 640));
    for (const [x_, s] of [[M, 'Reçu par le client'], [R - 216, 'Signature et cachet']] as const) { p.r(x_, yy, 216, 76, { s: FILET, r: 5 }); p.t(x_ + 10, yy + 15, s, 8.6, { b: true, c }); } yy += 90;
  }
  if (e.pied) p.t(W / 2, Math.max(yy + 4, H - 74), e.pied, 9, { c: GRIS, a: 'center' });
  return yy;
}
/** Hauteur du bas de facture : s'il ne tient pas sous le tableau, il passe à la page suivante. */
const basDe = (e: Entreprise, f: Facture, cachet: boolean) => 96 + f.paiements.length * 15 + (f.paye ? 30 : 0) + (cachet ? 96 : 0) + (e.paiement ? 14 + lignes(e.paiement, 260, 8.8).length * 12 : 0) + (f.note ? 14 + lignes(f.note, 260, 8.8).length * 12 : 0);

function client(p: Crayon, f: Facture, x: number, y: number, w: number, c: string, label = 'Client') {
  p.t(x, y, label, 8.4, { b: true, c }); const b = p.bloc(x, y + 15, f.client.nom, w, 11.4, { b: true }); if (f.client.tel) p.t(x, b + 13.5, telephone(f.client.tel), 9, { c: GRIS }); return b + (f.client.tel ? 13.5 : 0);
}

function classique(e: Entreprise, f: Facture): Page[] {
  const c = fonce(e.couleur ?? '#1a237e'), p = new Crayon(W, H);
  const bas = entete(p, e, M, 38, 300, c);
  const bx = R - 186; p.r(bx, 38, 186, 74, { s: c, sw: 1.1, r: 5 }); p.r(bx, 38, 186, 25, { f: c, r: 5 }); p.r(bx, 52, 186, 11, { f: c });
  p.t(bx + 93, 55.5, titre(f), 13, { b: true, c: '#ffffff', a: 'center' });
  p.t(bx + 93, 80, f.numero, 12, { b: true, a: 'center' }); p.t(bx + 93, 98, `Du ${jour(f.date)}`, 9.4, { a: 'center', c: GRIS });
  let y = Math.max(bas, 112) + 22;
  const h = cadre(f, 300, 43); p.r(M, y, W - 2 * M, h, { s: FILET, r: 5 }); client(p, f, M + 12, y + 16, 300, c);
  if (reste(f) && f.echeance !== f.date) { p.t(R - 12, y + 16, 'À régler avant le', 8.4, { b: true, c, a: 'right' }); p.t(R - 12, y + 32, jour(f.echeance), 11, { b: true, a: 'right' }); }
  y += h + 18;
  const cols = [COLS.qte - 74, COLS.qte + 6, COLS.pu + 6];
  const st: Style = { haut: 22, tete: (p, y) => { p.r(M, y, W - 2 * M, 22, { f: pale(c, 0.88) }); intitules(p, y + 14.5, c); },
    corps: (p, y, h) => p.l(M, y + h, R, y + h, FILET, 0.5), fin: (p, a, b) => { p.r(M, a, W - 2 * M, b - a, { s: c, sw: 0.9 }); for (const x of cols) p.l(x, a, x, b, FILET, 0.6); } };
  y = tableau(p, f, y, st, H - 80, () => 44);
  if (y + basDe(e, f, true) > H - 60) { p.page(); y = 40; }
  fin(p, e, f, y + 10, c, (y) => { p.r(R - 216, y, 216, 30, { s: c, sw: 1.1 }); p.t(R - 208, y + 19.5, 'Total', 12, { b: true }); p.t(R - 8, y + 19.5, montant(f.total), 13, { b: true, a: 'right', c }); return y + 34; }, true);
  pieds(p, e, f, c); return p.pages;
}

function moderne(e: Entreprise, f: Facture): Page[] {
  const c = fonce(e.couleur ?? '#1a237e'), a = e.accent ?? c, p = new Crayon(W, H);
  const bande = () => { p.r(0, 0, W, 9, { f: c }); p.r(W * 0.72, 0, W * 0.28, 9, { f: a }); };
  bande();
  const bas = entete(p, e, M, 36, 300, c);
  p.t(R, 62, titre(f), f.stockage ? 19 : 27, { b: true, c, a: 'right' }); p.t(R, 80, f.numero, 12, { b: true, a: 'right' });
  let y = Math.max(bas, 90) + 20;
  const due = reste(f) > 0 && f.echeance !== f.date, right = [['Date', jour(f.date)], ...(due ? [['À régler avant le', jour(f.echeance)]] : [])];
  const h = cadre(f, 250, 49); p.r(M, y, W - 2 * M, h, { f: pale(c, 0.93), r: 8 }); p.r(M, y, 4, h, { f: a });
  client(p, f, M + 18, y + 19, 250, c, 'Facturé à');
  right.forEach(([k, v], i) => { const x = R - 14 - (right.length - 1 - i) * 120; p.t(x, y + 19, k, 8.4, { b: true, c, a: 'right' }); p.t(x, y + 35, v, 9.8, { b: true, a: 'right' }); });
  y += h + 18;
  const st: Style = { haut: 25, tete: (p, y) => { p.r(M, y, W - 2 * M, 25, { f: c, r: 6 }); intitules(p, y + 16, '#ffffff'); },
    corps: (p, y, h, i) => { if (i % 2) p.r(M, y, W - 2 * M, h, { f: pale(c, 0.955) }); }, fin: (p, _a, b) => p.l(M, b, R, b, pale(c, 0.6), 0.9) };
  y = tableau(p, f, y, st, H - 80, () => { bande(); return 40; });
  if (y + basDe(e, f, false) > H - 84) { p.page(); bande(); y = 36; }
  fin(p, e, f, y + 12, c, (y) => { p.r(R - 216, y, 216, 36, { f: c, r: 8 }); p.t(R - 204, y + 23, 'Total', 12, { b: true, c: '#ffffff' }); p.t(R - 12, y + 23.5, montant(f.total), 14.5, { b: true, a: 'right', c: '#ffffff' }); return y + 40; }, false);
  pieds(p, e, f, c); return p.pages;
}

function sobre(e: Entreprise, f: Facture): Page[] {
  const c = fonce(e.couleur ?? '#1a237e'), p = new Crayon(W, H);
  const g = p.logo(e, M, 40, 140, 66); if (!g.h) p.bloc(M, 58, e.nom, 280, 17, { b: true, c: NOIR });
  let ry = 50; if (g.h) { p.t(R, ry, e.nom, 10.5, { b: true, a: 'right' }); ry += 13; }
  for (const s of [...lignes(e.adresse ?? '', 220, 8.6), ...contact(e)]) { p.t(R, ry, s, 8.6, { c: GRIS, a: 'right' }); ry += 11.8; }
  let y = Math.max(40 + g.h, ry, 84) + 46;
  p.t(M, y, f.stockage ? 'Facture stockage' : 'Facture', 22, { b: true }); p.t(M, y + 17, f.numero, 10.5, { c: GRIS });
  const due = reste(f) > 0 && f.echeance !== f.date;
  p.t(R, y - 3, jour(f.date), 10, { a: 'right' }); if (due) p.t(R, y + 13, `À régler avant le ${jour(f.echeance)}`, 9, { a: 'right', c: GRIS });
  y = client(p, f, M, y + 48, 340, GRIS, 'Pour') + 24;
  const st: Style = { haut: 20, tete: (p, y) => { intitules(p, y + 10, GRIS); p.l(M, y + 19, R, y + 19, NOIR, 1); }, corps: (p, y, h) => p.l(M, y + h, R, y + h, '#e3e6ec', 0.6) };
  y = tableau(p, f, y, st, H - 80, () => 44);
  if (y + basDe(e, f, false) > H - 84) { p.page(); y = 36; }
  fin(p, e, f, y + 10, c, (y) => { p.t(R - 208, y + 20, 'Total', 12.5, { b: true }); p.t(R - 8, y + 20, montant(f.total), 15.5, { b: true, a: 'right' }); return y + 28; }, false);
  pieds(p, e, f, '#9aa1ae', false); return p.pages;
}

function ticket(e: Entreprise, f: Facture): Page[] {
  const w = 226.77, x = 11, r = w - 11, mid = w / 2, p = new Crayon(w, 5000);
  const g = p.logo(e, mid, 14, 110, 60, 'center'); let y = 14 + (g.h ? g.h + 14 : 6);
  const c = (s: string, size: number, b = false, col = NOIR) => { const l = lignes(s, w - 22, size, b); for (const t of l) { p.t(mid, y, t, size, { b, a: 'center', c: col }); y += size * 1.35; } };
  c(e.nom, 11.5, true); y += 1; c(e.adresse ?? '', 8); contact(e).forEach((s) => c(s, 8)); legal(e).forEach((s) => c(s, 7.4));
  const sep = () => { y -= 3; p.l(x, y, r, y, NOIR, 0.7, 2); y += 14; };
  sep(); c(titre(f), 11, true); c(f.numero, 10, true); c(jour(f.date), 8.6); c(f.client.nom, 9.6, true); sep();
  for (const l of f.lignes) {
    y = p.bloc(x, y, l.nom, w - 22, 9.4, { b: true }) + 12; if (l.detail) y = p.bloc(x, y, l.detail, w - 22, 7.6) + 11.5;
    p.t(x, y, `${l.qte} × ${nombre(l.pu)}`, 9); p.t(r, y, nombre(l.total), 9.8, { b: true, a: 'right' }); y += 15;
  }
  sep(); y += 3; p.t(x, y, 'TOTAL', 12.5, { b: true }); p.t(r, y, montant(f.total), 13, { b: true, a: 'right' }); y += 15;
  for (const v of f.paiements) { p.t(x, y, `Payé, ${mode(v.mode)}`, 8.6); p.t(r, y, '- ' + nombre(v.montant), 9, { a: 'right' }); y += 12.5; }
  const du = reste(f); if (f.annulee) { y += 4; c('ANNULÉE', 13, true); } else if (!du) c('Facture réglée', 9.6, true);
  else { if (f.paye) { p.t(x, y, 'Reste à payer', 10, { b: true }); p.t(r, y, montant(du), 10.4, { b: true, a: 'right' }); y += 14; } if (f.echeance !== f.date) c(`À régler avant le ${jour(f.echeance)}`, 8.4); if (e.paiement) { y += 3; c(e.paiement, 8); } }
  if (f.note) { y += 3; c(f.note, 8); } if (e.pied) { y += 5; c(e.pied, 8.4); }
  p.pages[0].h = Math.ceil(y + 8); return p.pages;
}

export const dessiner = (e: Entreprise, f: Facture, m: Modele = e.modele ?? 'classique'): Page[] => ({ classique, moderne, sobre, ticket }[m] ?? classique)(e, f);
