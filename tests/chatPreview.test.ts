import test from 'node:test';
import assert from 'node:assert/strict';
import { applyIntent,parseRows,type Intent,type State } from '../src/hub/brain/chatPreview';
const route=(over:Partial<Intent>):Intent=>({source:'file',breakdown:'total',depot:'both',payment:'none',amountQuote:'',method:'unknown',answer:'',...over});
const seed:State={role:'direction',last:null,file:{name:'inventaire.csv',rows:parseRows([['Lot','Cartons'],['A',5],['A',2],['B',5]])}};
test('file follow-up and stock source stay separate',()=>{
  const a=applyIntent(seed,route({}),'Analyse le fichier');
  assert.match(a.reply,/12 cartons/);
  const b=applyIntent(a.next,route({breakdown:'lot'}),'Et par lot ?');
  assert.deepEqual(b.lines,[{lot:'A',cartons:7},{lot:'B',cartons:5}]);
  const s=applyIntent(b.next,route({source:'stock',depot:'almadies'}),'Et le stock du dépôt ?');
  assert.match(s.reply,/98 cartons/);
  assert.equal(s.label,'Depotek · stock fictif');
  assert.equal(s.next.file,seed.file);
});
test('discussion, payment correction and future promise do not post a transaction',()=>{
  const p=applyIntent(seed,route({source:'payment',payment:'received',amountQuote:'100 000',method:'wave'}),'Reçu 100 000 par Wave.');
  assert.deepEqual(p.next.draft,{amount:100000,method:'wave'});
  const d=applyIntent(p.next,route({source:'discussion',answer:'Une avance se verse avant le solde.'}),'Une avance ?');
  assert.equal(d.next.draft,p.next.draft);
  const c=applyIntent(d.next,route({source:'payment',payment:'correction',amountQuote:'150 000',method:'cash'}),'En fait il m’a remis 150 000 en billets.');
  assert.deepEqual(c.next.draft,{amount:150000,method:'cash'});
  assert.match(c.reply,/Rien n’a été enregistré/);
  const f=applyIntent(c.next,route({source:'payment',payment:'promised',amountQuote:'180 000'}),'Il donnera 180 000 demain.');
  assert.equal(f.next.draft,c.next.draft);
  for(const quote of ['15','150','500','150 000 000','451']){
    const invalid=applyIntent(c.next,route({source:'payment',payment:'correction',amountQuote:quote}),'150 000');
    assert.equal(invalid.next.draft,c.next.draft);
  }
});
test('depot test role cannot open payment draft',()=>{
  const r=applyIntent({...seed,role:'depot'},route({source:'payment',payment:'received',amountQuote:'150 000',method:'cash'}),'150 000');
  assert.equal(r.next.draft,undefined);
  assert.match(r.reply,/réservés/);
});
test('reject stock files with missing columns or noninteger cartons',()=>{
  assert.throws(()=>parseRows([['Lot','Autre'],['A',13]]));
  assert.throws(()=>parseRows([['Lot','Cartons'],['A',2.5]]));
});
