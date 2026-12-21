// Read the body only. No macros, linked resources or HTML rendering.
export async function wordText(file: File) {
  if (file.size > 12 * 1024 * 1024) throw Error('Document Word trop lourd (12 Mo maximum).');
  const { default: JSZip } = await import('jszip');
  const archive = await JSZip.loadAsync(await file.arrayBuffer());
  const body = archive.file('word/document.xml');
  if (!body) throw Error('Document Word illisible. Exporte-le en PDF.');
  const xml = await new Promise<string>((resolve, reject) => {
    let result = '';
    const reader = (body as typeof body & { internalStream(type: 'string'): import('jszip').JSZipStreamHelper<string> }).internalStream('string');
    reader.on('data', chunk => {
      if (result.length + chunk.length > 4_000_000) {
        reader.pause();
        reject(Error('Document Word trop long. Envoie un extrait.'));
      } else result += chunk;
    });
    reader.on('error', reject);
    reader.on('end', () => resolve(result));
    reader.resume();
  });
  if (/<!DOCTYPE/i.test(xml)) throw Error('Document Word non reconnu.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.documentElement.localName !== 'document') throw Error('Document Word invalide.');
  const text = Array.from(doc.getElementsByTagNameNS('*', 'p'), p =>
    Array.from(p.getElementsByTagNameNS('*', 't'), t => t.textContent).join(''),
  ).join('\n').trim();
  if (!text) throw Error('Aucun texte dans ce document Word. Pour un scan, joins le PDF ou la photo.');
  return text;
}
