export const questions = {
  forecast: 'Où risque-t-on une rupture ?',
  transfer: 'Que transférer à Foire ?',
  audit: 'Quels écarts recompter ?',
  clean: 'Vérifier mon fichier',
};
export type Topic = keyof typeof questions;
export const fold = (v: string) =>
  v
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/œ/g, 'oe')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
export function stockQuestion(text: string): Topic | undefined {
  const q = fold(text);
  if (
    /\b(transfert|transferer|transfer|transfers|deplacer|yobbu|yobbal|yobul|envoyer a foire)\b/.test(q)
  )
    return 'transfer';
  if (
    /\b(ecarts?|manquants?|recompter|rapprocher|rapprochement|discrepancies|discrepancy|reconcile|mismatch|wuute)\b/.test(
      q,
    )
  )
    return 'audit';
  if (
    /\b(stock bas|stock faible|ruptures?|prevoir|previsions?|commander|reapprovisionner|reassort|reorder|low stock|out of stock|stockouts?|run out|forecast|jeex|doyul|doyulna)\b/.test(
      q,
    )
  )
    return 'forecast';
  if (/\b(nettoyer|nettoyage|clean|verifier mon fichier)\b/.test(q)) return 'clean';
}
export function periodOf(text: string) {
  const days = fold(text).match(/\b(7|14|30)\s*(?:jours?|days?|j|fan)\b/);
  return days ? Number(days[1]) : undefined;
}
