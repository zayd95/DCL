import {numbers} from './spokenNumbers';
import {summary,type Snapshot} from '../screens/repLedger';
import {fmt} from '../pilot/decisions';
import {runAgents} from './agents';
import {briefing} from './oury';
import {shiftReply} from './shift';
import {commercialReply} from '../pilot/commercial';

export type Read=<T>(name:string,args:Record<string,unknown>)=>Promise<T>;
export type Deal={accountId?:string;name:string;qty:number;price:number;upfront:number;mode:'credit'|'depot';product?:string;site?:string};
const clean=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const count=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export function simulate(d:Deal,book:Snapshot,today=new Date().toISOString().slice(0,10)){
  const {qty,price,upfront,name,mode}=d;
  const total=qty*price;
  if(![qty,price,total,upfront].every(count)||!total||qty>2147483647||upfront>total||!clean(name))
    return 'Vérifie le nom, la quantité, le prix par carton et le versement. Sépare les avances supplémentaires.';
  if(mode==='depot'&&upfront)return 'Le versement est-il une avance sur le compte ou le règlement de cartons déjà revendus ?';
  const matches=book.accounts.filter(a=>clean(a.name)===clean(name));
  const line=qty+' × '+fmt(price)+' = '+fmt(total);
  if(matches.length!==1){
    const possible=book.accounts.filter(a=>clean(a.name).split(' ').includes(clean(name)));
    return 'Simulation hors compte · '+line+'. '+(mode==='credit'?'Reste sur cette vente seule après versement confirmé : '+fmt(total-upfront)+'. ':'Dépôt-vente, aucune dette nouvelle avant revente. ')+
      'Compte introuvable ou ambigu. Confirme le nom complet'+(possible.length?' ('+possible.slice(0,3).map(a=>a.name).join(', ')+')':'')+'.';
  }
  const s=summary(matches[0],book.events,today);
  const net=mode==='credit'?total-upfront:0;
  const debt=s.balance+net, entrusted=s.value+(mode==='depot'?total:0);
  const exposure=debt+entrusted;
  if(![debt,entrusted,exposure,s.balance,s.value,s.late,s.ceiling,exposure-s.ceiling,total-s.balance].every(Number.isSafeInteger))
    return 'Chiffres à vérifier dans le compte. Simulation suspendue.';
  const cheque=s.entries.some(e=>e.method==='cheque');
  const out=[s.name+' · '+line+' · '+(mode==='credit'?'vente à crédit':'dépôt-vente, dette à la revente'),
    'Avant · '+fmt(Math.abs(s.balance))+(s.balance<0?' d’avance':' dus')+(s.late?' dont '+fmt(s.late)+' en retard':'')+'.',
    'Après · '+fmt(Math.abs(debt))+(debt<0?' d’avance':' dus')+' et '+fmt(entrusted)+' de marchandise confiée. Exposition nette '+fmt(Math.max(0,exposure))+'.'];
  if(upfront)out.push('Sous réserve de réception des '+fmt(upfront)+' proposés.');
  if(cheque)out.push('Chèque au journal. Vérifier la compensation avant de compter sur ce solde.');
  if(s.check)out.push(s.check+' cartons déjà confiés à justifier avant toute nouvelle sortie.');
  if(s.ceiling>0){
    const excess=Math.max(0,exposure-s.ceiling);
    out.push('Plafond '+fmt(s.ceiling)+(excess?' dépassé de '+fmt(excess):' respecté dans ce scénario')+'.');
    if(excess && s.room!==null && s.room>=0 && !s.check && !cheque && s.balance<=0){
      const max=Math.floor((s.room+upfront)/price);
      if(mode==='credit')out.unshift('Plafond dépassé. Pour garder les '+qty+' cartons, demander '+fmt(upfront+excess)+' au total, soit '+fmt(excess)+' de plus.');
      if(max>0 && max*price>=upfront)out.unshift('Avec '+fmt(upfront)+' de versement, maximum '+max+' cartons sous le plafond.');
    }
  }else out.push('Aucun plafond renseigné. Limite de crédit à décider par la direction.');
  if(mode==='credit'){
    const covered=Math.min(qty,Math.floor((Math.max(0,-s.balance)+upfront)/price));
    if(s.balance>0&&net>0)out.unshift('Conseil · suspendre le nouveau crédit et régulariser les '+fmt(s.balance)+' déjà dus.');
    if(!cheque&&!s.check&&covered<qty&&s.balance<=0&&(!s.ceiling||exposure<=s.ceiling))
      out.push('Sans augmenter la dette et après confirmation du versement, '+covered+' cartons couverts. Pour les '+qty+', complément de '+fmt(total-upfront-Math.max(0,-s.balance))+' hors ancienne dette.');
  }else if(s.balance>0)out.unshift('Conseil · vérifier la dette existante avant de confier davantage de stock.');
  if(d.product&&clean(d.product)){
    const tokens=clean(d.product).split(' ');
    const rows=book.stock.filter(r=>{
      const [product,,,site]=r.label.split(' · ');
      return tokens.every(w=>clean(product).split(' ').includes(w))&&(!d.site||clean(site||'')===clean(d.site));
    });
    const labels=new Set(rows.map(r=>clean(r.label.split(' · ')[0])));
    if(labels.size===1){
      const available=rows.reduce((n,r)=>n+r.qty,0);
      out.push('Stock affiché · '+rows[0].label.split(' · ')[0]+' · '+(d.site||'tous dépôts')+' · '+available+' cartons'+(available<qty?', il manque '+(qty-available):'')+'. Vérifier lots et DLC.');
    }else out.push(labels.size?'Plusieurs produits possibles, préciser la référence.':'Stock non vérifié. Confirmer produit et code du dépôt.');
  }else out.push('Stock non vérifié sans référence produit.');
  return out.join('\n')+'\nSimulation uniquement. Validation de la direction requise.';
}

// One consistent snapshot per question, including when several reports depend on it.
export function perQuestion(read:Read):Read{
  const pending=new Map<string,Promise<unknown>>();
  return <T>(name:string,args:Record<string,unknown>)=>{
    const key=name+JSON.stringify(args);
    if(!pending.has(key))pending.set(key,Promise.resolve().then(()=>read(name,args)));
    return pending.get(key) as Promise<T>;
  };
}
export async function direction(read:Read){
  const once=perQuestion(read);
  const parts=await Promise.allSettled([briefing(once),commercialReply({kind:'brief'},once),
    shiftReply({focus:'caisse',yesterday:false},once),runAgents('all',once)]);
  return parts.map((r,i)=>['Lots','Recouvrement','Encaissements','Opportunités'][i]+' · '+
    (r.status==='fulfilled'?[r.value].flat().join(' ').slice(0,2200):'Indisponible, ne pas supposer zéro.')).join('\n');
}

// Cache only scenario inputs for the caller’s selected storage and lifetime. Never cache account balances, audio or reports.
export function scenarioMemory(id:string,storage:()=>Pick<Storage,'getItem'|'setItem'|'removeItem'>=()=>sessionStorage,lifetime=30*60000){
  const key='oury.scenario.'+id;
  let latest:{deal:Deal;until:number}|undefined;
  function clear(){latest=undefined;try{storage().removeItem(key);}catch{/* private mode */}}
  function get():Deal|undefined{
    try{latest??=JSON.parse(storage().getItem(key)||'null');}catch{return undefined;}
    if(!latest||!Number.isFinite(latest.until)||latest.until<=Date.now()){clear();return;}
    return latest.deal;
  }
  function save(deal:Deal){
    latest={deal,until:Date.now()+lifetime};
    try{storage().setItem(key,JSON.stringify(latest));}catch{/* in memory only */}
  }
  return {get,save,clear};
}
export type Memory=ReturnType<typeof scenarioMemory>;
export async function offer(args:Record<string,unknown>,read:Read,memory?:Memory){
  if(args.reprendre!==true)memory?.clear();
  const previous=args.reprendre===true?memory?.get():undefined;
  if(args.reprendre===true&&!previous)return 'Aucune simulation récente sur cet appareil. Précise le commercial, la quantité et le prix.';
  const name=args.reference??previous?.name;
  if(typeof name!=='string'||!clean(name)||name.length>90)return 'Quel commercial exactement ?';
  if(previous&&clean(name)!==clean(previous.name)){
    memory?.clear();
    return 'Autre commercial. Redonne ses conditions pour éviter de mélanger deux dossiers.';
  }
  const qty=args.cartons??previous?.qty,price=args.prix??previous?.price;
  const mode=args.mode??previous?.mode,upfront=args.versement??previous?.upfront??0;
  if(mode!=='credit'&&mode!=='depot')return 'Doit-il payer dès la sortie ou seulement après revente ?';
  if(typeof qty!=='number'||typeof price!=='number'||typeof upfront!=='number'||![qty,price,upfront,qty*price].every(count)||!qty||!price||upfront>qty*price||qty>2147483647)
    return 'Vérifie les cartons, le prix unitaire et le versement en francs CFA.';
  if(previous&&args.produit&&typeof args.produit==='string'&&previous.product&&clean(args.produit)!==clean(previous.product)&&args.prix===undefined)
    return 'Le produit change. Quel prix faut-il retenir pour ce carton ?';
  const placeholder=(v:unknown)=>typeof v==='string'&&/^(?:non (?:specifie|precise|renseigne)|inconnu|aucun|n a|unknown|unspecified)$/.test(clean(v));
  const product=placeholder(args.produit)?undefined:args.produit??previous?.product;
  const site=product&&!placeholder(args.site)?args.site??previous?.site:undefined;
  if([product,site].some(x=>x!==undefined&&(typeof x!=='string'||x.length>90)))return 'Précise le produit et le dépôt.';
  const deal:Deal={name,qty,price,mode,upfront,product:product as string|undefined,site:site as string|undefined};
  const book=await read<Snapshot>('rep_snapshot',{});
  const matched=book.accounts.filter(a=>clean(a.name)===clean(name));
  if(previous&&(matched.length!==1||matched[0].id!==previous.accountId)){
    memory?.clear();
    return 'Le compte ne correspond plus à la simulation précédente. Vérifie son identité.';
  }
  const result=simulate(deal,book);
  if(!(mode==='depot'&&upfront)&&matched.length===1)memory?.save({...deal,accountId:matched[0].id});
  return result;
}

export function revision(text:string,memory:Memory){
  if(!memory.get()||/\d[.,]\d|[-−+]\s*\d/.test(text))return;
  const q=numbers(clean(text)).replace(/^(?:non |corrige |en fait |finalement |plutot )+/, '').replace(/^(?:le )?prix (?:est )?/, 'a ').replace(/^(?:le )?versement /,'verse ').replace('s il ','si il ').replace('s elle ','si elle ');
  if(/^(?:reprends|recommence|rappelle moi) (?:la |ma |notre )?(?:derniere )?simulation$/.test(q))return {reprendre:true};
  const match=q.match(/^(?:et |plutot |finalement )?(?:si |pour )?(?:(?:il|elle) )?(verse|paie|paye|a)? ?(\d{1,3}(?: \d{3})+|\d+)(?: (cartons?|f|fcfa|francs cfa))?$/);
  if(!match)return;
  const n=Number(match[2].replaceAll(' ',''));
  if(!match[1]&&match[3]?.startsWith('carton'))return {reprendre:true,cartons:n};
  if(match[1]&&!match[3]?.startsWith('carton'))return match[1]==='a'?{reprendre:true,prix:n}:{reprendre:true,versement:n};
}
