import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../cx';
import { dessiner, MODELES, type Entreprise, type Facture, type Modele } from './modeles';
import { Papier } from './Papier';

/** Seules ces pages partent à l'impression, sans rien de l'app autour. */
function Impression({ pages, ticket }: { pages: ReturnType<typeof dessiner>; ticket: boolean }) {
  return createPortal(
    <div className="facture-print" aria-hidden="true">
      <style>{`@page { margin: 0; size: ${ticket ? `80mm ${Math.ceil(pages[0].h * 0.3528)}mm` : 'A4'}; }`}</style>
      {pages.map((p, i) => <Papier key={i} page={p} className={ticket ? 'ticket' : undefined} />)}
    </div>, document.body);
}

/** La facture telle qu'elle partira : on choisit le modèle, on touche pour agrandir. */
export function Apercu({ e, f, modele, onModele }: { e: Entreprise; f: Facture; modele: Modele; onModele: (m: Modele) => void }) {
  const [grand, setGrand] = useState(false);
  const pages = useMemo(() => dessiner(e, f, modele), [e, f, modele]);
  return (
    <section aria-label="Aperçu de la facture" className="space-y-2">
      <div className="flex gap-2 overflow-x-auto -mx-1 px-1" role="group" aria-label="Modèle">
        {MODELES.map((m) => <button key={m.value} type="button" aria-pressed={modele === m.value} onClick={() => onModele(m.value)}
          className={cx('shrink-0 min-h-11 rounded-full px-4 text-caption font-semibold', modele === m.value ? 'bg-brand text-white' : 'bg-surface-subtle text-brand')}>{m.label}</button>)}
      </div>
      <button type="button" onClick={() => setGrand(true)} aria-label="Agrandir la facture" className={cx('block w-full rounded-xl border border-border-default overflow-hidden bg-white', modele === 'ticket' && 'max-w-[240px] mx-auto')}>
        <Papier page={pages[0]} className="w-full h-auto" />
      </button>
      <p className="text-caption text-text-muted text-center">{pages.length > 1 ? `${pages.length} pages. ` : ''}Touchez pour agrandir.</p>
      <Impression pages={pages} ticket={modele === 'ticket'} />
      {grand && createPortal(
        <div role="dialog" aria-modal="true" aria-label="Facture en grand" className="facture-grand">
          <button type="button" onClick={() => setGrand(false)} className="facture-fermer">Fermer</button>
          <div className="facture-defile">{pages.map((p, i) => <Papier key={i} page={p} className={modele === 'ticket' ? 'ticket' : undefined} />)}</div>
        </div>, document.body)}
    </section>
  );
}
