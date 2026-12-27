// Essai seulement (jamais fusionné) : relaie un appel au modèle pour l'app d'essai, dont les données sont fictives.
import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { jsonSchema, streamText, tool } from 'ai';
export const config = { maxDuration: 60 };
export default async function handler(req: IncomingMessage & { body?: any }, res: ServerResponse) {
  const key = String(req.headers['x-essai'] ?? '');
  if (req.method !== 'POST' || createHash('sha256').update(key).digest('hex') !== '3f11b62aff4165b56667242e88badd5d8cdcf3bf6ca0d255a45d8c1a26387a7a') { res.writeHead(404); return res.end(); }
  const b = req.body;
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform' });
  const send = (o: unknown) => res.write(JSON.stringify(o) + '\n');
  try {
    const run = streamText({ model: b.model, system: b.system, messages: b.messages, toolChoice: b.toolChoice,
      tools: Object.fromEntries(Object.entries(b.tools as Record<string, any>).map(([n, t]) => [n, tool({ description: t.description, inputSchema: jsonSchema(t.schema) })])),
      providerOptions: b.providerOptions, maxRetries: 0, maxOutputTokens: 1800, onError: () => {} });
    for await (const p of run.fullStream) {
      if (p.type === 'text-delta') send({ type: 'text-delta', text: p.text });
      else if (p.type === 'tool-call') send({ type: 'tool-call', toolCallId: p.toolCallId, toolName: p.toolName, input: p.input });
      else if (p.type === 'finish') send({ type: 'usage', usage: p.totalUsage });
      else if (p.type === 'error') send({ type: 'error', message: String((p.error as Error)?.message ?? p.error).slice(0, 300) });
    }
  } catch (e) { send({ type: 'error', message: String((e as Error).message).slice(0, 300) }); }
  res.end();
}
