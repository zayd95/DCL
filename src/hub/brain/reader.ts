import type { Attachment } from '../attach';
import type { Worker } from 'tesseract.js';

const root = '/ocr-assets/';
const decode = (data: string) =>
  Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
const limit = 12000;
export async function transcribe(
  files: Attachment[],
  progress: (s: string) => void,
) {
  let worker: Worker | undefined;
  let scans = 0;
  const chunks: string[] = [];
  async function ocr(image: string | HTMLCanvasElement) {
    if (++scans > 6)
      throw Error(
        'Six pages scannées maximum par lecture locale. Découpe le dossier.',
      );
    progress('Lecture du scan ' + scans + '…');
    if (!worker) {
      const { createWorker } = await import('tesseract.js');
      worker = await createWorker('fra', 1, {
        workerPath: root + 'worker.min.js',
        corePath: root + 'tesseract-core-lstm.wasm.js',
        langPath: root,
        workerBlobURL: false,
      });
    }
    const result = await worker.recognize(image);
    if (!result.data.text.trim())
      return 'Page illisible. Reprendre la photo à plat, en pleine lumière.';
    return (
      (result.data.confidence < 75 ? 'Lecture incertaine · ' : 'OCR · ') +
      result.data.text.trim()
    );
  }
  try {
    for (const f of files) {
      chunks.push('**' + f.name + '**');
      if (f.kind === 'image')
        chunks.push(await ocr('data:' + f.mime + ';base64,' + f.data));
      else if (f.kind === 'pdf') {
        progress('Ouverture du PDF…');
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
        pdfjs.GlobalWorkerOptions.workerSrc = root + 'pdf.worker.min.mjs';
        const task = pdfjs.getDocument({
          data: decode(f.data),
          isEvalSupported: false,
          maxImageSize: 16000000,
        });
        try {
          const doc = await task.promise;
          if (doc.numPages > 40)
            throw Error('Sépare le PDF en extraits de 40 pages maximum.');
          for (let i = 1; i <= doc.numPages; i++) {
            progress('Page ' + i + ' sur ' + doc.numPages + '…');
            const page = await doc.getPage(i);
            const text = (await page.getTextContent()).items
              .map((t) => ('str' in t ? t.str + (t.hasEOL ? '\n' : ' ') : ''))
              .join('')
              .trim();
            chunks.push('Page ' + i);
            if (text.length >= 20) chunks.push(text);
            else {
              const base = page.getViewport({ scale: 1 });
              const viewport = page.getViewport({
                scale: 2000 / Math.max(base.width, base.height),
              });
              const canvas = document.createElement('canvas');
              canvas.width = Math.ceil(viewport.width);
              canvas.height = Math.ceil(viewport.height);
              await page.render({ canvas, viewport }).promise;
              chunks.push(await ocr(canvas));
              canvas.width = canvas.height = 0;
            }
            page.cleanup();
            if (chunks.join('\n').length > limit) break;
          }
        } finally {
          await task.destroy();
        }
      } else chunks.push(new TextDecoder().decode(decode(f.data)));
      if (chunks.join('\n').length > limit) break;
    }
    const text = chunks.join('\n');
    return (
      'Lecture locale · vérifie les chiffres sur les originaux.\n' +
      text.slice(0, limit) +
      (text.length > limit
        ? '\nExtrait tronqué. Envoie la suite séparément.'
        : '')
    );
  } finally {
    await worker?.terminate();
  }
}
