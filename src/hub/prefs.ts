import { useSyncExternalStore } from 'react';

// Affichage simple par défaut : les écrans qu'une petite équipe n'utilise pas sont masqués, jamais supprimés.
const KEY = 'depotek.affichage.complet';
const listeners = new Set<() => void>();
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

export function setFullView(on: boolean) {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* préférence perdue à la fermeture */ }
  listeners.forEach((f) => f());
}
export const useFullView = () =>
  useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, read, () => false);
