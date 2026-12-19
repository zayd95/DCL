import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReceipt,checkDraft,receiptSchema} from '../src/hub/brain/intake';
const bon='QAAB1234567 BL BL-003 Almadies 2 poulet lot A12 prévus 100 comptés 98 DLC 31/12/2027';
test('Une dictée complète donne une fiche vérifiable',()=>{
 const d=checkDraft(parseReceipt(bon));
 assert.deepEqual(d,{container:'QAAB1234567',bl:'BL-003',depot:'ALM2',lines:[{product:'POU',lot:'A12',expected:100,received:98,expiry:'2027-12-31'}]});
});
test('Un bon fournisseur ne confirme jamais un comptage',()=>{
 const d=parseReceipt(bon,true);assert.equal(d.lines[0].received,'');assert.equal(checkDraft(d),null);
});
test('Refuse une date impossible, un lot répété, un dépôt ambigu et les décimales',()=>{
 for(const q of [bon.replace('31/12','31/02'),bon+' Foire',bon.replace('98','98,5'),bon+'\npoulet lot A12 prévus 100 comptés 98 DLC 2027-12-31'])assert.equal(checkDraft(parseReceipt(q)),null);
 assert.equal(receiptSchema.safeParse({lines:[]}).success,false);
});
test('Conteneur mixte et absence de produit par défaut',()=>{
 const d=parseReceipt(bon+'\nbœuf lot B12 prévus 23 comptés 0');
 assert.equal(checkDraft(d)?.lines[1].received,0);
 assert.equal(parseReceipt('40 cartons de poisson').lines[0].product,'');
 assert.equal(parseReceipt('40 cartons de poulet abîmés').lines[0].received,'');
});
test('Quantités avant les mots prévus et comptés',()=>{
 const l=parseReceipt('100 cartons prévus, 98 comptés à Almadies 2').lines[0];
 assert.equal(l.expected,'100');assert.equal(l.received,'98');
});
