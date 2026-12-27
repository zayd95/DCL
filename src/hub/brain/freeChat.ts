import type { Vente } from '../../../backend/vente';
import { norm } from './work';

export type FreeAnswer = { text: string; action?: { id: string; summary: string }; ventes?: Vente[]; /** réponses à toucher */ choix?: string[]; /** ce qui se dit à voix haute, quand l'écran montre autre chose */ voix?: string };
type Item = { role: string; text: string };

/** Toute la conversation compte, y compris les réponses des outils : c'est ce qui permet « et l'autre ? ». */
export function chatTurns(messages: Item[], text: string) {
  const turns = messages.filter((m) => m.text.trim() && !m.text.startsWith('⚠️')).slice(-15)
    .map((m) => ({ role: m.role === 'user' ? 'user' as const : 'model' as const, text: m.text.slice(0, 2500) }));
  return [...turns, { role: 'user' as const, text }];
}

/** Restent sur les outils locaux : notes personnelles, secrets, et réponses courtes à un dossier déjà ouvert. */
export function staysLocal(text: string, open: boolean): boolean {
  const t = norm(text);
  if (/^(?:mes notes|retiens|note pour moi|souviens|oublie|rappelle moi)\b|\b(?:mot de passe|code pin)\b/.test(t)) return true;
  return open && !text.includes('?') && !/^(?:explique|pourquoi|comment|combien|qui|quel|quoi|dis|parle|donne|fais|montre|c est quoi|est ce)/.test(t) && (/^\d/.test(t) || t.split(/\s+/).length <= 5);
}

/** undefined : le modèle n'a pas répondu ou passe la main ; l'ancien circuit prend le relais. */
export async function freeChat(o: {
  turns: ReturnType<typeof chatTurns>; token?: string; language: string; detailed: boolean;
  vente?: Vente; voix?: boolean;
  display: (text: string) => void; stage: (text: string) => void; patience?: number; signal?: AbortSignal;
}): Promise<FreeAnswer | undefined> {
  if (!o.token) return;
  const abort = new AbortController();
  o.signal?.addEventListener('abort', () => abort.abort(), { once: true });
  let timer = setTimeout(() => abort.abort(), o.patience ?? 7000);
  let text = '', action: FreeAnswer['action'], ventes: Vente[] | undefined, choix: string[] | undefined, voix: string | undefined;
  try {
    const res = await fetch('/api/chat', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${o.token}` },
      body: JSON.stringify({ turns: o.turns, language: o.language, detailed: o.detailed, ...(o.vente ? { vente: o.vente } : {}), ...(o.voix ? { voix: true } : {}) }), signal: abort.signal, redirect: 'error',
    });
    if (!res.ok || !res.body) return;
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return;
      buffer += chunk.value;
      for (let end; (end = buffer.indexOf('\n')) >= 0;) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
        if (!line.trim()) continue;
        const e = JSON.parse(line);
        if (e.type !== 'start') { clearTimeout(timer); timer = setTimeout(() => abort.abort(), 20000); }
        if (e.type === 'text') { text += e.value; o.display(text); }
        else if (e.type === 'reset') { text = ''; o.display(''); }
        else if (e.type === 'stage') o.stage(e.value);
        else if (e.type === 'action') action = { id: e.id, summary: e.summary };
        else if (e.type === 'ventes') { ventes = e.ventes; text = e.texte; voix = e.voix; }
        else if (e.type === 'choix') { text = e.question; choix = e.choix; }
        else if (e.type === 'handoff' || e.type === 'error') return;
        else if (e.type === 'done') {
          const body = text.trim();
          if (ventes) return { text: body, ventes, voix };
          if (choix?.length) return { text: body, choix };
          return action ? { text: `${body ? body + '\n\n' : ''}Je m'apprête à faire :\n${action.summary}\n\nConfirmer ?`, action } : body ? { text: body } : undefined;
        }
      }
    }
  } catch { return; } finally { clearTimeout(timer); abort.abort(); }
}
