import { test } from 'node:test';
import assert from 'node:assert/strict';
import { begin, externalChange, find, fresh, issue, message, total } from '../src/hub/invoice-demo/model';
import { invoiceFile } from '../src/hub/invoice-demo/pdf';
const time = '2026-12-18T22:00:00.000Z';

test('one quote, editable by message, confirmation only by click', () => {
  const draft = message(fresh(),'Facture 5 feuilles de bois laminé à Moussa à 45 000 francs chacune');
  assert.equal(total(draft.draft!),225000);
  assert.equal(draft.stock,12);
  const revised = message(draft,'Mets 4 feuilles');
  assert.equal(total(revised.draft!),180000);
  assert.equal(revised.stock,12);
  assert.equal(message(revised,'oui je confirme').issued,null);
  assert.equal(message(revised,'émets la facture').issued,null);
  const invoice = issue(revised,time);
  assert.equal(invoice.issued?.quantity,4);
  assert.equal(invoice.stock,8);
  assert.equal(issue(invoice,time).stock,8);
  assert.equal(find(invoice).issued?.number,invoice.issued?.number);
  assert.equal(message(invoice,'Facture 5 feuilles à Moussa à 45 000 F').stock,8);
  assert.equal(message(invoice,'Retrouve la facture de Moussa').showIssued,true);
});

test('stale stock requires a second deliberate confirmation and not enough stock blocks', () => {
  const start = begin(fresh());
  const stale = externalChange(start);
  const review = issue(stale,time);
  assert.equal(review.issued,null);
  assert.equal(review.draft?.stock,10);
  assert.equal(review.review,true);
  assert.equal(issue(review,time).stock,5);
  const tooMany = message(review,'mets 11 feuilles');
  assert.equal(issue(tooMany,time).issued,null);
  assert.equal(message(fresh(),'Facture 5 feuilles à un autre client à 45 000 F').draft,null);
});

test('the downloadable file is a real and explicitly fictitious PDF', async () => {
  const issued = issue(begin(fresh()),time).issued!;
  const pdf = await invoiceFile(issued);
  const bytes = new Uint8Array(await pdf.arrayBuffer());
  const text = new TextDecoder('iso-8859-1').decode(bytes);
  assert.equal(pdf.type,'application/pdf');
  assert.equal(pdf.name,'DEMO-0001.pdf');
  assert.ok(text.startsWith('%PDF-'));
  assert.match(text,/DOCUMENT NON VALABLE/);
  assert.match(text,/225 000 F CFA/);
});
