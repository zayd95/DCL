import {z} from 'zod';
export const receiptSchema=z.object({
  container:z.string().max(32),bl:z.string().max(50),depot:z.enum(['','ALM2','FOIRE']),
  lines:z.array(z.object({
    product:z.enum(['','POU','BOE']),lot:z.string().max(64),
    expected:z.string().max(10),received:z.string().max(10),expiry:z.string().max(10)
  })).min(1).max(40)
});
export type Draft=z.infer<typeof receiptSchema>;
export type DraftLine=Draft['lines'][number];
export const emptyLine=():DraftLine=>({product:'',lot:'',expected:'',received:'',expiry:''});
export const blank=():Draft=>({container:'',bl:'',depot:'',lines:[emptyLine()]});
export function parseReceipt(raw:string,document=false):Draft{
 const t=raw.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
 const unique=(s:string,re:RegExp)=>{const matches=[...new Set(Array.from(s.matchAll(re),m=>m[1]))];return matches.length===1?matches[0]:''};
 const container=unique(t,/\b([A-Z]{4}\s?\d{7})\b/g).replace(/\s/g,'');
 const bl=unique(t,/\bB\/?L(?:\s+|:\s*)([A-Z0-9][A-Z0-9._/-]{2,49})/g);
 const f=/\bFOIRE\b/.test(t),a=/\b(?:ALMADIES?\s*(?:2|DEUX)|ALM2)\b/.test(t);
 const depot=f===a?'':f?'FOIRE':'ALM2';
 const rows=t.split(/\n+/).filter(s=>/\bLOT\s*[: ]/.test(s));
 if(rows.length>40)throw Error('Sépare le bon en groupes de 40 lots maximum.');
 const lines=(rows.length>1?rows:[t]).map((s):DraftLine=>{
   const p=/\b(POU|POULET)\b/.test(s),b=/\b(BOE|BOEUF|BŒUF)\b/.test(s);
   const date=unique(s,/\bDLC\s*:?\s*(\d{4}-\d\d-\d\d|\d\d\/\d\d\/\d{4})\b/g);
   const reversed=/(?<![\d.,]|\d\s)\b(\d+)\s+(?:CARTONS?\s+)?(PREVUS?|ATTENDUS?|ANNONCES?|COMPTES?|RECUS?|DECHARGES?)\b/g;
   const first=s.search(/\b(?:PREVUS?|ATTENDUS?|ANNONCES?|COMPTES?|RECUS?|DECHARGES?)\b/);
   const phrased=s.search(reversed)>=0&&s.search(reversed)<first?s.replace(reversed,' $2: $1, '):s;
   const expected=unique(phrased,/\b(?:PREVUS?|ATTENDUS?|ANNONCES?)\s*:?\s*(\d+)\b(?![.,]\d|\s+\d)/g);
   const explicit=unique(phrased,/\b(?:COMPTE[S]?|RECU[S]?|DECHARGES?)\s*:?\s*(\d+)\b(?![.,]\d|\s+\d)/g);
   const received=document?'':explicit||(!/COMPTES?|RECUS?|PREVUS?|ATTENDUS?|ANNONCES?|MANQU|ABIM|CASSE|AVARIE|PERDU|RETOUR/.test(s)?unique(s,/(?<![\d.,]|\d\s)\b(\d+)\s+CARTONS?\b/g):'');
   return {product:p===b?'':p?'POU':'BOE',lot:unique(s,/\bLOT\s*[: ]\s*([A-Z0-9][A-Z0-9._/-]*)/g),expected,received,
    expiry:date.includes('/')?date.split('/').reverse().join('-'):date};
 });
 if((t.match(/\bLOT\s*[: ]/g)||[]).length>lines.length)throw Error('Plusieurs lots détectés. Indique un lot par ligne.');
 return {container,bl,depot,lines};
}
export function checkDraft(d:Draft){
 if(!/^[A-Z]{4}\d{7}$/.test(d.container)||!d.depot||!/^[A-Z0-9][A-Z0-9/._-]{2,49}$/.test(d.bl))return null;
 const keys=new Set<string>();
 for(const l of d.lines){
  const key=l.product+'|'+l.lot.toUpperCase();
  if(!l.product||keys.has(key)||!/^[A-Z0-9][A-Z0-9/._-]{0,63}$/i.test(l.lot)||
    ![l.expected,l.received].every(v=>/^\d+$/.test(v)&&+v<=1000000)||+l.expected + +l.received===0)return null;
  keys.add(key);
  if(+l.received&&!l.expiry)return null;
  if(l.expiry&&(!/^\d{4}-\d\d-\d\d$/.test(l.expiry)||!Number.isFinite(Date.parse(l.expiry))||new Date(l.expiry).toISOString().slice(0,10)!==l.expiry))return null;
 }
 return {...d,lines:d.lines.map(l=>({...l,expected:+l.expected,received:+l.received,expiry:l.expiry||null}))};
}
