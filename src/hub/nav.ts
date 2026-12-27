import type {RepPlan} from './brain/repDesk';
import { createContext, useContext } from 'react';

/** Navigation entre écrans : ouvre une opération pré-remplie (ex. « Réception ici » depuis une chambre). */
export type OpForm = 'conteneur' | 'commande' | 'vente' | 'reception' | 'encaissement' | 'transfert' | 'deplacer' | 'inventaire' | 'client' | 'location' | 'fin_location' | 'completer' | 'caisse';
export interface PendingOp { form: OpForm; preset: Record<string, string>; n: number }
export type SettingsPanel = 'profile' | 'team' | 'depots' | 'rooms' | 'products' | 'clients' | 'notifications' | 'demo' | 'suivi' | 'company';
export const NavContext = createContext<{
  openCommercial?: (plan:RepPlan)=>void;
  openOp: (form: OpForm, preset?: Record<string, string>) => void;
  openInbox?: (task?: string) => void;
  openSettings: (panel?: SettingsPanel) => void;
}>({ openOp: () => undefined, openSettings: () => undefined });
export const useNav = () => useContext(NavContext);
