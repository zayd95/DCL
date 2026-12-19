export type Client = {name:string; phone?:string; address?:string};
export type Sale = {client:string; product:string; unit:string; qty:number; price:number};
export type Bill = Sale & {number:string; buyer:Client; total:number; date:string};
type Pending = {id:number; sale:Sale; buyer:Client; create:boolean; before:number};
export type BillingTurn = {text:string; action?:Pending; bill?:Bill};
export const trialExample = 'Facture 100 cartons de viande hachée à Babacar au prix habituel';
export const trialNumber = 'DEMO-2026-00012';
const items = [
  {name:'Viande hachée',code:'DEMO-HACHE',unit:'cartons',price:22000,stock:180},
  {name:'Contreplaqué blanc 18 mm',code:'DEMO-BLANC',unit:'feuilles',price:21000,stock:40},
];
const normalize = (s:string) => s.normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
export const amount = (n:number) => new Intl.NumberFormat('fr-FR').format(n)+' FCFA';

export function createInvoiceTrial(){
  const known:Client={name:'Atelier Démo',phone:'+221 77 000 00 00'};
  const key=(s:string)=>normalize(s).replace(/\s+/g,' ');
  const clients=new Map<string,Client>([[key(known.name),known]]);
  const stock = new Map(items.map(x=>[x.code,x.stock]));
  const bills = new Map<string,Bill>([[trialNumber,{
    number:trialNumber,buyer:known,client:known.name,qty:5,price:21000,product:'DEMO-BLANC',unit:'feuilles',total:105000,date:'19/12/2026',
  }]]);
  const sameSale=(s:Sale)=>[...bills.values()].find(b=>key(b.client)===key(s.client)&&b.product===s.product&&b.qty===s.qty&&b.price===s.price);
  let last:string|undefined, missing:Sale|undefined, pending:Pending|undefined, seq=0;
  const present=(bill:Bill, text:string):BillingTurn=>{last=bill.number;return {text,bill};};
  const item=(code:string)=>items.find(x=>x.code===code)!;
  function quote(sale:Sale,buyer:Client,create:boolean):BillingTurn{
    const previous=sameSale(sale);
    if(previous)return present(previous,'Cette facture existe déjà. Je te remets le PDF.');
    const before=stock.get(sale.product)!;
    if(sale.qty>before)return {text:`Stock insuffisant à FOIRE : ${before} ${sale.unit} disponibles. Aucune facture émise.`};
    pending={id:++seq,sale,buyer,create,before};
    return {text:'Voici le récap avant émission.',action:pending};
  }
  const turn=(text:string):BillingTurn=>{
    const clean=text.trim().replace(/[!?]+$/,'').trim();
    const n=normalize(clean);
    const number=n.match(/\b(?:demo|fac)-\d{4}-\d{5,}\b/i)?.[0]?.toUpperCase();
    if(number || /\b(pdf|imprime[rz]?|telecharge[rz]?)\b/.test(n)){
      const b=bills.get(number??last??'');
      return b?present(b,`Voici le PDF de la facture ${b.number}.`):{text:"Je ne retrouve pas cette facture dans l’essai. Donne-moi son numéro, par exemple DEMO-2026-00012."};
    }
    if (/^(?:facture|facturer|fais (?:une|la) facture(?: de)?|vends|crée une facture(?: de)?)\s+/i.test(clean)){
      missing=undefined; pending=undefined;
      const m=clean.match(/^(?:facture(?:r)?|fais (?:une|la) facture(?: de)?|crée une facture(?: de)?|vends)\s+(\d+)\s+(cartons?|feuilles?)\s+(?:de\s+)?(.+?)\s+(?:à|pour)\s+(.+?)(?:\s+au prix (?:habituel|par défaut)|\s+(?:à|au prix de)\s+([\d\s\u202f]+)(?:\s*(?:f\s*cfa|cfa|f)(?:\s*(?:l['’]unité|le carton|la feuille))?)?)?\.?$/i);
      if(!m)return {text:`Il me faut la quantité, le produit et le client. Essaie : « ${trialExample} ».`};
      const p=items.find(x=>[key(x.code),key(x.name),'contreplaque blanc','blanc 18 mm'].filter(a=>x.unit==='feuilles'||!a.includes('blanc')).includes(key(m[3])));
      if(!p)return {text:'Ce produit n’est pas dans l’essai. Essaie « viande hachée » ou « contreplaqué blanc 18 mm ».'};
      const qty=Number(m[1]); const price=m[5]?Number(m[5].replace(/\s/g,'')):p.price;
      if(!Number.isSafeInteger(qty)||qty<1||!Number.isSafeInteger(price)||price<1||!Number.isSafeInteger(qty*price))return {text:'Donne-moi une quantité et un prix valides.'};
      if(!p.unit.startsWith(key(m[2]).replace(/s$/,'')))return {text:`Pour ce produit, l’unité est « ${p.unit} ».`};
      const s:Sale={client:m[4].trim(),qty,price,product:p.code,unit:p.unit};
      const exact=clients.get(key(s.client));
      if(exact)return quote(s,exact,false);
      missing=s;
      return {text:`« ${s.client} » n’est pas dans les clients. Tu veux l’enregistrer ? Donne-moi son téléphone et, si tu l’as, son adresse de facturation. Exemple : « Oui, 77 123 45 67, adresse : Dakar ». Tu peux aussi répondre « oui, sans coordonnées ».`};
    }
    if(/^annule(?:r)?[.!]?$/.test(n)){missing=undefined;pending=undefined;return {text:'Annulé. Rien n’a été enregistré.'};}
    if(missing){
      if(/^(?:non|ne le cree pas)\b/.test(n)){missing=undefined;return {text:'D’accord, je ne crée rien. La facture n’a pas été émise.'};}
      const phone=clean.match(/(?:\+221[\s.-]*)?\b\d(?:[\s.-]*\d){8}\b/)?.[0];
      const address=clean.match(/\badresse\s*:\s*(.{2,160})$/i)?.[1];
      if(!phone&&!address&&!/\bsans (?:coordonnees|telephone)\b/.test(n)){
        return {text:'Quel est son numéro de téléphone ? Si tu ne l’as pas, réponds « oui, sans coordonnées ».'};
      }
      const s=missing;missing=undefined;
      return quote(s,{name:s.client,phone,address},true);
    }
    if(pending){
      const q=n.match(/^(?:mets|met|change (?:la )?quantite (?:a|en)|plutot)\s+(\d+)(?:\s+(?:cartons?|feuilles?))?\.?$/);
      if(q && Number.isSafeInteger(Number(q[1]))&&Number(q[1])>0&&Number.isSafeInteger(Number(q[1])*pending.sale.price)){
        const p=pending; pending=undefined;return quote({...p.sale,qty:Number(q[1])},p.buyer,p.create);
      }
      return {text:'Le récap est prêt. Appuie sur « Émettre » ou indique une correction, par exemple « mets 4 feuilles ».'};
    }
    return {text:`Cet essai couvre les factures. Tu peux dire « ${trialExample} » ou « PDF DEMO-2026-00012 ».`};
  };
  return {turn,currentQuote:()=>pending?.id,label:(code:string)=>item(code).name,resetChat:()=>{last=undefined;missing=undefined;pending=undefined;},decide(id:number,approve:boolean):BillingTurn{
    if(!pending||pending.id!==id)return {text:'Ce récap a changé. Utilise le dernier.'};
    const {sale,buyer,create,before}=pending; pending=undefined;
    if(!approve)return {text:'Annulé. Rien n’a été enregistré.'};
    if(stock.get(sale.product)!==before)return {text:'Le stock a changé. Il faut un nouveau récap.'};
    const existing=sameSale(sale);if(existing)return present(existing,'Cette facture existe déjà. Voici le PDF.');
    const bill:Bill={...sale,buyer,number:`DEMO-2026-${String(12+bills.size).padStart(5,'0')}`,total:sale.qty*sale.price,date:new Intl.DateTimeFormat('fr-FR',{timeZone:'Africa/Dakar'}).format(new Date())};
    if(create)clients.set(key(buyer.name),buyer);
    stock.set(sale.product,before-sale.qty); bills.set(bill.number,bill);
    return present(bill,`Facture ${bill.number} émise dans l’essai.`);
  }};
}
