import test from 'node:test';
import assert from 'node:assert/strict';
import { collectBrief, renderBrief, type Step } from '../src/hub/brain/brief';
import { briefInput } from '../backend/brief';

test('Brief reads each ledger once and does not turn missing data into an empty account', async () => {
  const calls: string[] = [];
  const facts = await collectBrief({
    lots: async () => {
      calls.push('lots');
      return [];
    },
    stock: async () => {
      calls.push('stock');
      return [];
    },
    book: async () => {
      calls.push('book');
      throw Error('unavailable');
    },
    debts: async () => {
      calls.push('debts');
      return [
        { client_name: 'A', balance_xof: 1000, overdue_xof: 0 },
        { client_name: 'B', balance_xof: 800, overdue_xof: 500 },
      ];
    },
  });
  assert.deepEqual(calls.sort(), ['book', 'debts', 'lots', 'stock']);
  assert.equal(facts.commercial, undefined);
  assert.match(facts.clients!, /^B · 800 F dus · 500 F échus/);
  assert.ok(briefInput.safeParse({ facts, previous: [] }).success);
  const out = renderBrief(facts, [{ advice: 'Contacte le client en retard.', sources: ['clients'] }]);
  assert.match(out, /Données non vérifiées · Journal commercial/);
  assert.doesNotMatch(out, /Exposition commerciale/);
});

test('Generated decisions cannot supply numeric figures or invent a missing register', () => {
  const steps: Step[] = [
    { advice: 'Encaisse 900000 F.', sources: ['clients'] },
    { advice: 'Liquidation.', sources: ['stock'] },
    { advice: 'Vérifie la date de règlement.', sources: ['clients', 'clients'] },
  ];
  const text = renderBrief({ clients: 'Test · 41 000 F dus' }, steps);
  assert.doesNotMatch(text, /900000|Liquidation/);
  assert.equal(text.split('41 000 F').length, 2);
  assert.match(text, /Vérifie la date/);
  assert.match(renderBrief({}, []), /Je ne peux pas classer/);
  assert.equal(briefInput.safeParse({ facts: { document: 'private file' }, previous: [] }).success, false);
});

test('An invalid amount is not interpreted as a paid balance', async () => {
  const facts = await collectBrief({
    lots: async () => [],
    stock: async () => [],
    book: async () => ({ events: [], accounts: [], stock: [] }),
    debts: async () => [{ client_name: 'Test', balance_xof: 1000, overdue_xof: 1100 }],
  });
  assert.equal(facts.clients, undefined);
});

test('The brief does not turn a generic bank reminder into evidence of a cheque',async()=>{
  const facts=await collectBrief({
    lots:async()=>[],stock:async()=>[],book:async()=>({events:[],accounts:[],stock:[]}),debts:async()=>[],
  });
  assert.doesNotMatch(facts.commercial!,/chèques?/i);
});

test('A predicted reorder cannot be presented as immediate dispatch', () => {
  const reply = renderBrief({rotation:'Besoin possible dans 3 j'}, [
    {advice:'Organise une sortie immédiate vers le client.',sources:['rotation']},
  ]);
  assert.match(reply,/confirme la commande/);
  assert.doesNotMatch(reply,/sortie immédiate/);
});
