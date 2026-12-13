import type { Attachment } from '../attach';
import type { Receipt } from '../pilot/control';
import { extracted, extraction, localStatement } from '../pilot/chatControl';
import { guidance, explainError } from './language';

type Reply = {
  reply: string;
  pending_action?: { id: string; summary: string };
};
export async function inspectFiles(
  files: Attachment[],
  question: string,
  ask: (body: Record<string, unknown>) => Promise<Reply>,
  compare: (tables: Receipt[][], ai: boolean) => Promise<string>,
  progress: (s: string) => void,
) {
  if (files.length > 10)
    throw Error('Envoie dix documents maximum par message.');
  const tables = await Promise.all(files.map(localStatement));
  const local = tables.filter((t): t is Receipt[] => t !== null);
  const remaining = files.filter((_, i) => !tables[i]);
  if (!remaining.length) return { privateText: await compare(local, false) };
  progress('Analyse IA des pièces…');
  let result: Reply;
  try {
    result = await ask({
      messages: [
        {
          role: 'user',
          text: guidance(question) + '\n' + extraction,
          files: remaining.map(({ name, mime, data }) => ({
            name,
            mime,
            data,
          })),
        },
      ],
    });
  } catch (error) {
    if (
      !remaining.some((f) => f.kind === 'pdf' || f.kind === 'image') ||
      !/temps|timeout|fetch|network|429|quota|503|indisponible/i.test(
        error instanceof Error ? error.message : String(error),
      )
    )
      throw error;
    const { transcribe } = await import('./reader');
    const text = await transcribe(remaining, progress);
    return {
      privateText: [
        local.length ? await compare(local, false) : '',
        explainError(error),
        'Lecture de secours · aucune comparaison IA pour ces pièces.',
        text,
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
  }
  const credits = extracted(result.reply, remaining);
  if (credits)
    return { privateText: await compare([...local, ...credits], true) };
  const isStatement = /relev[eé]|rapproch|extrait bancaire/i.test(
    question + ' ' + remaining.map((f) => f.name).join(' '),
  );
  if (local.length || isStatement) {
    return {
      privateText: [
        local.length ? await compare(local, false) : '',
        'Rapprochement non effectué pour ' +
          remaining.map((f) => f.name).join(', ') +
          '. Envoie ces pièces séparément ou utilise « OCR » pour vérifier le texte.',
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
  }
  return { result };
}
