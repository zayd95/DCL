// Private branch only. Mount the actual chat, with a closed data adapter.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import '../../src/hub/theme.css';
import { Assistant } from '../../src/hub/screens/Assistant';
import { NavContext } from '../../src/hub/nav';
import type { Profile } from '../../src/hub/supabase';

const depot = new URLSearchParams(location.search).has('depot');
const profile: Profile = {
  id: 'fixture',
  full_name: 'Test',
  role: depot ? 'magasinier' : 'admin',
  direction: depot ? null : 'CEO',
  phone: null,
  telegram_chat_id: null,
};
const review = () => window.alert('Préversion en lecture seule. Aucune écriture.');
createRoot(document.getElementById('root')!).render(
  <div className="hub-shell hub-stage flex flex-col h-dvh max-w-3xl mx-auto">
    <header className="px-4 py-3 text-caption">
      OURY · {depot ? 'Dépôt' : 'Direction'} · Données fictives uniquement · Sans écriture
    </header>
    <NavContext.Provider value={{ openCommercial: review, openOp: review, openSettings: review }}>
      <main className="oury-home min-h-0 flex-1">
        <Assistant profile={profile} previewDocuments />
      </main>
    </NavContext.Provider>
  </div>,
);
