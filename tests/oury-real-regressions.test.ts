import test from 'node:test';
import assert from 'node:assert/strict';
import { grounded, interpret } from '../src/hub/brain/meaning';
import { recentDiscussion } from '../src/hub/brain/discussion';

test('A quoted carton quantity retains its meaning without accepting amounts or partial numbers', () => {
  for (const qty of ['40', '40 cartons', '40 cartons confiés']) {
    assert.deepEqual(
      grounded('40 cartons confiés, 10 revendus', {
        action: 'rep_held',
        fields: [
          { key: 'qty', quote: qty, value: 'literal' },
          { key: 'sold', quote: '10 revendus', value: 'literal' },
        ],
      }),
      { qty: '40', sold: '10' },
    );
  }
  for (const [input, quote] of [['140 cartons', '40 cartons'], ['40 F', '40 F'], ['40 kg', '40 kg']]) {
    assert.equal(grounded(input, {
      action: 'rep_held', fields: [{ key: 'qty', quote, value: 'literal' }],
    }), undefined);
  }
});

test('Long general answers keep the closing recommendation outside operational history', () => {
  const answer = 'Hypothèse ' + 'x'.repeat(9100) + ' conclusion';
  const [turn] = recentDiscussion([{ discussion: { question: 'Choix ?', answer } }]);
  assert.ok(turn.answer.startsWith('Hypothèse'));
  assert.ok(turn.answer.endsWith('conclusion'));
  assert.ok(turn.answer.length <= 8000);
});

test('A rejected or throttled interpretation cannot fall through to a second action parser', async t => {
  let status = 429;
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status }));
  for (status of [401, 403, 429, 503]) {
    const reply = await interpret('150 000 F en billets', {
      kind: 'rep_payment', known: ['name', 'amount'], expect: 'method', question: '',
    }, async () => 'fixture-isolated-direction');
    assert.ok(reply && 'text' in reply && reply.text.startsWith('⚠️'));
    assert.ok(!('action' in reply));
  }
});

test('Disconnected or malformed responses cannot silently edit a commercial payment', async t => {
  let mode = 'offline';
  t.mock.method(globalThis, 'fetch', async () => {
    if (mode === 'offline') throw new TypeError('Offline');
    if (mode === 'timeout') throw new DOMException('Deadline','AbortError');
    return new Response('{}');
  });
  for (mode of ['offline','timeout','invalid']) {
    const result = await interpret('Finalement il a remis 150 000 en billets', {
      kind:'rep_payment',expect:'none',known:['amount','method'],question:''
    },async ()=>'token');
    assert.ok(result && 'text' in result && result.text.startsWith('⚠️'));
  }
});
