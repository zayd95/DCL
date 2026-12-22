import type { Meaning } from './meaning';
import { grounded } from './meaning';
import { norm } from './work';
import type { supabase } from '../supabase';

// Narrow subset of bcd164c4. Only the model's choice of reads crosses the
// network. The resolved identity and the results stay in the private turn.
export type ClientSubject = { id: string; name: string };
type Row = Record<string, string | number>;
export type ReadRows = (table:string, columns:string, filters:Record<string,string|string[]>, max:number)=>Promise<Row[]>;

export function clientReader(db:typeof supabase):ReadRows {
  return async (table,columns,filters,max)=>{
    let query=db.from(table).select(columns,{count:'exact'});
    for(const [k,v] of Object.entries(filters)) {
      if(Array.isArray(v) && !v.length)return [];
      query=Array.isArray(v)?query.in(k,v):query.eq(k,v);
    }
    const {data,count,error}=await query.limit(max+1);
    if(error || !data || data.length>max || count!==data.length)throw Error('Lecture incomplète');
    return data as unknown as Row[];
  };
}
const money=(n:unknown)=>{
  if(n==null || !Number.isSafeInteger(Number(n)) || Number(n)<0)throw Error('Montant invalide');
  return Number(n).toLocaleString('fr-FR')+' F';
};
async function exits(ids:string[],read:ReadRows){
  const moves=await read('stock_movements','lot_id,qty',{invoice_id:ids,type:'exit'},100);
  if(!moves.length)return 'Aucune sortie liée aux factures.';
  const lots=await read('lots','id,product_id',{id:[...new Set(moves.map(m=>String(m.lot_id)))]},100);
  const products=await read('products','id,name,unit_type',{id:[...new Set(lots.map(l=>String(l.product_id)))]},100);
  const totals=new Map<Row,number>();
  for(const m of moves){
    const lot=lots.find(l=>l.id===m.lot_id);
    const p=products.find(p=>p.id===lot?.product_id);
    const qty=-Number(m.qty);
    if(!p || !p.unit_type || !Number.isFinite(qty) || qty<=0)throw Error('Sortie incomplète');
    totals.set(p,(totals.get(p)??0)+Math.round(qty*1000));
  }
  return [...totals].map(([p,n])=>p.name+' · '+(n/1000).toLocaleString('fr-FR')+' '+p.unit_type+(n>1000&&p.unit_type==='carton'?'s':'')).join('\n');
}
async function lastPayment(ids:string[],read:ReadRows){
  const rows=await read('payments','paid_at,amount_xof',{invoice_id:ids},100);
  if(!rows.length)return 'Aucun versement enregistré.';
  const time=(r:Row)=>Date.parse(String(r.paid_at));
  const latest=Math.max(...rows.map(time));
  const date=new Date(latest).toLocaleDateString('fr-FR',{timeZone:'Africa/Dakar'});
  const last=rows.filter(r=>time(r)===latest);
  if(!last.length)throw Error('Date invalide');
  if(last.length>1)return 'Plusieurs écritures simultanées le '+date+' · '+last.map(r=>money(r.amount_xof)).join(', ')+'. Versement unique à vérifier.';
  return 'Dernier versement le '+date+' · '+money(last[0].amount_xof);
}

export async function clientRead(text:string,meaning:Meaning,previous:ClientSubject|undefined,read:ReadRows,permitted:boolean){
  if(!permitted)return {text:'Consultation réservée à la direction.'};
  const ask={text:'De quel client direct s’agit-il ?'};
  const topics=meaning.fields.filter(f=>f.key==='topic');
  const scopes=topics[0]?.quote.split(',').map(s=>s.trim())??[];
  const fields=meaning.fields.filter(f=>f.key!=='topic');
  const patch=grounded(text,{...meaning,fields});
  if(topics.length!==1||topics[0].value!=='literal'||!scopes.length||
      scopes.some(s=>!['clients','deliveries','payments','same_subject'].includes(s))||
      fields.some(f=>f.key!=='person')||!patch)return ask;
  const follow=scopes.includes('same_subject');
  if(follow ? (!previous || fields.length) : !patch.person)return ask;
  try{
    const rows=follow ? await read('clients','id,name',{id:previous!.id},1)
      :(await read('clients','id,name',{},500)).filter(c=>norm(String(c.name))===norm(patch.person!));
    if(rows.length!==1)return {text:rows.length?'Plusieurs clients portent ce nom. Vérifie leur fiche dans Créances.':'Je ne retrouve pas ce client direct. Quel est son nom exact ?'};
    const clientSubject={id:String(rows[0].id),name:String(rows[0].name)};
    const filter={client_id:clientSubject.id};
    const parts=['**'+clientSubject.name+'**'];
    if(scopes.includes('clients')){
      const balances=await read('v_client_balances','balance_xof',filter,1);
      parts.push('Créances · '+(balances.length?'reste dû '+money(balances[0].balance_xof):'solde indisponible'));
    }
    if(scopes.includes('deliveries')||scopes.includes('payments')){
      const ids=(await read('invoices','id',filter,40)).map(i=>String(i.id));
      if(scopes.includes('deliveries'))parts.push('Opérations · sorties de stock liées aux factures\n'+await exits(ids,read));
      if(scopes.includes('payments'))parts.push('Créances · '+await lastPayment(ids,read));
    }
    if(parts.length===1)return ask;
    return {clientSubject,text:'Depotek · '+parts.join('\n\n')};
  }catch{return {text:'Lecture du dossier incomplète. Vérifie les registres dans Créances et Opérations.'};}
}
