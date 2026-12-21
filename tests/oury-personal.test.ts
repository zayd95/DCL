import assert from 'node:assert/strict';
import test from 'node:test';
import { conversationInput } from '../backend/knowledge';
import { directSalesForAdvice } from '../src/hub/brain/stockAdvice';
import { stockReport, type Position } from '../src/hub/brain/inventory';

const fixture: Position[] = [
  { lot_id:'a', depot_code:'ALM2', product_name:'NEXTRADE Blanc 18 mm', lot_number:'PRIVATE-LOT-01', quantity:80, unit_type:'feuille' },
  { lot_id:'b', depot_code:'FOIRE', product_name:'NEXTRADE Oak 18 mm', lot_number:'PRIVATE-LOT-02', quantity:15, unit_type:'feuille' },
  { lot_id:'c', depot_code:'FOIRE', product_name:'NEXTRADE Oak 18 mm', lot_number:'PRIVATE-LOT-03', quantity:5, unit_type:'feuille', fefo_status:'EXPIRE' },
];
const owners = fixture.map(row => ({ id:row.lot_id, reviews:[{ owner:'ODS' }] }));
const input = { text:'Je ne veux pas me retrouver avec seulement du blanc. Qu’est-ce que tu ferais ?', history:[], language:'Français', detailed:false, spoken:false };

test('Strategic advice sees grouped physical facts, not lot identifiers or sales hypotheses', () => {
  const evidence = stockReport(fixture, owners, undefined, undefined, undefined, true);
  assert.match(evidence,/ALMADIES 2 · ODS · NEXTRADE Blanc 18 mm · 80 feuille/);
  assert.match(evidence,/FOIRE · ODS · NEXTRADE Oak 18 mm · 20 feuille/);
  assert.match(evidence,/réservations non vérifiées/i);
  assert.doesNotMatch(evidence,/PRIVATE-LOT/);
  const advice = conversationInput({ ...input, stockEvidence:evidence });
  assert.equal(JSON.parse(advice.messages.at(-1)!.content).fixturePhysicalStock,evidence);
  assert.match(advice.system,/Une source de stock.*essai fictif/);
  assert.match(advice.system,/Un stock élevé ne prouve pas une faible demande/);
});

test('Public followup never receives the strategic stock evidence or private answer', () => {
  const web = conversationInput({ ...input, stockEvidence:'PRIVATE_EVIDENCE', history:[{question:'PRIVATE_QUESTION',answer:'PRIVATE_ANSWER'}] }, 'Port de Dakar');
  assert.deepEqual(web.messages,[{role:'user',content:'Port de Dakar'}]);
  assert.doesNotMatch(JSON.stringify(web),/PRIVATE_/);
});

test('Only recent direct sales for the selected owner go into the recommendation', () => {
  const sale = {qty:5, issued:'2026-12-17', ref:'PRIVATE-INVOICE', client:'PRIVATE-CLIENT'};
  const rows = [
    {product:'Oak',unit:'feuille',reviews:[{owner:'ODS'}],sales:[sale,{...sale,qty:100,commercial:true},{...sale,qty:80,issued:'2026-10-01'}]},
    {product:'Oak',unit:'feuille',reviews:[{owner:'BOXUS'}],sales:[{...sale,qty:90}]},
  ];
  const result = directSalesForAdvice(rows,'Oak','ODS',new Date('2026-12-21T18:00:00Z'))!;
  assert.match(result,/Oak · 5 feuille/);
  assert.match(result,/2026-11-22 au 2026-12-21/);
  assert.doesNotMatch(result,/100|80|90|PRIVATE/);
  assert.match(directSalesForAdvice(rows,'Blanc',undefined,new Date('2026-12-21T18:00:00Z'))!,/Ne prouve pas une absence de demande/);
});
