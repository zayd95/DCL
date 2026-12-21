import { readDiscussion } from './discussion';

export async function askDocument(
  text: string,
  documentText: string,
  session: () => Promise<{ data: { session: { access_token: string } | null } }>,
  prior = '',
  display?: (answer:string)=>void,
) {
  try {
    const token = (await session()).data.session?.access_token;
    if (!token) return;
    const response = await fetch('/api/interpret', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(42000),
      body: JSON.stringify({ text, documentText, documentContext: prior, context: {kind:'', expect:'', known:[], question:''} }),
    });
    if (response.ok) return (await readDiscussion(response, text, display)).discussion?.answer;
  } catch {
    // The local reading remains available even when the model is offline.
  }
}
