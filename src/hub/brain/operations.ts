import { analyse, sum, type Lot } from '../pilot/model';
import { fmt } from '../pilot/decisions';

const clean = (s:string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .toLowerCase().replace(/[’']/g,' ').replace(/\s+/g,' ').trim().replace(/[?!]+$/,'').trim();
const examples = [
  '**Simulations · aucune écriture**',
  'Moussa veut 50 cartons à 19500, il verse 500000',
  'Remise 200 cartons de 21000 à 19500',
  'Transfert Foire 200 envoyés 196 reçus',
  'Caisse fond 100000 ventes 850000 dépenses 15000 banque 300000 compté 630000',
  'Capital conteneur suivi du numéro',
].join('\n');
const rules = [
  '**Règles métier · direction**',
  'Achats et tarifs · la direction négocie et tranche. Prix par commercial, aucune remise comptant automatique. Conserver le tarif initial et la décision de révision.',
  'Sortie · distinguer vente directe au client, dette du commercial dès la sortie et dépôt-vente dû à la revente. Vérifier les dettes existantes avant tout nouveau crédit.',
  'Dépôt · compter par référence et lot, même en conteneur mixte. Pointer le départ puis la réception. Isoler tout retour en attente de contrôle.',
  'Caisse · distinguer espèces, chèques, banque et avances. Un dépôt bancaire des recettes de caisse ne crée aucune vente.',
  'Import · ventiler les frais communs une seule fois. Vérifier les frais bancaires et séparer propriétaire, payeur et bénéficiaire.',
  'Écris « Simulations » pour voir des exemples.',
].join('\n');

export function operation(text:string) {
  const q = clean(text);
  if (/^(?:regles (?:ods|metier|du depot)|comment fonctionne le depot)$/.test(q)) return rules;
  if (/^(?:simulations?|aide metier)$/.test(q)) return examples;
  if (/^(?:comment gerer (?:les |un )?retours?|retour de cartons)$/.test(q))
    return 'Identifier lot, bon, quantité et motif. Garder les cartons séparés du stock vendable. Vérifier les conditions de conservation et faire valider la décision avant tout avoir ou réintégration.';
  const capital = text.trim().match(/^capital (?:du )?conteneur(?:\s+(.+))?$/i);
  if (capital) return capital[1] ? {container:capital[1].trim().toUpperCase()} : 'Précise le numéro du conteneur.';
  const input = q.replace('almadies 2 ', 'almadies-deux ').replace(/^(?:simule |simulation )/,'').replace(/(\d) (?:fcfa|f|xof)\b/g,'$1')
    .replace(/(\d) (?=\d{3}(?:\D|$))/g,'$1');
  const scenarios = [
    [/^remise (\d+) cartons? de (\d+) a (\d+)$/, 'remise'],
    [/^transfert (?:vers )?(foire|almadies-deux) (\d+) (?:cartons? )?envoyes?[, ]+([0-9]+) recus?$/, 'transfert'],
    [/^caisse fonds? (\d+) ventes (\d+) depenses (\d+) banque (\d+) compte (\d+)$/, 'caisse'],
  ] as const;
  for(const [pattern,kind] of scenarios){
    const m = input.match(pattern);
    if(!m) continue;
    const ns = m.slice(kind==='transfert'?2:1).map(Number);
    if(!ns.every(Number.isSafeInteger) || !Number.isSafeInteger(sum(ns,n=>n))) return 'Montants hors limites.';
    const [a,b,c,d,e] = ns;
    const title = '**Simulation · aucune écriture**\n';
    if(kind==='transfert'){
      if(!a) return 'Précise le nombre de cartons expédiés.';
      return title + (m[1]==='foire'?'Foire':'Almadies 2') + ' · ' + a+' envoyés · '+b+' reçus.\n'+
        (a===b?'Quantités concordantes.': (a>b?a-b+' cartons à justifier':b-a+' cartons en surplus')+'. Recompter et comparer les bons avant clôture.')+
        '\nTransfert interne au sein de la même société, hors ventes.';
    }
    if(kind==='caisse'){
      const expected=a+b-c-d;
      return title+'Espèces attendues '+fmt(expected)+' · comptées '+fmt(e)+'\n'+
        (expected<0?'Caisse théorique négative. Vérifier les entrées et les sorties.':expected===e?'Caisse équilibrée.':(e<expected?'Manque ':'Excédent ')+fmt(Math.abs(e-expected))+' à expliquer.')+
        '\nVentes encaissées en espèces uniquement. Banque = espèces déposées.';
    }
    if(!a||!b||!c||!Number.isSafeInteger(a*Math.max(b,c))) return 'Vérifie les quantités et les prix.';
    return title+fmt(a*b)+' → '+fmt(a*c)+'\nÉcart sur le chiffre d’affaires à volume constant · '+fmt(a*(c-b))+
      '.\nCoût rendu à vérifier. Conserver le prix initial et faire valider la révision.';
  }
  return /^(remise |transfert (?:vers )?(foire|almadies-deux) |caisse fonds? )/.test(input) ? examples : null;
}

export async function operationReply(request:NonNullable<ReturnType<typeof operation>>,
  read:<T>(name:string,args:Record<string,unknown>)=>Promise<T>){
  if(typeof request==='string') return request;
  const lots=await read<Lot[]>('pilot_snapshot',{});
  const today=new Date().toISOString().slice(0,10);
  const rows=lots.filter(l=>l.container?.trim().toUpperCase()===request.container).map(l=>analyse(l,today));
  if(!rows.length) return 'Conteneur introuvable dans les lots visibles. Vérifie le numéro complet.';
  const owners=new Set(rows.map(l=>l.review?.owner));
  if(owners.size!==1||!rows[0].review?.owner) return 'Propriétaires différents ou incomplets. Vérifier les lots séparément avant de cumuler les montants.';
  const lines=['**'+request.container+' · '+rows[0].owner+'**',
    rows.length+' lot(s) visibles · '+fmt(sum(rows,l=>l.revenue))+' facturés'];
  const gaps=rows.filter(l=>l.variance || l.review.expected!==l.received || l.paid===null || !l.landed);
  if(gaps.length) return lines.concat('Calcul suspendu. Vérifier réception, stock, coûts ou paiements des lots '+gaps.map(l=>l.lot).join(', ')+'.').join('\n');
  const cost=Math.round(sum(rows,l=>l.received*l.cost!+l.review.fees));
  const paid=sum(rows,l=>l.paid!);
  lines.push('Coût estimé '+fmt(cost)+' · règlements saisis '+fmt(paid),
    paid<cost?fmt(cost-paid)+' restent à couvrir selon le journal.':'Coût couvert selon le journal.',
    'Ventes restant à encaisser · '+fmt(sum(rows,l=>l.due!)));
  if(rows.some(l=>l.owner!==l.review.payer)) lines.push('Payeur distinct du propriétaire. Vérifier les règlements entre sociétés.');
  lines.push('Vérifier la ventilation des frais, les lots manquants et la compensation des chèques. Ce calcul ne confirme ni la trésorerie disponible ni le bénéfice.');
  return lines.join('\n');
}
