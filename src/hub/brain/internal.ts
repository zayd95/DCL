import { analyse, sum, type Lot } from '../pilot/model';
import { decide, fmt } from '../pilot/decisions';
import { asksTrade } from './trade';

const key = (s: string) => s.trim().toUpperCase().replace(/\s+/g, ' ');
type Request = { field: string; ref: string };

export function internalRequest(text: string): Request | null {
  const q = key(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[.!?]+$/, '').replace(/[’']/g, ' ');
  if (asksTrade(text) || /^(?:JE N AI PAS|J AI PAS|PAS|JE N AI) (?:DE |D |AUCUN )(?:DOCUMENTS?|FICHIERS?|PIECES?)(?: A JOINDRE)?$/.test(q))
    return { field: 'DOSSIER', ref: '' };
  const m = q.match(/^(?:CONTROLER?|ANALYSER?|VERIFIER?|AUDIT) (?:LE |LA |CE |DU |LES |MES )?(DOSSIERS?|CONTENEUR|LOT|FACTURE)(?: (.+))?$/);
  if (!m || (!m[2] && !m[1].startsWith('DOSSIER'))) return null;
  // Keep punctuation, accents and leading zeroes in identifiers.
  const ref = m[2] ? key(text).replace(/[.!?]+$/, '').split(' ').slice(-m[2].split(' ').length).join(' ') : '';
  return { field: m[1], ref };
}

export async function internalReply({field, ref}: Request,
  read: <T>(name: string, args: Record<string, unknown>) => Promise<T>,
  today = new Date().toISOString().slice(0,10)) {
  const lots = await read<Lot[]>('pilot_snapshot', {});
  if (!lots.length) return 'Aucun lot visible dans DEPOTEK. Aucun fichier nécessaire. Décris une sortie avec la quantité, le prix et ce qui a été payé pour faire le calcul ensemble.';
  const rows = lots.filter(l => {
    if (!ref) return true;
    const values = field === 'LOT' ? [l.lot] : field === 'CONTENEUR' ? [l.container] :
      field === 'FACTURE' ? [l.invoice] : [l.lot,l.container,l.invoice,l.supplier,l.reviews[0]?.owner];
    return values.some(v => v && key(v) === ref);
  }).map(l => analyse(l,today));
  if (!rows.length) return 'Aucune correspondance exacte. Essaie « Contrôle dossier » pour tous les lots ou précise le numéro de lot, de conteneur ou de facture fournisseur.';
  const {items,partial} = decide(rows,today);
  const lines = [
    '**Contrôle interne · ' + rows.length + (rows.length === 1 ? ' lot' : ' lots') + '**',
    fmt(sum(rows,l => l.revenue)) + ' facturés · ' + (partial ? 'solde incomplet, règlements à rapprocher' :
      fmt(sum(rows,l => l.due!)) + ' à recevoir dont ' + fmt(sum(rows,l => l.late!)) + ' échus'),
  ];
  if (rows.length === 1) {
    const l = rows[0];
    lines.push([l.lot,l.product,l.owner].join(' · '),
      l.unit + ' · reçu ' + l.received + ' · vendu ' + l.sold + ' · confié ' + (l.held ?? 0) + ' · en dépôt ' + l.stock);
  }
  if (!items.length) lines.push('Aucune priorité détectée sur ces données.');
  for (const i of items.slice(0,3))
    lines.push('• ' + i.title + (i.kind === 'late' ? ' · ' + fmt(i.amount!) : '') + '\n' + i.why + '\n' + i.action);
  if (items.length > 3) lines.push('3 priorités sur ' + items.length + '. Pour cibler un lot, écris « Vérifie le lot » suivi de son numéro.');
  lines.push('Données DEPOTEK uniquement. Banque et compensation des chèques non vérifiées.');
  return lines.join('\n');
}
