// Essai seulement (jamais fusionné) : fait dire puis entendre des phrases inventées par la vraie voix IA.
import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import WebSocket from 'ws';
import { gateway } from '@ai-sdk/gateway';
export const config = { maxDuration: 120 };
type Etape = { envoi?: Record<string, unknown>; audio?: string; silence?: number; attendre?: string; ms?: number };
export default async function handler(req: IncomingMessage & { body?: any }, res: ServerResponse) {
  const key = String(req.headers['x-essai'] ?? '');
  if (req.method !== 'POST' || createHash('sha256').update(key).digest('hex') !== '3f11b62aff4165b56667242e88badd5d8cdcf3bf6ca0d255a45d8c1a26387a7a') { res.writeHead(404); return res.end(); }
  const { model = 'openai/gpt-realtime-mini', config: cfg, etapes, son } = req.body as { model?: string; config: unknown; etapes: Etape[]; son?: boolean };
  const t0 = Date.now(); const journal: unknown[] = []; const sons: string[] = []; const vus: string[] = [];
  const out = (code: number, b: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(b)); };
  try {
    const { url, headers } = await gateway.experimental_realtime(model as never).getServerWebSocketConfig();
    const ws = new WebSocket(url, { headers, handshakeTimeout: 8000, perMessageDeflate: false });
    let reveil = () => {}, fini = '';
    ws.on('message', (raw) => {
      const e = JSON.parse(raw.toString()); vus.push(e.type);
      if (e.type === 'audio-delta') { if (son && e.delta) sons.push(e.delta); } else { delete e.raw; journal.push({ t: Date.now() - t0, ...e }); }
      reveil();
    });
    ws.on('error', (e) => { fini = 'erreur ' + e.message; reveil(); }); ws.on('close', (c, r) => { fini ||= `fermé ${c} ${r}`; reveil(); });
    await new Promise<void>((ok, ko) => { ws.once('open', () => ok()); ws.once('error', ko); });
    ws.send(JSON.stringify({ type: 'session-update', config: cfg }));
    let lu = 0;
    for (const e of etapes) {
      if (fini) break;
      if (e.envoi) ws.send(JSON.stringify(e.envoi));
      const pcm = e.audio ? Buffer.from(e.audio, 'base64') : e.silence ? Buffer.alloc(Math.round(e.silence * 48)) : undefined;
      if (pcm) for (let i = 0; i < pcm.length; i += 9600) ws.send(JSON.stringify({ type: 'input-audio-append', audio: pcm.subarray(i, i + 9600).toString('base64') }));
      if (e.attendre) {
        const fin = Date.now() + (e.ms ?? 15000);
        for (;;) {
          const at = vus.indexOf(e.attendre, lu);
          if (at >= 0) { lu = at + 1; break; }
          const reste = fin - Date.now(); if (reste <= 0 || fini) break;
          await new Promise<void>((ok) => { reveil = ok; setTimeout(ok, reste); });
        }
      } else if (e.ms) await new Promise((ok) => setTimeout(ok, e.ms));
    }
    ws.close(); out(200, { journal, fini, ...(son ? { son: Buffer.concat(sons.map((s) => Buffer.from(s, 'base64'))).toString('base64') } : {}) });
  } catch (e) { out(200, { journal, erreur: String((e as Error).message).slice(0, 300) }); }
}
