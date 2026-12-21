import React from 'react';
import { History } from 'lucide-react';
import '../intake.css';
import './ouryHome.css';

export function OuryStart({ resume }: { resume?: () => void }) {
  return (
    <>
      <h1>Je t’écoute.</h1>
      <p>Écris-moi ou joins un document. La lecture d’un fichier ne modifie pas tes données.</p>
      {resume && (
        <button className="resume-oury" onClick={resume}>
          <History size={16} /> Reprendre la conversation
        </button>
      )}
    </>
  );
}
