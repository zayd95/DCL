import { reminderDraft } from './reminder';
import type { Meaning } from './meaning';
import { grounded } from './meaning';
import { norm } from './work';
import type { supabase } from '../supabase';

// Narrow subset of bcd164c4. Only the model's choice of reads crosses the
// network. The resolved identity and the results stay in the private turn.
export type ClientSubject = { id: string; name: string };
// Skip only completed general exchanges. A different tool, error, or
// ambiguous client selection ends continuity. No balance is cached.
export function recentClient(turns: readonly {
  role?: string; clientSubject?: ClientSubject; discussion?: unknown; sources?: unknown[];
}[]) {
  let skipped = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    if (turn.role === 'user') continue;
    if (turn.clientSubject) return turn.clientSubject;
    if (!turn.discussion || turn.sources?.length || ++skipped > 3) return;
  }
}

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

export async function clientRead(text:string,meaning:Meaning,previous:ClientSubject|undefined,read:ReadRows,permitted:boolean,english=false){
  if(!permitted)return {text:'Consultation réservée à la direction.'};
  const ask={text:'De quel client direct s’agit-il ?'};
  const projection = meaning.action === 'client_projection';
  const reminder=meaning.action==='client_reminder'||meaning.action==='client_reminder_follow';
  const follow=meaning.action==='client_reminder_follow'||(projection && !meaning.fields.some(f=>f.key==='person')) || meaning.action==='client_follow'||meaning.action==='client_payment_follow';
  const paymentOnly=meaning.action==='client_payment_read'||meaning.action==='client_payment_follow';
  if(!reminder && !projection && !follow && meaning.action!=='client_read' && meaning.action!=='client_payment_read')return ask;
  // A router can include a trailing qualifier in the cited amount. Only
  // shorten a verbatim quote, then apply the usual numeric boundary checks.
  const patch=grounded(text, projection ? {...meaning,fields:meaning.fields.map(f=>
    f.key==='amount' && text.includes(f.quote)
      ? {...f,quote:f.quote.replace(/\s+(seulement|uniquement|only)$/i,'')}
      : f)} : meaning);
  if (projection) {
    if (!patch?.amount || Number(patch.amount) <= 0 ||
        meaning.fields.some(f => f.key !== 'person' && f.key !== 'amount'))
      return {text:'Quel montant unique veux-tu simuler ?'};
  } else if (!patch || meaning.fields.some(f => f.key !== 'person')) return ask;
  if (follow ? (!previous || patch.person) : !patch.person) return ask;
  try{
    const rows=follow ? await read('clients','id,name',{id:previous!.id},1)
      :(await read('clients','id,name',{},500)).filter(c=>norm(String(c.name))===norm(patch.person!));
    if(rows.length!==1)return {text:rows.length?'Plusieurs clients portent ce nom. Vérifie leur fiche dans Créances.':'Je ne retrouve pas ce client direct. Quel est son nom exact ?'};
    const clientSubject={id:String(rows[0].id),name:String(rows[0].name)};
    const filter={client_id:clientSubject.id};
    if(reminder){
      const account=await read('v_client_balances','balance_xof,overdue_xof',filter,1);
      if(account.length!==1)return {text:'Solde indisponible. Aucune relance préparée.'};
      return {clientSubject,...reminderDraft(clientSubject.name,account[0].balance_xof,account[0].overdue_xof,english)};
    }
    const parts=['**'+clientSubject.name+'**'];
    if(!paymentOnly){
      const balances=await read('v_client_balances','balance_xof',filter,1);
      if (projection) {
        if (balances.length !== 1) return {text:'Solde indisponible. Je ne peux pas vérifier la simulation.'};
        const due = balances[0].balance_xof;
        const amount = Number(patch.amount);
        const difference = Number(due) - amount;
        const outcome = difference < 0
          ? 'Le versement dépasserait le solde de ' + money(-difference) + '.'
          : 'Il resterait ' + money(difference) + ' à payer.';
        return {clientSubject, text:'**' + clientSubject.name + '** · Simulation\n' +
          outcome + '\nDepotek · Créances · solde actuel ' + money(due) +
          '\nVersement envisagé ' + money(amount) + ' · aucun encaissement enregistré.'};
      }
      parts.push('Créances · '+(balances.length?'reste dû '+money(balances[0].balance_xof):'solde indisponible'));
    }
    const ids=(await read('invoices','id',filter,40)).map(i=>String(i.id));
    if(!paymentOnly)parts.push('Opérations · sorties de stock liées aux factures\n'+await exits(ids,read));
    parts.push('Créances · '+await lastPayment(ids,read));
    return {clientSubject,text:'Depotek · '+parts.join('\n\n')};
  }catch{return {text:'Lecture du dossier incomplète. Vérifie les registres dans Créances et Opérations.'};}
}
