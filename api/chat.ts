import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { converse, instructions, type Event, type Product } from '../backend/brain.js';
import { names } from '../backend/names.js';
import type { Societe } from '../backend/vente.js';

// Conversation libre avec OURY : un seul appel au modèle, qui parle, lit les données ou propose une opération.
// Toutes les requêtes utilisent le jeton de l'utilisateur : ses droits s'appliquent.
const input = z.object({
  turns: z.array(z.object({ role: z.enum(['user', 'model']), text: z.string().min(1).max(5000) })).min(1).max(20),
  language: z.string().max(30).default('Français'),
  detailed: z.boolean().default(false),
  // Message dicté : chaque chiffre est comparé à ce qui a été entendu
  voix: z.boolean().default(false),
  // Vente affichée dans la conversation : ses lignes suivent quand la personne ne change que le client
  vente: z.object({
    client: z.string().max(200), dit: z.string().max(200).optional(), choix: z.array(z.string().max(200)).max(10).optional(),
    nouveau: z.boolean().optional(),
    lignes: z.array(z.object({
      sku: z.string().max(80), nom: z.string().max(200), unite: z.string().max(30), qte: z.number().min(0).max(1_000_000), prix: z.number().positive().max(1e10).optional(), dit: z.string().max(200).optional(),
      choix: z.array(z.object({ sku: z.string().max(80), nom: z.string().max(200), unite: z.string().max(30) })).max(10).optional(),
      quantites: z.array(z.number().min(0).max(1e10)).max(6).optional(), prixChoix: z.array(z.number().min(0).max(1e10)).max(6).optional(),
    })).min(1).max(40),
    depot: z.string().max(80).optional(), delai: z.number().int().positive().max(3650).optional(), note: z.string().max(200).optional(),
    paye: z.number().int().min(-1).max(1e12).optional(), mode: z.string().max(30).optional(),
    societe: z.string().max(20).optional(), societeDite: z.string().max(60).optional(),
    voix: z.boolean().optional(), payeChoix: z.array(z.number().min(0).max(1e12)).max(6).optional(),
  }).optional(),
}).refine((d) => d.turns.at(-1)?.role === 'user');
type Known = { at: number; company: string; role: string; clients: string[]; reps: string[]; products: Product[]; societes: Societe[] };
const known = new Map<string, Known>();
const usage = new Map<string, number[]>();

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const reply = (status: number) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
    res.end('{}');
  };
  if (req.method !== 'POST') return reply(405);
  const bearer = req.headers.authorization;
  if (!bearer || !/^Bearer [-\w]+\.[-\w]+\.[-\w]+$/.test(bearer) || bearer.length > 6000) return reply(401);
  const data = input.safeParse(req.body);
  if (!data.success) return reply(400);
  const db = createClient(
    process.env.VITE_SUPABASE_URL || 'https://upvxglsoscvqtkdfekpi.supabase.co',
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_BG7V4BDEqWZ-p0cXunFZ1w_MKlAqIKU',
    { global: { headers: { Authorization: bearer } }, auth: { persistSession: false, autoRefreshToken: false } },
  );
  let userId = '', me: Known | undefined;
  try {
    userId = JSON.parse(Buffer.from(bearer.split('.')[1], 'base64url').toString()).sub;
    // Le jeton est vérifié par la base à chaque message ; seules les listes sont gardées deux minutes
    const cached = known.get(userId);
    const fresh = cached && Date.now() - cached.at < 120_000 ? cached : undefined;
    const [role, clients, products, book, firm, societes] = await Promise.all([
      db.rpc('direction_mode').abortSignal(AbortSignal.timeout(4000)),
      fresh ? null : db.from('clients').select('name').order('name').limit(1000),
      fresh ? null : db.from('products').select('sku,name,unit_type,default_price_xof').eq('active', true).order('name').limit(200),
      fresh ? null : db.rpc('rep_snapshot').abortSignal(AbortSignal.timeout(3000)),
      fresh ? null : db.from('app_settings').select('value').eq('key', 'company_name').maybeSingle(),
      fresh ? null : db.from('companies').select('code,name,is_default,ready').eq('active', true).order('is_default', { ascending: false }).order('code').limit(20),
    ]);
    if (role.error || (role.data !== 'Super Admin' && role.data !== 'CEO')) return reply(403);
    // Sans la liste des clients, les noms ne peuvent pas être protégés : on n'envoie rien
    if (!fresh && (clients?.error || products?.error || !clients?.data)) return reply(503);
    me = fresh ?? { at: Date.now(), company: firm?.data?.value ?? '', role: role.data, clients: clients!.data!.map((c) => c.name),
      reps: ((book?.data?.accounts ?? []) as { name?: string }[]).flatMap((a) => (a.name ? [a.name] : [])), products: (products!.data ?? []) as Product[], societes: (societes?.data ?? []) as Societe[] };
    if (known.size > 50) known.clear();
    known.set(userId, me);
  } catch { return reply(503); }
  const now = Date.now();
  const recent = (usage.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 30) return reply(429);
  usage.set(userId, [...recent, now]);

  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'private, no-store, no-transform', 'X-Content-Type-Options': 'nosniff',
  });
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  const emit = (e: Event) => { if (!res.destroyed) res.write(JSON.stringify(e) + '\n'); };
  emit({ type: 'start' });
  try {
    await converse({
      db, userId, emit, turns: data.data.turns,
      names: names(me.clients, me.products.map((p) => p.name), me.reps, me.societes),
      clients: me.clients, products: me.products, societes: me.societes, ouverte: data.data.vente, voix: data.data.voix,
      system: instructions({ company: me.company, role: me.role, language: data.data.language, detailed: data.data.detailed, products: me.products, societes: me.societes }),
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(40_000)]),
    });
  } catch (e) {
    console.error('chat', e instanceof Error ? e.message.slice(0, 200) : 'erreur');
    emit({ type: 'error' });
  } finally { res.end(); }
}
