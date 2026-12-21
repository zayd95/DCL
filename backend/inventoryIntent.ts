import { fold } from '../src/hub/brain/stockQuestion.js';

// Last check before allowing a free-form answer or a public search. Only
// unfiltered snapshots are safe to recover without trusting extracted fields.
// Sites and companies are read from the original turn by useUnderstanding.
const vocabulary = new Set(
  ('alors donc mais et bon ok du coup finalement vraiment toujours juste stp svp s il te plait ' +
    'tu vous on nous je j ai as a avez avons est y en ce moment maintenant la actuellement aujourd hui ' +
    'peu peut peux pouvez pourrais pourriez arrive arrives capable pas ne n me m dire voir donner montrer ' +
    'afficher lire verifier consulter dis donne montre affiche regarde combien quel quelle qu qui ' +
    'le les un des de d l dans au aux sur pour chez par nos notre mon mes reste restent ' +
    'stocks stock inventaire physique reel actuel actuels disponible disponibles dispo dispos cartons carton ' +
    'quantite quantites depot depots depotek foire almadies alm2 2 deux ods boxus uniquement seulement').split(' '),
);

export function inventorySnapshot(text: string, context: { attached?: boolean; source?: string; productFollowUp?: boolean }) {
  if (context.attached) return false;
  if (context.source === 'stock' && context.productFollowUp) return true;
  const q = fold(text);
  if (context.source === 'file' && !/\b(depotek|depots?|maintenant|actuellement|en ce moment)\b/.test(q))
    return false;
  if (!q.split(' ').every(word => vocabulary.has(word))) return false;
  if (/\b2\b/.test(q.replace(/\balmadies 2\b/g, ''))) return false;
  if (context.source === 'stock' && /^(et )?((a|pour|chez) )?(foire|almadies (2|deux)|alm2|ods|boxus)( uniquement| seulement)?$/.test(q))
    return true;
  if (/\b(stocks?|inventaire)\b/.test(q))
    return /\b(dispos?|disponibles?|actuels?|maintenant|actuellement|en ce moment|physique|reste|combien|notre|nos|mes|mon|depotek|foire|almadies|alm2|ods|boxus)\b/.test(q);
  return /\bcombien\b/.test(q) && /\bcartons?\b/.test(q) && /\b(dispos?|disponibles?|depots?)\b/.test(q);
}
