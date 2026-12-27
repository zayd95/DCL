import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, Share } from 'lucide-react';
import { ErrorNote, Sheet, fcfa } from '../ui';
import type { Profile } from '../supabase';
import { NavContext, useNav } from '../nav';
import { InvoiceView } from '../screens/Billing';
import { charger, fichierPdf, partager, type Chargee } from './charger';
import { entreprise } from './entreprise';
import type { Entreprise } from './modeles';

/** Dans la conversation : la facture dont on parle, à ouvrir ou à envoyer sans quitter OURY. */
export function CarteFacture({ numero, profile }: { numero: string; profile: Profile }) {
  const [d, setD] = useState<{ c: Chargee; e: Entreprise } | null>(null);
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Encaisser ou compléter les réglages : la facture se ferme, l'écran voulu s'ouvre
  const nav = useNav();
  const leave = useMemo(() => ({ ...nav, openOp: (...a: Parameters<typeof nav.openOp>) => { setOpen(false); nav.openOp(...a); }, openSettings: (...a: Parameters<typeof nav.openSettings>) => { setOpen(false); nav.openSettings(...a); } }), [nav]);
  useEffect(() => { let on = true; Promise.all([charger({ number: numero }), entreprise()]).then(([c, e]) => { if (on) setD(c && { c, e }); }).catch((x) => { if (on) setError(`Facture ${numero} : ${(x as Error).message}`); }); return () => { on = false; }; }, [numero, version]);
  if (!d) return error ? <ErrorNote error={error} /> : null;
  const { c, e } = d, reste = c.inv.status === 'annulee' ? 0 : c.facture.total - c.facture.paye;
  return (
    <div className="carte-facture">
      <button type="button" onClick={() => setOpen(true)} className="voir" aria-label={`Voir la facture ${numero}`}>
        <span><b>{numero}</b><small>{c.inv.clients.name}</small></span>
        <span className="montant"><b>{fcfa(c.facture.total)}</b><small>{c.inv.status === 'annulee' ? 'Annulée' : reste > 0 ? (c.facture.paye > 0 ? `Reste ${fcfa(reste)}` : 'À payer') : 'Payée'}</small></span><ChevronRight size={18} aria-hidden="true" />
      </button>
      <div className="gestes">
        <button type="button" onClick={() => setOpen(true)}>Voir la facture</button>
        <button type="button" onClick={() => { setError(null); partager(fichierPdf(e, c.facture)).catch(() => setError('Le partage n’a pas abouti. Ouvrez la facture pour l’imprimer.')); }}><Share size={16} aria-hidden="true" /> Envoyer le PDF</button>
      </div>
      <ErrorNote error={error} />
      {open && createPortal(<NavContext.Provider value={leave}><Sheet open title="Facture" onClose={() => { setOpen(false); setVersion((v) => v + 1); }}>
        <InvoiceView invoiceId={c.inv.id} profile={profile} />
      </Sheet></NavContext.Provider>, document.querySelector('.hub-shell') ?? document.body)}
    </div>
  );
}
