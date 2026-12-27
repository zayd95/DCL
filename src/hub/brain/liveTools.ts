import {direction,offer,type Memory} from './advisor';
import {runAgents} from './agents';
import {briefing} from './oury';
import {shiftReply} from './shift';
import {commercialReply,salesQuestion} from '../pilot/commercial';
import {internalReply} from './internal';
import {operationReply} from './operations';
import {audit} from '../pilot/chatControl';

const tasks=['direction','acheteurs','marges','reassort','exposition','priorites','caisse','depot','audit','commerciaux','compte','conteneur','lot'] as const;
type Read=<T>(name:string,args:Record<string,unknown>)=>Promise<T>;
export const liveTool={
  type:'function' as const,name:'consulter_depotek',
  description:'Lecture seule. direction = point global et arbitrages. Ne jamais utiliser pour négocier, calculer un acompte ou une quantité. Pour cela employer simuler_sortie. acheteurs = prospects par produit, marges = DLC et rentabilité, reassort = commandes probables, exposition = capital immobilisé. Priorités du jour, caisse tous dépôts, journal du dépôt, audit, relances commerciales, compte commercial (nom complet), conteneur ou lot (référence exacte). Hier seulement pour caisse et dépôt.',
  parameters:{type:'object' as const,additionalProperties:false,
    properties:{rapport:{type:'string' as const,enum:[...tasks]},reference:{type:'string' as const},hier:{type:'boolean' as const},
      produit:{type:'string' as const},site:{type:'string' as const,description:'Code exact seulement si explicitement fourni'}},
    required:['rapport']},
};

export const dealTool={
  type:'function' as const,name:'simuler_sortie',
  description:'Obligatoire pour toute offre en cartons, capacité sous plafond, demande de crédit, acompte, dépôt-vente ou contre-offre. Lit le compte lui-même et calcule combien de cartons sont possibles et combien rajouter. Ne pas consulter le compte séparément.',
  parameters:{type:'object' as const,additionalProperties:false,
    properties:{reference:{type:'string' as const,description:'Nom complet du commercial'},
      reprendre:{type:'boolean' as const,description:'Seulement pour modifier la dernière simulation. Fournir les seules valeurs modifiées.'},
      mode:{type:'string' as const,enum:['credit','depot'],description:'credit si dette dès la sortie, depot si dette à la revente. Ne pas deviner.'},
      cartons:{type:'integer' as const},prix:{type:'integer' as const,description:'FCFA par carton'},
      versement:{type:'integer' as const,description:'Somme versée sur cette vente, hors avance au compte. Jamais un chèque en attente.'},
      produit:{type:'string' as const,description:'Omettre si inconnu'},site:{type:'string' as const,description:'Omettre si non cité. Aucun dépôt par défaut.'}},required:['reprendre']},
};
export async function liveRead(name:string,args:unknown,read:Read,memory?:Memory){
  const invalid='Demande non prise en charge. Précise le rapport ou la référence.';
  if(!args||typeof args!=='object')return invalid;
  if(name===dealTool.name){
    try{return await offer(args as Record<string,unknown>,read,memory);}
    catch{return 'Simulation indisponible, aucun chiffre à proposer.';}
  }
  if(name!==liveTool.name)return invalid;
  const {rapport,reference,hier}=args as Record<string,unknown>;
  const ref=typeof reference==='string'?reference.trim():'';
  if(ref.length>90|| (hier!==undefined&&typeof hier!=='boolean')||
    (hier&&rapport!=='caisse'&&rapport!=='depot'))return invalid;
  try{
    switch(rapport){
      case 'direction':return await direction(read);
      case 'simulation':return await offer(args as Record<string,unknown>,read,memory);
      case 'acheteurs':return await commercialReply({kind:'buyers',product:String((args as Record<string,unknown>).produit||ref).slice(0,90)},read);
      case 'marges':case 'reassort':case 'exposition':return await runAgents(rapport==='marges'?'margins':rapport==='reassort'?'reorder':'capital',read);
      case 'priorites':return [await briefing(read)].flat().join(' ');
      case 'caisse':case 'depot':return await shiftReply({focus:rapport,yesterday:hier===true},read);
      case 'commerciaux':return await commercialReply({kind:'brief'},read);
      case 'audit':return await audit(read);
      case 'compte':{
        const q=ref&&salesQuestion('Compte commercial '+ref);
        return q&&q.kind==='account'?(await commercialReply(q,read))+'\nCe relevé seul ne permet aucune décision de sortie. Si offre en cours, appeler simuler_sortie avant de répondre.':invalid;
      }
      case 'conteneur':return ref?await operationReply({container:ref.toUpperCase()},read):invalid;
      case 'lot':return ref?await internalReply({field:'LOT',ref:ref.toUpperCase()},read):invalid;
      default:return invalid;
    }
  }catch{return 'Données indisponibles. Aucun résultat vérifié.';}
}
