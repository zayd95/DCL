import { readDiscussion, type Discussion } from './discussion';

// Match the in-memory attachment by identity. A same-name replacement starts
// a different conversation. Keep the initial constraints and four recent turns.
export function documentHistory(
  messages: { reading?: object; documentExchange?: Discussion }[],
  reading: object,
) {
  const turns = messages.flatMap(m =>
    m.reading === reading && m.documentExchange ? [m.documentExchange] : [],
  );
  return (turns.length > 5 ? [turns[0], ...turns.slice(-4)] : turns).map(({question, answer}) => ({
    question: question.slice(0, 5000),
    answer: answer.length <= 8000 ? answer : answer.slice(0, 5000) + '\n[…]\n' + answer.slice(-2900),
  }));
}

export async function askDocument(
  text: string,
  documentText: string,
  session: () => Promise<{ data: { session: { access_token: string } | null } }>,
  prior: Discussion[] = [],
  display?: (answer:string)=>void,
  detailed = false,
) {
  try {
    const token = (await session()).data.session?.access_token;
    if (!token) return;
    const response = await fetch('/api/interpret', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(42000),
      body: JSON.stringify({ text, documentText, documentHistory: prior, detailed, context: {kind:'', expect:'', known:[], question:''} }),
    });
    if (response.ok) return (await readDiscussion(response, text, display)).discussion?.answer;
  } catch {
    // The local reading remains available even when the model is offline.
  }
}
