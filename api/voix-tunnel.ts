// Essai seulement (jamais fusionné) : le navigateur d'essai n'ouvre pas de WebSocket ; même configuration, passée par HTTP.
import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import WebSocket from 'ws';
import { gateway } from '@ai-sdk/gateway';
export const config = { maxDuration: 180 };
const ouverts = new Map<string, WebSocket>();
export default async function handler(req: IncomingMessage & { body?: any }, res: ServerResponse) {
  const key = String(req.headers['x-essai'] ?? '');
  if (req.method !== 'POST' || createHash('sha256').update(key).digest('hex') !== '3f11b62aff4165b56667242e88badd5d8cdcf3bf6ca0d255a45d8c1a26387a7a') { res.writeHead(404); return res.end(); }
  const { id, config: cfg, envois } = req.body;
  if (envois) { const ws = ouverts.get(id); if (!ws) { res.writeHead(409); return res.end(); } for (const e of envois) if (ws.readyState === 1) ws.send(e); res.writeHead(204); return res.end(); }
  const { url, headers } = await gateway.experimental_realtime('openai/gpt-realtime-mini').getServerWebSocketConfig();
  const ws = new WebSocket(url, { headers, handshakeTimeout: 8000, perMessageDeflate: false }); ouverts.set(id, ws);
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform' });
  const fin = () => { ouverts.delete(id); ws.close(); res.end(); };
  const t = setTimeout(fin, 170000);
  ws.on('open', () => ws.send(JSON.stringify({ type: 'session-update', config: cfg }))).on('message', (d) => res.write(d.toString().replace(/\n/g, ' ') + '\n')).on('close', () => { clearTimeout(t); fin(); }).on('error', fin);
  res.on('close', fin);
  await new Promise<void>((ok) => res.on('close', () => ok()).on('finish', () => ok()));
}
