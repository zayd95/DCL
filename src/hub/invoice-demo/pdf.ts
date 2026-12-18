import { sample, total, type Issued } from './model';

const cleanMoney = (x: number) => x.toLocaleString('fr-FR').replace(/[\u00a0\u202f]/g, ' ') + ' F CFA';
export async function invoiceFile(invoice: Issued) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', format: 'a4', unit: 'mm' });
  const blue = '#11376b', ink = '#12253c', muted = '#4a5c73';
  doc.setProperties({ title: 'Facture de démonstration ' + invoice.number, subject: 'Document fictif non valable' });
  doc.setFillColor(blue).roundedRect(19, 19, 14, 14, 3, 3, 'F');
  doc.setFillColor('#ffffff').triangle(22, 29, 26, 22, 30, 29, 'F');
  doc.setFont('helvetica', 'bold').setFontSize(19).setTextColor(ink).text(sample.company, 38, 26);
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(muted).text('Émetteur et logo fictifs', 38, 32);
  doc.setFont('helvetica', 'bold').setFontSize(12).setTextColor(blue).text('FACTURE', 191, 23, {align:'right'});
  doc.setFontSize(10).text(invoice.number, 191, 29, {align:'right'});
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(muted)
    .text(new Intl.DateTimeFormat('fr-FR', {dateStyle:'long',timeZone:'Africa/Dakar'}).format(new Date(invoice.issuedAt)),191,35,{align:'right'});
  doc.setFillColor('#edf3fb').roundedRect(19, 43, 172, 13, 2, 2, 'F');
  doc.setFont('helvetica', 'bold').setTextColor(blue).text('DÉMONSTRATION - DOCUMENT NON VALABLE', 25, 51);
  doc.setFont('helvetica', 'normal').setTextColor(muted).text('FACTURÉ À', 19, 70).text('DÉPÔT', 122, 70);
  doc.setFont('helvetica', 'bold').setFontSize(13).setTextColor(ink).text(sample.client, 19, 78).text('FOIRE (démo)',122,78);
  doc.setFillColor(blue).roundedRect(19, 93, 172, 12, 1, 1, 'F');
  doc.setFontSize(10).setTextColor('#ffffff').text('DÉSIGNATION', 24, 100.5).text('QTÉ', 113, 100.5, {align:'right'})
    .text('PRIX UNITAIRE',149,100.5,{align:'right'}).text('MONTANT',186,100.5,{align:'right'});
  doc.setFont('helvetica', 'normal').setTextColor(ink).setFontSize(11)
    .text(sample.product,24,117).text(String(invoice.quantity),113,117,{align:'right'})
    .text(cleanMoney(invoice.price),149,117,{align:'right'}).text(cleanMoney(total(invoice)),186,117,{align:'right'});
  doc.setDrawColor('#d9e3ef').line(19,125,191,125);
  doc.setFont('helvetica','bold').setFontSize(15).text('Total',113,143).text(cleanMoney(total(invoice)),186,143,{align:'right'});
  doc.setFont('helvetica','normal').setFontSize(11).setTextColor(muted)
    .text('Règlement enregistré : aucun',113,155)
    .text('Reste à payer',113,165).text(cleanMoney(total(invoice)),186,165,{align:'right'});
  doc.setDrawColor('#d9e3ef').line(19,269,191,269);
  doc.setFontSize(9).text('DCL / OURY - Exemple fictif. Aucun paiement demandé ou encaissé.',19,277);
  return new File([doc.output('blob')], invoice.number + '.pdf', { type: 'application/pdf' });
}
