import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import handler from '../api/interpret';
import { conversationInput, publicSubject } from '../backend/knowledge';
import { recentDiscussion, readDiscussion, sourceList, unavailable } from '../src/hub/brain/discussion';

test('Knowledge is isolated from the ledger and web search receives only a public question', () => {
  const history = recentDiscussion([
    { text: 'private' } as any,
    ...Array.from({ length: 7 }, (_, i) => ({
      discussion: { question: 'topic ' + i, answer: 'answer ' + i },
    })),
  ]);
  assert.equal(history.length, 5);
  const input = { history, language: 'Français', detailed: false, spoken: false, text: 'private amount' };
  const simple = conversationInput(input);
  assert.equal(simple.messages[0].content, 'topic 2');
  assert.equal(simple.messages.length, 11);
  const web = conversationInput(input, 'actualité publique');
  assert.deepEqual(web.messages, [{ role: 'user', content: 'actualité publique' }]);
  assert.doesNotMatch(JSON.stringify(web), /private amount|topic 2/);
  for (const subject of [
    'IBAN du fournisseur',
    'so@ex.ample',
    'ODS 50000',
    'https://example.org',
    '12345678',
  ])
    assert.equal(publicSubject(subject), undefined);
  assert.deepEqual(
    sourceList([
      { title: 'X', url: 'javascript:alert(1)' },
      { url: 'https://user@site.org', title: 'bad' },
    ]),
    [],
  );
});
test('UTF-8, multiple chunks, missing end markers and missing search evidence', async () => {
  const stream = (s: string) =>
    new Response(
      new ReadableStream({
        start(out) {
          for (const byte of new TextEncoder().encode(s)) out.enqueue(new Uint8Array([byte]));
          out.close();
        },
      }),
    );
  const events = '{"type":"text","value":"Été"}\n{"type":"text","value":" à Dakar"}\n';
  const seen: string[] = [];
  assert.equal(
    (await readDiscussion(stream(events + '{"type":"done"}\n'), 'Sujet', (s) => seen.push(s))).text,
    'Été à Dakar',
  );
  assert.deepEqual(seen, ['Été', 'Été à Dakar']);
  assert.equal((await readDiscussion(stream(events), 'Sujet')).text, unavailable);
  assert.match((await readDiscussion(stream('{"type":"unverified"}\n'), 'Q')).text, /pas pu vérifier/);
});

test('Authenticated full SDK pipeline handles general chat, followups, web evidence and payment separately', async (t) => {
  const requests: any[] = [];
  const actualFetch = globalThis.fetch;
  const old = process.env.AI_GATEWAY_API_KEY;
  process.env.AI_GATEWAY_API_KEY = 'local-test';
  const server = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    await handler(Object.assign(req, { body: JSON.parse(data) }), res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    if (old) process.env.AI_GATEWAY_API_KEY = old;
    else delete process.env.AI_GATEWAY_API_KEY;
  });
  const port = (server.address() as AddressInfo).port;
  let decision = 'knowledge',
    sourced = true;
  t.mock.method(globalThis, 'fetch', async (url: any, opts: any) => {
    if (String(url).endsWith('/direction_mode')) return Response.json('Super Admin');
    if (!String(url).includes('ai-gateway.vercel.sh')) throw Error('unexpected external call');
    const body = JSON.parse(opts.body);
    requests.push(body);
    const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } };
    const finishReason = { unified: 'stop' };
    if (body.responseFormat) {
      const fields =
        decision === 'research' ? [{ key: 'topic', value: 'literal', quote: 'Port de Dakar' }] : [];
      return Response.json({
        content: [{ type: 'text', text: JSON.stringify({ action: decision, fields }) }],
        usage,
        finishReason,
        warnings: [],
      });
    }
    const events = [
      { type: 'stream-start', warnings: [] },
      ...(body.tools?.length && body.toolChoice?.type !== 'none'
        ? [
            {
              type: 'tool-call',
              toolName: 'perplexity_search',
              toolCallId: 'id',
              providerExecuted: true,
              input: JSON.stringify({ query: 'Port de Dakar' }),
            },
            {
              type: 'tool-result',
              toolName: 'perplexity_search',
              toolCallId: 'id',
              result: {
                id: 'search',
                results: sourced
                  ? [{ title: 'Test', url: 'https://example.org/source', snippet: 'Test' }]
                  : [],
              },
            },
          ]
        : []),
      { type: 'text-start', id: 'a' },
      { type: 'text-delta', id: 'a', delta: 'Une réponse.' },
      { type: 'text-end', id: 'a' },
      { type: 'finish', finishReason, usage },
    ];
    return new Response(events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join(''), {
      headers: { 'content-type': 'text/event-stream' },
    });
  });
  const query = () =>
    actualFetch('http://127.0.0.1:' + port, {
      method: 'POST',
      headers: { Authorization: 'Bearer test-session-oury-123456789', 'content-type': 'application/json' },
      body: JSON.stringify({
        text: 'Et aujourd’hui ?',
        context: { kind: 'rep_payment', known: ['amount'], expect: 'method', question: '' },
        history: [{ question: 'ancien sujet', answer: 'exemple privé' }],
        discussing: true,
      }),
    });
  const chat = await readDiscussion(await query(), 'Question');
  assert.equal(chat.text, 'Une réponse.');
  assert.match(JSON.stringify(requests.at(-1).prompt), /exemple privé/);
  assert.ok(!requests.at(-1).tools?.length);
  decision = 'research';
  const found = await readDiscussion(await query(), 'Question');
  assert.equal(found.sources?.length, 1);
  assert.doesNotMatch(JSON.stringify(requests.at(-1).prompt), /exemple privé|ancien sujet|rep_payment/);
  sourced = false;
  assert.match((await readDiscussion(await query(), 'Question')).text, /pas pu vérifier/);
  decision = 'continue';
  const count = requests.length;
  assert.equal((await (await query()).json()).meaning.action, 'continue');
  assert.equal(requests.length, count + 1);
});
