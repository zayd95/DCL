import {supabase} from '../supabase';

export function pdfRequest(text:string) {
  const refs=text.toUpperCase().match(/\bFAC-\d{4}-\d{5}\b/g);
  if (!/\bpdf\b/i.test(text) || !refs?.length) return;
  return refs.length===1 ? refs[0] : null;
}

// Reads only. Never invoke a sale or infer the issuer from a payer or current settings.
export async function registeredInvoice(number:string) {
  const {data:inv,error}=await supabase.from('invoices')
    .select('id,number,total_xof,issue_date,status').eq('number',number).single();
  if(error||!inv||inv.status==='annulee') throw Error('Facture absente, annulée ou inaccessible.');
  const [identity,items]=await Promise.all([
    supabase.from('invoice_print_identity').select('issuer,customer,logo_png').eq('invoice_id',inv.id).single(),
    supabase.from('invoice_lines').select('description,qty,unit_price_xof,line_total_xof',{count:'exact'}).eq('invoice_id',inv.id)
  ]);
  const info=identity.data;
  if(identity.error||!info?.issuer||!info.customer||!info.logo_png?.startsWith('data:image/png;base64,'))
    throw Error('Émetteur ou logo non vérifié pour cette facture. Aucun PDF émis.');
  const lines=items.data;
  if(items.error||!lines?.length||items.count!==lines.length||!Number.isSafeInteger(Number(inv.total_xof))||
    lines.reduce((sum,line)=>sum+Number(line.line_total_xof),0)!==Number(inv.total_xof))
    throw Error('Lignes incomplètes ou total incohérent. Aucun PDF émis.');
  const date=new Date(inv.issue_date).toISOString().slice(0,10);
  const {jsPDF}=await import('jspdf');
  const pdf=new jsPDF();
  function header(){
    pdf.addImage(info.logo_png,'PNG',16,13,17,17);
    pdf.setFontSize(14);
    pdf.text(pdf.splitTextToSize(info.issuer,146),39,20);
    pdf.setFontSize(11);
    pdf.text('Facture '+inv.number+'   /   '+date,16,40);
    pdf.text(pdf.splitTextToSize('Client : '+info.customer,176),16,50);
    if(__RECEPTION_PREVIEW__)pdf.text('TEST FICTIF - SANS VALEUR COMPTABLE',16,282);
  }
  header();
  let y=72;
  for(const item of lines){
    const desc=pdf.splitTextToSize(String(item.description),106);
    if(desc.length>30)throw Error('Désignation trop longue pour le PDF.');
    if(y+desc.length*6>255){pdf.addPage();header();y=72;}
    pdf.text(desc,16,y);
    pdf.text(Number(item.qty).toLocaleString('fr-FR',{maximumFractionDigits:3}).replaceAll(' ',' ')+' x '+item.unit_price_xof+' = '+item.line_total_xof,194,y,{align:'right'});
    y+=desc.length*6+5;
  }
  pdf.setFontSize(13);
  pdf.text('Total : '+inv.total_xof+' FCFA',194,y+4,{align:'right'});
  return pdf.output('blob');
}
