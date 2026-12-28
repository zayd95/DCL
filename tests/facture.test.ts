import test from 'node:test';
import assert from 'node:assert/strict';
import { enLettres, francs } from '../src/hub/facture/lettres';
import { fonce, largeur, lignes, propre } from '../src/hub/facture/dessin';
import { dessiner, MODELES, nombre, telephone, type Entreprise, type Facture } from '../src/hub/facture/modeles';
import { ecrirePdf } from '../src/hub/facture/pdf';
import { couleurs, manque, versEntreprise } from '../src/hub/facture/entreprise';
import { numeros } from '../src/hub/facture/charger';

test('le montant en toutes lettres', () => {
  for (const [n, t] of [[21, 'vingt et un'], [71, 'soixante et onze'], [80, 'quatre-vingts'], [81, 'quatre-vingt-un'], [91, 'quatre-vingt-onze'], [99, 'quatre-vingt-dix-neuf'], [100, 'cent'], [200, 'deux cents'], [201, 'deux cent un'], [1000, 'mille'], [1100, 'mille cent'],
    [80000, 'quatre-vingt mille'], [200000, 'deux cent mille'], [1240000, 'un million deux cent quarante mille'], [200000000, 'deux cents millions'], [58747500, 'cinquante-huit millions sept cent quarante-sept mille cinq cents'], [1000001000, 'un milliard mille']] as const) assert.equal(enLettres(n), t);
  assert.equal(francs(1000000), 'un million de francs CFA'); assert.equal(francs(1240000), 'un million deux cent quarante mille francs CFA'); assert.equal(francs(1), 'un franc CFA');
});
const pixel = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';
const plein: Entreprise = { nom: 'ÉTABLISSEMENTS NDIAYE & FRÈRES IMPORT EXPORT INTERNATIONAL SARL', adresse: 'Immeuble Exemple, avenue des Essais, lot 00, deuxième étage, porte gauche\nDakar, Sénégal', tel: '338000000', email: 'une.adresse.vraiment.tres.longue@exemple-entreprise.sn', ninea: '000000000 0X0', rccm: 'SN DKR 0000 B 00000', logo: pixel, logoW: 312, logoH: 350, couleur: '#00547f', accent: '#44a334', paiement: 'Wave 77 000 00 00\nVirement sur demande', pied: 'Merci pour votre confiance.' };
const ligne = { nom: 'Viande de buffle désossée, avant et arrière, qualité export, carton de 20 kg', detail: 'Lot BF-1102, BF-1103, BF-1104, BF-1105, BF-1106, BF-1107', qte: '12 500,75 cartons', pu: 1250000, total: 987654321 };
const f = (n: number): Facture => ({ numero: 'FAC-2026-00013', date: '2026-12-27', echeance: '2027-01-26', client: { nom: 'Restaurant Hôtel du Fleuve et de la Mer réunis de Saint-Louis', tel: '770000004' }, lignes: Array.from({ length: n }, () => ligne), paiements: [{ date: '2026-12-27T10:00:00Z', mode: 'Orange Money', montant: 500000 }], total: 987654321 * n, paye: 500000, note: 'Livraison avant 10 h.' });

test('rien ne sort de la page, rien ne se coupe, à une ligne comme à soixante', () => {
  for (const m of MODELES) for (const n of [1, 13, 60]) for (const e of [plein, { nom: 'Awa' }, { ...plein, logoW: 900, logoH: 200 }]) {
    const pages = dessiner(e, f(n), m.value); assert(pages.length >= 1 && pages.length < 12, `${m.value} ${pages.length}`);
    for (const p of pages) for (const o of p.traces) if (o.t === 'texte') {
      const w = largeur(o.s, o.size, o.bold), x = o.align === 'right' ? o.x - w : o.align === 'center' ? o.x - w / 2 : o.x;
      assert(x >= 5 && x + w <= p.w - 5, `${m.value} déborde : ${o.s}`); assert(o.y > 5 && o.y < p.h - 4, `${m.value} hors page : ${o.s} ${o.y}`);
    }
    // Deux textes ne se marchent jamais dessus
    for (const p of pages) { const b = p.traces.flatMap((o) => { if (o.t !== 'texte') return []; const w = largeur(o.s, o.size, o.bold), x = o.align === 'right' ? o.x - w : o.align === 'center' ? o.x - w / 2 : o.x; return [{ x, r: x + w, t: o.y - o.size * 0.72, b: o.y, s: o.s }]; });
      for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) assert(b[i].r <= b[j].x + 0.5 || b[j].r <= b[i].x + 0.5 || b[i].b <= b[j].t + 0.5 || b[j].b <= b[i].t + 0.5, `${m.value} ${n} : « ${b[i].s} » sur « ${b[j].s} »`); }
    const all = pages.flatMap((p) => p.traces.flatMap((o) => (o.t === 'texte' ? [o.s] : []))); assert.equal(all.filter((s) => s === nombre(ligne.total)).length, n + (0)); assert(all.includes(nombre(f(n).total) + ' FCFA'));
  }
});
test('ce qui n’est pas renseigné n’apparaît pas', () => {
  for (const m of MODELES) { const s = dessiner({ nom: 'Awa' }, { ...f(1), paiements: [], paye: 0, note: null }, m.value).flatMap((p) => p.traces.flatMap((o) => (o.t === 'texte' ? [o.s] : []))).join('\n'); assert.doesNotMatch(s, /RCCM|NINEA|Capital|Tél|undefined|null|Règlement|Note\n/); }
  assert.deepEqual(manque(versEntreprise({ company_name: 'Awa', company_phone: ' ' })), ['le logo', 'l’adresse', 'le téléphone', 'le NINEA', 'le RCCM']);
  const e = versEntreprise({ company_logo: '312|350|' + pixel, invoice_color: '#00547f,#44a334', invoice_template: 'moderne' }); assert.deepEqual([e.logoW, e.logoH, e.couleur, e.accent, e.modele], [312, 350, '#00547f', '#44a334', 'moderne']);
});
test('une facture payée ou annulée le dit, sans date limite', () => {
  for (const m of MODELES) {
    const s = (x: Partial<Facture>) => dessiner(plein, { ...f(1), ...x }, m.value).flatMap((p) => p.traces.flatMap((o) => (o.t === 'texte' ? [o.s] : []))).join('\n');
    const paid = s({ paye: 987654321 }); assert.match(paid, /Facture réglée/); assert.doesNotMatch(paid, /régler avant|Reste/);
    const off = s({ annulee: true, paiements: [], paye: 0 }); assert.match(off, /ANNULÉE/); assert.doesNotMatch(off, /régler avant|Reste/);
  }
});
test('le PDF est complet : une page par feuille, table des objets juste, accents gardés', () => {
  const pdf = ecrirePdf(dessiner(plein, f(40), 'moderne'), 'Facture été', plein.nom), s = Buffer.from(pdf).toString('latin1');
  assert(s.startsWith('%PDF-1.4') && s.endsWith('%%EOF'));
  const at = Number(s.match(/startxref\n(\d+)/)![1]); assert.equal(s.slice(at, at + 4), 'xref');
  const rows = [...s.slice(at).matchAll(/^(\d{10}) 00000 n/gm)]; rows.forEach((r, i) => assert(s.slice(Number(r[1])).startsWith(`${i + 1} 0 obj`), 'objet ' + (i + 1)));
  assert(pdf.length < 60_000);
});
test('lettres, téléphones, couleurs', () => {
  assert.equal(propre('Ŋdoye ɓeydu 1\u202f000 œuf €'), 'Ngdoye beydu 1 000 œuf €'); assert.equal(telephone('+221770000004'), '+221 77 000 00 04'); assert.equal(telephone('33 800 00 00'), '+221 33 800 00 00'); assert.equal(telephone('+33 6 12'), '+33 6 12');
  assert.deepEqual(lignes('Immeuble\nDakar', 200, 9), ['Immeuble', 'Dakar']); assert.equal(fonce('#00547f'), '#00547f'); assert.notEqual(fonce('#ffe600'), '#ffe600');
  const px = new Uint8ClampedArray([...Array(60)].flatMap((_, i) => (i < 30 ? [0, 84, 127, 255] : i < 45 ? [68, 163, 52, 255] : [255, 255, 255, 255]))); assert.deepEqual(couleurs(px), ['#00547f', '#44a334']);
  assert.deepEqual(numeros('✅ Facture FAC-2026-00013 : 10. Voir FAC-2026-00013 et DEMO-2026-00002'), ['FAC-2026-00013', 'DEMO-2026-00002']);
});

test('un nom de client très long reste dans son cadre', () => {
  const f = { numero: 'FAC-0000-00001', date: '2026-01-01', echeance: '2026-02-01', client: { nom: 'Groupement d’intérêt économique des femmes transformatrices de produits halieutiques de la grande côte', tel: '770000000' }, lignes: [], paiements: [], total: 1000, paye: 0 };
  for (const m of ['classique', 'moderne'] as const) {
    const o = dessiner({ nom: 'Exemple' }, f, m)[0].traces, tel = o.find((x) => x.t === 'texte' && /77 000/.test(x.s)) as { y: number };
    assert.ok(o.some((x) => x.t === 'rect' && x.w > 400 && x.y < tel.y - 40 && x.y + x.h > tel.y + 5 && x.y + x.h < tel.y + 20), m);
  }
});

test('un logo plus large que haut reste discret, un logo en hauteur garde sa taille', () => {
  const image = (w: number, h: number, m: (typeof MODELES)[number]['value']) => { const t = dessiner({ ...plein, nom: 'EXEMPLE HOLDING GROUP SARL', logoW: w, logoH: h }, f(1), m)[0].traces.find((x) => x.t === 'image'); assert(t?.t === 'image'); return [Math.round(t.w), Math.round(t.h)]; };
  for (const { value: m } of MODELES) { assert.deepEqual(image(360, 306, m), [47, 40]); assert.deepEqual(image(560, 142, m), [100, 25]); }
  assert.deepEqual(image(312, 350, 'classique'), [66, 74]);
  const nom = dessiner({ ...plein, nom: 'EXEMPLE HOLDING GROUP SARL', logoW: 360, logoH: 306 }, f(1), 'classique')[0].traces.filter((x) => x.t === 'texte' && x.s === 'EXEMPLE HOLDING GROUP SARL');
  assert(nom.length >= 1);
});
