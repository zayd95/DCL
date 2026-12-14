import {fmt} from '../pilot/decisions';
import type {Receipt} from '../pilot/control';

type Journal = {kind:string; title:string; detail:string; by:string|null};
type Read = <T>(fn:string,args:Record<string,unknown>)=>Promise<T>;
const normalize=(s:string)=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[’',?!.:]/g,' ').replace(/\s+/g,' ').trim();
type Focus = 'caisse'|'depot';
export function shiftRequest(text:string, previous?:Focus) {
  const q=normalize(text).replace(/-/g,' ').replace(/^(?:peux tu |donne moi |fais moi |montre moi |dis moi |sid )/,'')
    .replace(/ (?:s il te plait|stp)$/,'');
  const yesterday=/\bhier$/.test(q);
  const subject=q.replace(/ (?:d |pour )?(?:hier|aujourd hui|du jour)$/,'');
  if(previous && /^(?:et |et pour |pour )?(?:hier|aujourd hui)$/.test(q)) return {focus:previous,yesterday};
  if(/^(?:la |le |un )?(?:point (?:sur la )?caisse|caisse|bilan (?:de )?caisse|combien (?:on a|a t on|avons nous|est ce qu on a) encaisse(?: en especes)?|encaissements|combien est entre en caisse|on a encaisse combien|combien a ete encaisse|xaalis bi ci caisse bi(?: tey)?)$/.test(subject))
    return {focus:'caisse' as const,yesterday};
  if(/^(?:le |les |un )?(?:point (?:sur le )?depot|bilan (?:du )?depot|pertes et transferts|mouvements du depot|quelles sont les pertes|qu est ce qui s est passe au depot)$/.test(subject))
    return {focus:'depot' as const,yesterday};
  if(/^(?:cloture (?:de )?caisse|ferme la caisse|verifie (?:la |ma )?caisse)$/.test(subject))
    return {focus:'cloture' as const,yesterday};
  return null;
}
export type Shift = NonNullable<ReturnType<typeof shiftRequest>>;
export type Count = {opening:number; spent:number; bank:number; counted:number};
export async function shiftReply(req:Shift,read:Read,now=Date.now(),count?:Count) {
  const date=new Date(now-(req.yesterday?86400000:0)).toISOString().slice(0,10);
  const label=(req.yesterday?'Hier':'Aujourd’hui')+' · tous dépôts · '+date;
  if(req.focus==='depot'){
    const {journal}=await read<{journal:Journal[]}>('operations_day',{p_date:date,p_limit:501});
    const rows=journal.slice(0,500).filter(j=>['perte','transfert','ajustement'].includes(j.kind));
    return ['**'+label+'**',journal.length>500?'Journal partiel, 500 derniers événements.':'',
      rows.filter(j=>j.kind==='perte').length+' pertes, '+rows.filter(j=>j.kind==='transfert').length+' transferts et '+rows.filter(j=>j.kind==='ajustement').length+' ajustements enregistrés.',
      ...rows.slice(0,5).map(j=>j.title+' · '+j.detail+' · '+(j.by||'auteur inconnu')),
      rows.length>5?'Suite dans Opérations.':'',
      'Les transferts enregistrés restent à vérifier au comptage physique.'].filter(Boolean).join('\n');
  }
  const entries=await read<Receipt[]>('direction_receipts',{p_start:date,p_end:date});
  let cash=0,checks=0,other=0;
  for(const e of entries) {
    if(!Number.isSafeInteger(e.amount)||e.amount<0||e.day!==date||!e.method) throw Error('Journal à vérifier.');
    if(e.method==='especes') cash+=e.amount;
    else if(e.method==='cheque') checks+=e.amount;
    else other+=e.amount;
  }
  if(!Number.isSafeInteger(cash+checks+other)) throw Error('Total hors limites.');
  const lines=['**'+label+'**',fmt(cash)+' en espèces · '+entries.filter(e=>e.method==='especes').length+' versement(s).',
    'Chèques enregistrés '+fmt(checks)+' · autres modes '+fmt(other)+'.'];
  if(count){
    const expected=count.opening+cash-count.spent-count.bank;
    if(!Number.isSafeInteger(count.opening+cash+count.spent+count.bank+count.counted)) throw Error('Montants hors limites.');
    const gap=count.counted-expected;
    lines.push('Fond '+fmt(count.opening)+' · dépenses '+fmt(count.spent)+' · dépôt bancaire '+fmt(count.bank),
      'Attendu '+fmt(expected)+' · compté '+fmt(count.counted),
      expected<0?'Caisse théorique négative, vérifier les sorties.':gap===0?'Comptage concordant.':(gap>0?'Excédent ':'Manque ')+fmt(Math.abs(gap))+' à expliquer.');
  }
  return lines.concat('Clients et commerciaux. Hors confirmation bancaire. '+(count?'Contrôle provisoire, aucune clôture enregistrée.':'Les espèces reçues ne donnent pas le solde du tiroir.')).join('\n');
}

// Only reuse the immediately preceding private turn. Never replay a write.
export function followUp(text:string,prior:string) {
  if (/\d[.,]\d/.test(text)) return null;
  const q=normalize(text).replace("s il","si il").replace(/ francs(?: cfa)?$/,' f');
  const match=prior.match(/^(.{1,80}? (?:veut|demande) )(\d+)( cartons? à )([\d ]+?)(?: F)?(?:,? (?:il |elle )?(?:verse|paie) ([\d ]+)(?: F)?)?[.?!]?$/i);
  if(!match) return null;
  const change=q.match(/^(?:et |et si )?(?:il |elle )?(verse|paie|a) (\d{1,3}(?: \d{3})+|\d+)(?: f| fcfa)?$/);
  const qty=q.match(/^(?:et |et pour |plutot |pour )(\d+) cartons?$/);
  if(!qty&&!change) return null;
  const paid=change&&['verse','paie'].includes(change[1])?change[2]:match[5];
  const price=change?.[1]==='a'?change[2]:match[4];
  return match[1]+(qty?.[1]||match[2])+match[3]+price+(paid?', verse '+paid:'');
}

export type Draft = {request:Shift; started:number; values:number[]};
const questions=[
  'Combien as-tu compté en espèces pour tous les dépôts réunis ?',
  'Quel était le fonds de caisse total à l’ouverture ?',
  'Combien avez-vous dépensé en espèces, hors dépôts en banque ?',
  'Combien avez-vous déposé en banque depuis la caisse ?',
];
export function countStep(draft:Draft,text:string,now=Date.now()):{draft?:Draft;answer?:string;count?:Count} {
  if(/^(?:annule|annuler|laisse tomber|abandonne|stop)[.!?]?$/i.test(text)||now-draft.started>600000)
    return {answer:'Comptage interrompu. Aucune écriture.'};
  const values=[...draft.values];
  if(/^(?:corrige|retour|reviens en arrière)[.!?]?$/i.test(text)){
    values.pop();
    return {draft:{...draft,values},answer:questions[values.length]};
  }
  if(text){
    const raw=text.toLowerCase().replace(/\s+/g,' ').replace(/[.!?]$/,'')
      .replace(/^(?:j’ai compte |j'ai compté |j’ai compté |on a |il y a |c’est |c'est )/,'')
      .replace(/ (?:francs(?: cfa)?|fcfa|f)$/,'').replace(/^zéro$/,'0');
    const scale=raw.match(/^(un|une|\d{1,3}) (mille|millions?)$/);
    if(scale){
      const amount=(/^un/.test(scale[1])?1:Number(scale[1]))*(scale[2]==='mille'?1000:1000000);
      return countStep(draft,String(amount),now);
    }
    if(!/^(?:\d+|\d{1,3}(?: \d{3})+)$/.test(raw)||!Number.isSafeInteger(Number(raw.replaceAll(' ',''))))
      return {draft,answer:'Indique un seul montant en francs ou dis « annule ». '+questions[values.length]};
    values.push(Number(raw.replaceAll(' ','')));
  }
  if(values.length===4) {
    const [counted,opening,spent,bank]=values;
    return {count:{counted,opening,spent,bank}};
  }
  return {draft:{...draft,values},answer:(values.length?fmt(values.at(-1)!) + '. ':'Contrôle provisoire, tous dépôts. Dis « corrige » pour revenir ou « annule » pour quitter. ')+questions[values.length]};
}
