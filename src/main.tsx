import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

// Nouveau DEPOTEK (Supabase) par défaut.
// L'ancienne app Firebase reste disponible avec VITE_LEGACY_FIREBASE=true (le temps de la transition).
// Remplacé à la compilation : l'ancienne app n'est incluse dans le build que si demandée.
const legacy = import.meta.env.VITE_LEGACY_FIREBASE === 'true';

const Root = legacy ? lazy(() => import('./App')) : lazy(() => import('./hub/HubApp'));

void import('./essai/boot').then(async (b) => {
  if (new URLSearchParams(location.search).has('voix')) return (await import('./essai/voix')).run();
  await b.ready();
  if (new URLSearchParams(location.search).has('phrases')) return (await import('./essai/phrases')).run();
  if (new URLSearchParams(location.search).has('dits')) return (await import('./essai/parole')).run();
  if (new URLSearchParams(location.search).has('micro')) (await import('./essai/micro')).brancher();
  createRoot(document.getElementById('root')!).render(<Suspense fallback={null}><Root /></Suspense>);
}).catch((e) => { document.getElementById('root')!.textContent = 'Essai : ' + e.message; });
