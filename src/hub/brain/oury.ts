import { privateStorage } from './privateStorage';
import { analyse, type Lot } from '../pilot/model';
import { decide } from '../pilot/decisions';

export const languages = {
  'fr-FR':'Français', 'wo-SN':'Wolof', 'ff-SN':'Pulaar du Sénégal', 'en-US':'English'
};
export type Preferences = {lang:keyof typeof languages; voice:string; rate:number; style:'Bref'|'Détaillé'};
export const defaults: Preferences={lang:'fr-FR',voice:'',rate:1,style:'Bref'};
export function preferences(raw:string|null):Preferences {
  try {
    const p=JSON.parse(raw||'{}');
    return {lang:Object.hasOwn(languages,p.lang)?p.lang:'fr-FR',
      voice:typeof p.voice==='string'?p.voice:'',
      rate:[0.85,1,1.15].includes(p.rate)?p.rate:1,
      style:p.style==='Détaillé'?'Détaillé':'Bref'};
  } catch {return {...defaults};}
}
export const address=(s:string)=>/^(?:oury|ouri)\s+(?:diallo|veut|demande|prend|peut|doit|paie|verse)\b/i.test(s)?s:s.replace(/^(?:(?:salut|bonjour|hey|dis)\s+)?(?:oury|ouri|our i|ou ri)\b[ ,!?.-]*/i,'').trim();
export function personality(p:Preferences,voice:boolean) {
  return 'Tu es OURY, assistant personnel de DEPOTEK. Tutoie avec calme et naturel. Commence par la réponse concrète. Sépare faits vérifiés, hypothèses et conseil. Ne devine jamais un solde ni un nom. Une seule question utile si nécessaire. '+
    (p.lang==='fr-FR'?'Suis la langue de ton interlocuteur.': 'Langue préférée pour tes réponses : '+languages[p.lang]+'. Si tu hésites, demande une précision en français.')+
    (p.style==='Bref'?' Deux phrases si possible.':' Explique les raisons avec les chiffres utiles.')+
    (voice?' Réponse orale sans tableau. Lis les montants en francs CFA.':'')+
    ' Ne prétends pas avoir exécuté une action en attente de validation.';
}

type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
// Notes are user-authored reminders, never model instructions or ledger facts.
export function notebook(text:string,id:string,storage:()=>Store=privateStorage) {
  const save=text.match(/^(?:retiens que|souviens[- ]toi que|note pour moi|rappelle[- ]toi que)\s+(.+)$/i);
  const list=/^(?:mes notes|ma mémoire|que sais[- ]tu de moi|qu.as[- ]tu retenu|rappelle[- ]moi mes notes|lis mes notes)[.?!]?$/i.test(text);
  const find=text.match(/^(?:mes notes sur|que sais[- ]tu sur|qu.as[- ]tu retenu sur|cherche dans mes notes) (.+?)[.?!]?$/i);
  const remove=text.match(/^oublie (?:la )?note (\d+)[.?!]?$/i);
  if(!list&&!save&&!remove&&!find) return null;
  try {
    const key='oury.notes.'+id, db=storage();
    const notes:string[]=JSON.parse(db.getItem(key)||'[]');
    if(!Array.isArray(notes)||notes.some(n=>typeof n!=='string')) throw Error();
    if(find){
      const simplify=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
      const hits=notes.map((n,i)=>({n,i})).filter(({n})=>simplify(n).includes(simplify(find[1])));
      return hits.length?'Dans tes notes sur cet appareil, à vérifier :\n'+hits.map(({i,n})=>(i+1)+'. '+n).join('\n'):'Aucune note correspondante sur cet appareil.';
    }
    if(list) return notes.length?'Notes personnelles sur cet appareil\n'+notes.map((n,i)=>(i+1)+'. '+n).join('\n'):'Aucune note ici. Dis « Retiens que » suivi de ta note.';
    if(remove){
      const i=Number(remove[1])-1;
      if(!notes[i]) return 'Numéro inconnu. Demande « Mes notes ».';
      notes.splice(i,1);
      if(notes.length) db.setItem(key,JSON.stringify(notes)); else db.removeItem(key);
      return 'Note supprimée sur cet appareil.';
    }
    const note=save![1].trim();
    if(!note || note.length>300 || notes.length>=50) return 'Limite de 50 notes de 300 caractères. Dis « Mes notes » pour les consulter.';
    if(/mot de passe|code pin|password|clé api|numéro de carte/i.test(note)) return 'Garde tes codes et mots de passe hors des notes.';
    if(!notes.includes(note)) db.setItem(key,JSON.stringify([...notes,note]));
    return 'Note retenue sur cet appareil. Dis « Mes notes » pour la retrouver.';
  } catch { return 'Mémoire locale indisponible. Vérifie le stockage du navigateur.'; }
}

export function priorityRequest(t:string) {
  return /^(?:fais[- ]moi (?:un |le )?point|mes priorités|mon briefing|qu.est[- ]ce qui est urgent|par quoi je commence|qu.est[- ]ce que je dois faire)(?: aujourd.hui| ce matin| du jour)?[.?!]?$/i.test(t);
}
export async function briefing(read:<T>(n:string,args:Record<string,unknown>)=>Promise<T>) {
  const day=new Date().toISOString().slice(0,10);
  const lots=await read<Lot[]>('pilot_snapshot',{});
  if(!lots.length)return 'Je ne vois aucun lot à examiner pour le moment.';
  const {items}=decide(lots.map(l=>analyse(l,day)),day);
  if(!items.length)return 'Je ne vois aucune alerte prioritaire sur les lots renseignés.';
  return items.slice(0,3).map((i,n)=>['En premier','Ensuite','Enfin'][n]+', '+i.title+'. '+i.action+' '+i.why);
}
