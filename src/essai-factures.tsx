// Page d'essai, données inventées : aucune requête ne quitte la page.
import './index.css';
const S: Record<string, string> = { company_name: 'Exemple Import SARL' };
const P = { name: 'Cuisses de poulet 10 kg', unit_type: 'carton' };
const INV = { id: 'i1', number: 'DEMO-2026-00001', kind: 'vente', issue_date: '2026-12-27', due_date: '2027-01-26', status: 'partielle', total_xof: 1390000, paid_xof: 500000, notes: null, clients: { name: 'Supermarché Exemple', phone: '770000000' } };
const T: Record<string, unknown> = {
  invoices: INV, payments: [{ id: 'p1', amount_xof: 500000, method: 'wave', paid_at: '2026-12-27T10:00:00Z', reference: null }],
  invoice_lines: [{ description: '', qty: 50, unit_price_xof: 24800, product_id: 'a', products: { name: 'Foie de bœuf 20 kg', unit_type: 'carton' }, lots: { lot_number: 'FB-0921' } }, { description: '', qty: 10, unit_price_xof: 15000, product_id: 'b', products: P, lots: null }],
};
window.fetch = (async (u: RequestInfo | URL, o?: RequestInit) => {
  const p = String(u instanceof Request ? u.url : u), t = p.match(/rest\/v1\/([a-z_/]+)/)?.[1] ?? '';
  let r: unknown = T[t] ?? [];
  if (t === 'app_settings') r = Object.entries(S).map(([key, value]) => ({ key, value }));
  if (t === 'rpc/set_setting') { const b = JSON.parse(String(o?.body)); S[b.p_key] = b.p_value; r = null; }
  return new Response(JSON.stringify(r), { status: 200, headers: { 'content-type': 'application/json' } });
}) as typeof fetch;
const { useState } = await import('react');
const { createRoot } = await import('react-dom/client');
const { CarteFacture } = await import('./hub/facture/CarteFacture');
const { Entreprise } = await import('./hub/screens/Entreprise');
function logo() { // un logo inventé, dessiné ici, donné au vrai bouton « Ajouter votre logo »
  const c = document.createElement('canvas'); c.width = 900; c.height = 700; const g = c.getContext('2d')!;
  g.fillStyle = '#c2410c'; g.beginPath(); g.arc(450, 280, 190, 0, 7); g.fill(); g.fillStyle = '#0f766e'; g.fillRect(200, 520, 500, 70);
  c.toBlob((b) => { const i = document.querySelector<HTMLInputElement>('input[type=file]')!, d = new DataTransfer(); d.items.add(new File([b!], 'logo.png', { type: 'image/png' })); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); });
}
// Applique à l'écran les règles d'impression, pour les regarder
const impression = () => { document.body.style.width = '794px'; for (const f of document.styleSheets) { const v = (l: CSSRuleList) => { for (const r of l) { if (r instanceof CSSMediaRule && /print/.test(r.media.mediaText)) r.media.mediaText = 'all'; else if ('cssRules' in r) v((r as CSSMediaRule).cssRules); } }; try { v(f.cssRules); } catch { /* autre origine */ } } };
document.addEventListener('keydown', (e) => { if (e.key === 'F2') impression(); });
function Page() {
  const [n, setN] = useState(0), [v, setV] = useState('chat'), [msg, setMsg] = useState('');
  return <div className="hub-shell bg-surface-page min-h-dvh p-4 space-y-4">
    <div className="flex gap-2">{['chat', 'reglages'].map((x) => <button key={x} className="min-h-11 px-3 rounded-xl bg-surface-subtle" onClick={() => setV(x)}>{x}</button>)}{v === 'reglages' && <button className="min-h-11 px-3 rounded-xl bg-surface-subtle" onClick={logo}>logo inventé</button>}<span>{msg}</span></div>
    {v === 'chat' ? <div key={n} className="rounded-2xl bg-surface-card p-4 text-body"><p>✅ Facture {INV.number} : 1 390 000 FCFA pour Supermarché Exemple.</p><CarteFacture numero={INV.number} profile={{ id: 'u', role: 'admin', full_name: 'Essai' } as never} /></div>
      : <Entreprise onSaved={() => { setN(n + 1); setMsg('enregistré'); setV('chat'); }} />}
  </div>;
}
createRoot(document.getElementById('root')!).render(<Page />);
