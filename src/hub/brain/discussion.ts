export type Source = { title: string; url: string };
export type Discussion = { question: string; answer: string };
export type Knowledge = { text: string; discussion?: Discussion; sources?: Source[] };

// Keep only successful, explicitly general exchanges in this chat. In particular,
// no ledger responses, document contents, draft summaries or personal notes.
function excerpt(answer: string) {
  // Preserve the recommendation at the end of a long answer as well as its assumptions.
  return answer.length <= 8000 ? answer : answer.slice(0, 4990) + '\n[…]\n' + answer.slice(-3000);
}
export function recentDiscussion(messages: { discussion?: Discussion }[]) {
  return messages
    .flatMap((m) =>
      m.discussion
        ? [
            {
              question: m.discussion.question.slice(0, 1200),
              answer: excerpt(m.discussion.answer),
            },
          ]
        : [],
    )
    .slice(-5);
}
export function sourceList(raw: unknown): Source[] {
  const found = new Map<string, Source>();
  if (Array.isArray(raw))
    for (const entry of raw) {
      if (typeof entry?.url !== 'string' || typeof entry?.title !== 'string' || !entry.title.trim()) continue;
      try {
        const url = new URL(entry.url);
        if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 2000) continue;
        found.set(url.href, { title: entry.title.trim().slice(0, 180), url: url.href });
        if (found.size >= 5) break;
      } catch {
        /* Ignore malformed search results. */
      }
    }
  return [...found.values()];
}
export const unavailable = '⚠️ Je n’ai pas pu terminer cette réponse. Réessaie dans un instant.';
export async function readDiscussion(
  response: Response,
  question: string,
  display?: (value: string) => void,
): Promise<Knowledge> {
  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  if (!reader) return { text: unavailable };
  let buffer = '',
    answer = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += chunk.value;
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.type === 'text' && typeof event.value === 'string') {
          answer += event.value;
          if (answer.length > 32000) return { text: unavailable };
          display?.(answer);
        }
        if (event.type === 'unverified')
          return {
            text: 'Je n’ai pas pu vérifier cette information en ligne. Je préfère laisser la question ouverte plutôt que de te donner un chiffre ou une date incertaine.',
          };
        if (event.type === 'error') return { text: unavailable };
        if (event.type === 'done' && answer.trim()) {
          const sources = sourceList(event.sources);
          return { text: answer, discussion: { question, answer }, sources };
        }
      }
    }
  } catch {
    /* An interrupted answer is never stored as a complete turn. */
  } finally {
    await reader.cancel().catch(() => {});
  }
  return { text: unavailable };
}
