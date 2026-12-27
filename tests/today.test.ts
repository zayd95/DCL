import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headline, shortcut, today, type Alert } from '../src/hub/brain/today';

const a = (o: Partial<Alert>): Alert => ({ id: String(Math.random()), kind: 'reappro', severity: 'warning', title: 'x', body: 'y', action: null, link: null, dedupe_key: null, ...o });
const all = () => true;
const due = (name: string, amount: string, sev: Alert['severity'] = 'warning') => a({ kind: 'creance', severity: sev, title: 'Relancer ' + name,
  body: `${amount} FCFA en retard (jusqu'à 12 j). Encours total : 9 000 000 FCFA.`, link: 'https://wa.me/221770000000?text=x', dedupe_key: 'creance:' + name + ':2026-52' });

test('l’urgent passe devant, puis les plus gros montants, deux lignes par sujet', () => {
  const rows = today([
    a({ kind: 'donnees', title: 'Lot sans chambre' }), due('A', '100 000'), due('B', '900 000'), due('C', '500 000'),
    a({ kind: 'conteneur', title: 'Conteneur MSCU1234567 attendu demain', body: 'Buffle : 1 300 cartons.', dedupe_key: 'conteneur:id1:2026-12-28' }),
    a({ kind: 'fefo', severity: 'critical', title: 'Lot expiré à retirer : Thiof', body: 'Lot T1 : 4 cartons, expiré depuis 2 j. Il ne peut plus être vendu.', dedupe_key: 'fefo:lot1:dep1:EXPIRE' }),
  ], all);
  assert.deepEqual(rows.map((r) => r.title), ['Thiof', 'Conteneur MSCU1234567', 'B', 'C', 'Lot sans chambre']);
  assert.equal(rows[0].urgent, true);
  assert.equal(rows[1].detail.replace(/\s/g, ' '), 'Attendu demain · 1 300 cartons');
  assert.deepEqual(rows[2].act, { type: 'link', label: 'Relancer', href: 'https://wa.me/221770000000?text=x' });
  assert.equal(rows[2].value.replace(/\s/g, ' '), '900 000 F');
});

test('chaque alerte mène au bon geste, pré-rempli', () => {
  assert.deepEqual(shortcut(a({ kind: 'frais', dedupe_key: 'frais:c1:2026-52' })), { label: 'Saisir les frais', form: 'conteneur', preset: { container: 'c1' } });
  assert.equal(shortcut(a({ kind: 'conteneur', title: 'Conteneur X attendu aujourd’hui', dedupe_key: 'conteneur:c1:2026-12-27:jour' }))?.label, 'Décharger');
  assert.deepEqual(shortcut(a({ kind: 'caisse', dedupe_key: 'caisse:2026-12-26:jour' })), { label: 'Clôturer', form: 'caisse', preset: { day: '2026-12-26' } });
  assert.equal(shortcut(a({ kind: 'equipe', dedupe_key: 'compte:u1' }))?.form, 'team');
  assert.deepEqual(shortcut(a({ kind: 'fefo', title: 'Lot expiré à retirer : Thiof', dedupe_key: 'fefo:l1:d1:EXPIRE' }))?.preset, { lot_id: 'l1', counted: '0', loss: 'oui', reason: 'Lot expiré' });
});

test('un geste interdit au rôle devient une simple consultation ; un lien étranger n’est jamais ouvert', () => {
  const [r] = today([a({ kind: 'frais', title: 'Frais à saisir : conteneur X', dedupe_key: 'frais:c1:2026-52' })], () => false);
  assert.deepEqual(r.act, { type: 'open', label: 'Voir' });
  const [bad] = today([{ ...due('A', '1 000'), link: 'https://exemple.test/wa.me/' }], all);
  assert.equal(bad.act.type, 'form');
});

test('réappro : un bon à préparer en un geste, le détail reste court', () => {
  const [r] = today([a({ title: 'Commander : Cuisses de poulet 10 kg', body: 'Stock 90 cartons, soit 12 j de ventes pour un délai fournisseur de 30 j.', action: { tool: 'bon_commande' }, dedupe_key: 'reappro:p1:2026-52' })], all);
  assert.deepEqual([r.title, r.detail, r.act.label], ['Cuisses de poulet 10 kg', 'À commander · 12 j de stock', 'Préparer le bon']);
});

test('la phrase d’accueil', () => {
  assert.equal(headline(0, 0), 'Rien d’urgent. Tout est à jour.');
  assert.equal(headline(1, 1), '1 chose à régler, dont 1 urgente.');
  assert.equal(headline(6, 2), '6 choses à régler, dont 2 urgentes.');
});
