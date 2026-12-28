export type ContainerLine = {
  sku: string; product: string; unit: string; expected: number; cost_unit: number | null; lot: string | null; expiry: string | null;
  received?: number; damaged?: number; rooms?: { room: string; qty: number }[];
};
export type ContainerRow = {
  id: string; number: string; supplier: string | null; invoice_ref: string; currency: 'XOF' | 'EUR' | 'USD'; fx_rate_to_xof: number | null; eta: string | null;
  status: 'en_route' | 'recu'; lines: ContainerLine[]; fees: Record<string, string>; fees_xof: number; received_at: string | null; company?: string | null;
};
export const num = (s: string | number | null | undefined) => Number(String(s ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')) || 0;

/** Clé de contrôle ISO 6346 : repère une faute de frappe dans un numéro de conteneur. */
export function validContainer(raw: string): boolean {
  const n = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z]{4}\d{7}$/.test(n)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const c = n.charCodeAt(i);
    // Lettres : 10 à 38 en sautant les multiples de 11
    const v = c < 65 ? c - 48 : 10 + (c - 65) + Math.floor((c - 65 + 9) / 10);
    sum += v * 2 ** i;
  }
  return (sum % 11) % 10 === Number(n[10]);
}
export const gaps = (l: ContainerLine) => ({ missing: Math.max(0, l.expected - (l.received ?? 0)), extra: Math.max(0, (l.received ?? 0) - l.expected), damaged: l.damaged ?? 0 });

/** Réclamation prête à envoyer, en anglais : les fournisseurs sont à l'étranger. */
export function claim(c: ContainerRow): string | null {
  const bad = c.lines.map((l) => ({ l, g: gaps(l) })).filter(({ g }) => g.missing || g.damaged);
  if (!bad.length) return null;
  const value = bad.reduce((s, { l, g }) => s + (g.missing + g.damaged) * (l.cost_unit ?? 0), 0);
  const priced = bad.every(({ l }) => l.cost_unit != null);
  return [
    `Hello, we unloaded container ${c.number}${c.invoice_ref ? ` (invoice ${c.invoice_ref})` : ''} and found the following differences:`,
    ...bad.map(({ l, g }) => `- ${l.product}, lot ${l.lot ?? '-'}: ${[g.missing && `${g.missing} missing`, g.damaged && `${g.damaged} damaged`].filter(Boolean).join(', ')} (invoiced ${l.expected}, received ${l.received})`),
    ...(priced ? [`Total value: ${value.toLocaleString('en-US')} ${c.currency}.`] : []),
    'Please confirm how you will credit or replace these goods.',
  ].join('\n');
}
