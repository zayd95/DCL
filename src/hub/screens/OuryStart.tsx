import React from 'react';
import { ArrowRight, FileSpreadsheet, History } from 'lucide-react';
import { Starters } from '../StockLab';
import type { Topic } from '../brain/stockQuestion';
import type { Profile } from '../supabase';
import { canSeeFinance } from '../supabase';
import '../intake.css';
import { downloadStudy } from '../brain/studyFiles';
declare const __RECEPTION_PREVIEW__: boolean;
import { Today } from './Today';
import { useFullView } from '../prefs';
import './ouryHome.css';

export type Mode = 'live' | 'file' | 'sample';
export function OuryStart({
  profile,
  mode,
  change,
  ask,
  study,
  openFile,
  filename,
  resume,
  disabled,
}: {
  profile: Profile;
  mode: Mode;
  change: (mode: Mode) => void;
  ask: (q: string) => void;
  study: (t: Topic) => void;
  openFile: () => void;
  filename?: string;
  resume?: () => void;
  disabled: boolean;
}) {
  const [failed, setFailed] = React.useState(false);
  const finance = canSeeFinance(profile.role);
  const full = useFullView();
  // Petite équipe : la journée d'abord, puis des questions prêtes. Le reste est derrière « Affichage complet ».
  const asks = [
    ...(profile.direction ? ['Fais-moi le point', 'Quoi vendre en priorité ?'] : ['Stock par produit', 'Quels lots expirent bientôt ?']),
    ...(finance ? (full ? ['Qui me doit de l’argent ?'] : []) : ['Quelles chambres sont libres ?']),
    ...(finance && full ? ['Mes commerciaux'] : []),
  ];
  return (
    <>
      {mode === 'live' ? <Today profile={profile} /> : (
        <>
          <h1>Que veux-tu vérifier ?</h1>
          <p>
            {mode === 'sample'
              ? 'Simulation sur des données fictives, sans modifier tes dépôts.'
              : 'Un inventaire Excel ou CSV, traité sur cet appareil.'}
          </p>
        </>
      )}
      {(full || mode !== 'live') && <div className="switcher" role="group" aria-label="Source de l’analyse">
        {(['live', 'file', 'sample'] as Mode[]).map((k, i) => (
          <button key={k} aria-pressed={k === mode} disabled={disabled} onClick={() => change(k)}>
            {['Depotek', 'Mon fichier', 'Exemple'][i]}
          </button>
        ))}
      </div>}
      {mode === 'file' && (
        <button className="pick-study" disabled={disabled} onClick={openFile}>
          <FileSpreadsheet size={19} />
          {filename || 'Choisir un inventaire'}
          <ArrowRight size={16} />
        </button>
      )}
      {mode === 'live' ? (
        <div className="asks">
          {asks.map((question) => (
            <button key={question} disabled={disabled} onClick={() => ask(question)}>{question}</button>
          ))}
        </div>
      ) : (
        <Starters disabled={disabled} onPick={study} />
      )}
      {mode === 'file' && (
        <p className="study-format">
          Une ligne par référence et dépôt. Pour les prévisions, indique les ventes en cartons des quatre
          dernières semaines dans S1 à S4.
        </p>
      )}
      {mode === 'file' && (
        <button
          className="resume-oury"
          onClick={() => {
            setFailed(false);
            void downloadStudy().catch(() => setFailed(true));
          }}
        >
          Télécharger le modèle Excel
        </button>
      )}
      {mode === 'file' && failed && <p role="alert">Téléchargement indisponible.</p>}
      {mode === 'sample' && typeof __RECEPTION_PREVIEW__ !== 'undefined' && __RECEPTION_PREVIEW__ && (
        <a className="resume-oury" href="?reception-essai" target="_blank" rel="noopener">
          Tester une réception fictive ↗
        </a>
      )}
      {resume && (
        <button className="resume-oury" onClick={resume}>
          <History size={16} />
          Reprendre la conversation
        </button>
      )}
    </>
  );
}
