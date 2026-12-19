import { liveRead, liveTool } from './liveTools';

export type Route =
  | { kind: 'lot' | 'conteneur'; reference: string }
  | { kind: 'caisse' | 'depot'; yesterday: boolean }
  | { kind: 'priorites' };
export type Turn = { route: Route } | { clarify: string };
export type Memory = { last: Route | null; containers: string[] };
export const emptyConversation = (): Memory => ({ last: null, containers: [] });

const clean = (line: string) => line.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[’']/g,' ').replace(/\s+/g,' ').trim();
const containerPattern = /\b[A-Z]{4}\s?\d{7}\b/g;
export const containerIds = (line: string) => [...new Set((line.toUpperCase().match(containerPattern) ?? []).map(s => s.replace(/\s/g,'')))];
const questions = /^\s*(?:stp[, ]+|s il te plait[, ]+)?(?:ou(?:\s|$)|combien\b|quel(?:s|le|les)?\b|qui\b|qu est ce\b|est ce\b|comment\b|peux tu (?:voir|verifier|chercher|me dire|me montrer)|verifie\b|controle\b|montre\b|dis moi\b|fais moi le point\b|on en est ou\b|j aimerais savoir\b|je veux savoir\b|tu peux (?:me dire|me montrer|verifier)\b|et (?:pour|sur|le|la|l |hier|aujourd hui)\b)/;
const writes = /(?:^|\b)(?:facture(?:r)?|vends|vend(?:re|u)|enregistr(?:e|er)|confirm(?:e|er)|valid(?:e|er)|cre(?:e|er)|envoi(?:e|er)|ajout(?:e|er)|pai(?:e|er)|encaiss(?:e|er)|transfer(?:e|er)|annul(?:e|er)|modifi(?:e|er)|supprim(?:e|er)|prepare(?:r)?)\b/;
const dangerousQuestions = /(?:^|\b)(?:peux[- ]tu|tu peux|est[- ]ce que tu peux|pourrais[- ]tu) (?:me )?(?:s il te plait )?(?:creer|facturer|vendre|enregistrer|confirmer|valider|envoyer|ajouter|payer|encaisser|transferer|annuler|modifier|supprimer|preparer)\b/;
export function safeReadQuestion(line: string) {
  const q=clean(line).replace(/-/g,' ');
  if (/\b(?:a paye|a verse|j ai vendu|on a vendu|vient de payer)\b/.test(q) || dangerousQuestions.test(q)) return false;
  if (!questions.test(q)) return false;
  // A mention of a noun (la facture) is not itself an action. Only pass text for this read-only router.
  return true;
}

export function focusedTurn(text: string, memory: Memory): Turn | null {
  const q=clean(text).replace(/[-–]/g,' ');
  const ids=containerIds(text);
  const definitelyRead=safeReadQuestion(text);
  if (ids.length&&definitelyRead&&/(conteneur|arriv|recu|sorti|bilan|point|port|depot|cartons?)/.test(q)) {
    if(ids.length>1) return { clarify:'Je les garde séparés. Dis-moi par quel conteneur tu veux commencer.' };
    return { route:{kind:'conteneur',reference:ids[0]} };
  }
  const lot=text.match(/\b(?:lot|référence de lot)\s+([A-Z0-9][A-Z0-9./_-]{1,62})(?=\s|[?.,!]|$)/i)?.[1];
  if (definitelyRead&&lot&&/[0-9-]/.test(lot)&&!writes.test(q.replace(/\bfacture\b/g,'')))
    return { route:{kind:'lot',reference:lot.replace(/[.]+$/, '').toUpperCase()} };
  const ordinal=q.match(/^(?:et )?(?:pour )?le (premier|deuxieme|second)(?: conteneur)?\s*[?!.]*$/);
  if(ordinal && memory.containers.length===2) return {route:{kind:'conteneur',reference:memory.containers[ordinal[1]==='premier'?0:1]}};
  if (/^(?:et )?(?:pour )?l autre(?: conteneur)?\s*[?!.]*$/.test(q)) {
    if(memory.last?.kind!=='conteneur') return {clarify:'Tu parles de quel conteneur ? Donne-moi son numéro.'};
    const others=memory.containers.filter(id=>id!==('reference' in memory.last! ? memory.last!.reference : ''));
    if(others.length!==1) return {clarify:'Je n’ai pas un seul autre conteneur identifié. Donne-moi son numéro pour éviter de les mélanger.'};
    return {route:{kind:'conteneur',reference:others[0]}};
  }
  if (/^(?:et )?(?:pour )?(?:hier|aujourd hui)\s*[?!.]*$/.test(q)&&memory.last&&(memory.last.kind==='caisse'||memory.last.kind==='depot'))
    return {route:{kind:memory.last.kind,yesterday:q.includes('hier')}};
  if (/^(?:(?:et )?(?:ou est (?:il|elle)|il est ou|combien (?:il en reste|il en reste en stock|de cartons restent)|tu peux repeter)|et son stock|alors (?:quel solde|combien|ou ca en est))\s*[?!.]*$/.test(q)
     &&memory.last&&(memory.last.kind==='lot'||memory.last.kind==='conteneur')) return {route:memory.last};
  return null;
}

export function recordConversation(text:string,memory:Memory,turn:Turn) {
  const ids=containerIds(text);
  return {
    last:'route' in turn ? turn.route : ids.length ? memory.last : null,
    containers:ids.length>1 ? ids.slice(0,2) : [...new Set([...memory.containers,...ids])].slice(-2),
  };
}

export function coerceRoute(input: unknown, text: string, last: Route|null): Turn|null {
  if(!safeReadQuestion(text)||!input||typeof input!=='object')return null;
  const x=input as Record<string, unknown>;
  if(x.kind==='caisse'||x.kind==='depot'){
    if(!new RegExp(x.kind==='caisse'?'caisse|especes|encaiss|versements|xaalis':'depot|transfert|stocks?|mouvement|pertes').test(clean(text)))return null;
    return {route:{kind:x.kind,yesterday:/\bhier\b/.test(clean(text))}};
  }
  if(x.kind==='priorites')return /point|priorit|urgent|commence|surveille/i.test(clean(text))?{route:{kind:'priorites'}}:null;
  if(x.kind!=='conteneur'&&x.kind!=='lot')return null;
  if(typeof x.reference!=='string')return null;
  const ref=x.reference.trim().toUpperCase().replace(/\s/g,'');
  if(!/^[A-Z0-9][A-Z0-9./_-]{1,62}$/.test(ref))return null;
  const explicit=x.kind==='conteneur'?containerIds(text).includes(ref):text.toUpperCase().split(/\s+/).some(part=>part.replace(/^[«"'(]+|[.,!?»"')]+$/g,'')===ref);
  const identified=explicit||(last?.kind===x.kind&&'reference' in last&&last.reference===ref&&/\b(ce|cet|le meme|il|lui|son|sa)\b/.test(clean(text)));
  return identified?{route:{kind:x.kind,reference:ref}}:null;
}

type Read = <T>(name:string,args:Record<string,unknown>)=>Promise<T>;
export type Location = { lot_id: string; depot_code: string; quantity: number|string; unit_type: string };
export async function replyForTurn(turn:Turn, read:Read, locations?:(ref:string)=>Promise<Location[]>) {
  if('clarify' in turn)return turn.clarify;
  const route=turn.route;
  const report=await liveRead(liveTool.name,{rapport:route.kind,...('reference' in route?{reference:route.reference}:{}),...('yesterday' in route?{hier:route.yesterday}:{})},read);
  if(route.kind==='conteneur'&&!/introuvable|indisponible/i.test(report))
    return report+'\n\nSource : lots et mouvements enregistrés dans DCL. La sortie du port n’est pas confirmée par ce rapport.';
  if(route.kind==='lot'&&/^\*\*Contrôle interne · (?:[2-9]|[1-9][0-9]+) lots\*\*/.test(report))
    return 'Ce numéro correspond à plusieurs lots. Précise le produit pour que je te donne le bon stock.';
  if(route.kind==='lot'&&!/aucun|indisponible/i.test(report.slice(0,35))) {
    let position='';
    if(locations){
      try {
        const rows=await locations(route.reference);
        if(new Set(rows.map(r=>r.lot_id)).size>1) return 'Ce numéro correspond à plusieurs lots en stock. Précise le produit avant que je te donne les quantités.';
        if(rows.length===31) position='\nDétail par dépôt trop long pour être vérifié ici.';
        else {
          const display = rows.flatMap(r=>Number.isFinite(Number(r.quantity)) && Number(r.quantity)>0
            ? [r.depot_code+' : '+new Intl.NumberFormat('fr-FR').format(Number(r.quantity))+' '+r.unit_type] : []);
          if(display.length)position='\nStock enregistré par dépôt : '+display.join(' ; ')+'.';
        }
      }catch{position='\nLe détail par dépôt est indisponible.';}
    }
    return report+position+'\n\nSource : registre des lots DCL.';
  }
  return report;
}
