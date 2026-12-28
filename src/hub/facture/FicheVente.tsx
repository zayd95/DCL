import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ChevronDown, Search, UserPlus } from 'lucide-react';
import { ErrorNote, Input, Sheet, fcfa, qty } from '../ui';
import { supabase, rpc, canManage, canSeeFinance, type Profile } from '../supabase';
import type { Quote } from '../screens/Billing';
import { ChoixSociete, DeQuelleSociete, Pastille, QuiFacture } from './societes';
import { rapprocher } from '../../../backend/rapprocher';
import { direVente, payMethod, venteArgs, type Article, type LigneVente, type Vente } from '../../../backend/vente';

const num = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.')) || 0;
const mesure = (l: Pick<LigneVente, 'unite'>, n: number) => { const u = l.unite === 'piece' ? 'pièce' : l.unite; return u ? `${qty(n)} ${u}${n >= 2 && u !== 'kg' ? 's' : ''}` : qty(n); };
const MODES: Record<string, string> = { especes: ' en espèces', wave: ' par Wave', orange_money: ' par Orange Money', virement: ' par virement', cheque: ' par chèque' };
const date = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
/** Pourquoi la fiche ne peut pas encore être facturée. */
export const manque = (v: Vente) => v.societeDite ? 'Choisis la société' : !v.client ? 'Choisis le client' : v.lignes.some((l) => !l.sku) ? 'Choisis le produit' : v.lignes.some((l) => !(l.qte > 0)) ? 'Indique la quantité'
  : v.lignes.some((l) => l.prixChoix) ? 'Choisis le prix' : v.payeChoix ? 'Précise le paiement' : '';

/** Une vente dans la conversation : client, lignes, total et crédit sur une seule fiche, un seul bouton, une seule facture. */
export function FicheVente({ vente: v, profile, locked, onChange, onDone, onCancel }: {
  vente: Vente; profile: Profile; locked: boolean;
  onChange: (v: Vente) => void; onDone: (reply: string) => void; onCancel: () => void;
}) {
  const [quote, setQuote] = useState<{ key: string; data: Quote } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [liste, setListe] = useState<'client' | number | null>(null);
  const [essai, setEssai] = useState(0);
  const action = useRef(crypto.randomUUID());
  const envoi = useRef(false);

  const payload = useMemo(() => v.lignes.filter((l) => l.sku && l.qte > 0).map((l) => ({ product: l.sku, qty: l.qte, ...(l.prix ? { price: l.prix } : {}), ...(l.societe ? { company: l.societe } : {}) })), [v.lignes]);
  const client = v.nouveau ? '' : v.client;
  const key = JSON.stringify([client, v.depot ?? null, v.societe ?? null, payload]);
  useEffect(() => {
    if (!payload.length) return;
    let stale = false;
    const t = window.setTimeout(() => {
      rpc<Quote>('sale_quote', { p_client: client || null, p_lines: payload, p_depot: v.depot || null, ...(v.societe ? { p_company: v.societe } : {}) })
        .then((data) => { if (!stale) { setQuote({ key, data }); setError(null); } })
        .catch((e) => { if (!stale) setError(`Prix, stock et crédit illisibles : ${(e as Error).message}`); });
    }, 150);
    return () => { stale = true; window.clearTimeout(t); };
  }, [key, essai]); // eslint-disable-line react-hooks/exhaustive-deps

  // Seul un contrôle portant exactement sur ce qui est affiché permet de facturer
  const fresh = !!quote && quote.key === key;
  const q = payload.length && quote ? quote.data : null;
  const lu = (l: LigneVente, i: number) => {
    // Les lignes contrôlées suivent l'ordre des lignes complètes
    const n = v.lignes.slice(0, i).filter((x) => x.sku && x.qte > 0).length;
    const r = l.sku && l.qte > 0 ? q?.lines[n] : undefined;
    return r?.sku === l.sku ? r : undefined;
  };
  const etat = v.lignes.map((l, i) => ({ l, r: lu(l, i) }));
  const aChoisir = fresh && etat.some(({ r }) => r?.choices?.length);
  const rupture = etat.some(({ l, r }) => r && !r.choices?.length && l.qte > Number(r.available));
  const sansPrix = etat.some(({ r }) => r && r.price == null);
  const total = q && fresh ? q.total : null;
  const paye = v.paye ? (v.paye < 0 ? total ?? 0 : v.paye) : 0;
  const trop = total != null && paye > total;
  const parts = fresh ? q?.companies ?? [] : [], incomplet = parts.some((p) => !p.ready);
  // Commande mêlée payée en partie : l'argent est entré dans une seule caisse
  const quiRecoit = parts.length > 1 && total != null && paye > 0 && paye < total;
  const attente = manque(v) || (trop ? 'Le paiement dépasse le total' : aChoisir ? 'Choisis la société' : quiRecoit && !parts.some((p) => p.code === v.payeSociete) ? 'Précise qui a reçu l’argent' : '');
  const bloque = fresh && !q!.ok;
  const credit = !!client && q?.client === client && q.over_limit;
  const finance = canSeeFinance(profile.role) && q?.balance != null;
  const peutForcer = bloque && canManage(profile.role) && !rupture && !sansPrix && !incomplet && !aChoisir;
  const pret = !attente && fresh && !rupture && !sansPrix && (!bloque || peutForcer);
  const echeance = !q ? '' : v.delai ? new Date(Date.now() + v.delai * 86400000).toLocaleDateString('fr-CA', { timeZone: 'Africa/Dakar' }) : q.due_date;
  const aujourdhui = new Date().toLocaleDateString('fr-CA', { timeZone: 'Africa/Dakar' });

  // Une valeur choisie efface le doute qu'elle règle
  const ligne = (i: number, x: Partial<LigneVente> | null) => onChange({ ...v, lignes: x ? v.lignes.map((l, j) => (j === i ? { ...l, ...x, ...('qte' in x ? { quantites: undefined } : {}), ...('prix' in x ? { prixChoix: undefined } : {}) } : l)) : v.lignes.filter((_, j) => j !== i) });
  const payer = (n: number) => { const { payeChoix: _c, paye: _p, ...r } = v; onChange(n ? { ...r, paye: n } : r); };
  // Une ligne change de société : ce qui était dit pour toute la commande ne vaut plus que pour les autres lignes
  const chez = (i: number, code: string) => { const { societe: toutes, societeDite: _d, ...r } = v; onChange({ ...r, lignes: v.lignes.map((l, j) => (j === i ? { ...l, societe: code } : toutes ? { ...l, societe: l.societe ?? toutes } : l)) }); };
  const produit = (i: number, a: Article) => { const { dit: _d, choix: _c, prix: _p, societe: _s, ...l } = v.lignes[i]; setListe(null); onChange({ ...v, lignes: v.lignes.map((x, j) => (j === i ? { ...l, ...a, ...(v.lignes[i].sku ? {} : v.lignes[i].prix ? { prix: v.lignes[i].prix } : {}) } : x)) }); };
  const acheteur = (nom: string, nouveau = false) => { const { dit: _d, choix: _c, approche: _a, nouveau: _n, ...r } = v; setListe(null); onChange({ ...r, client: nom, ...(nouveau ? { nouveau: true } : {}) }); };

  const facturer = async () => {
    if (envoi.current) return;
    envoi.current = true; setBusy(true); setError(null);
    try {
      const { data } = await supabase.auth.getSession();
      const args = venteArgs({ ...v, paye }, bloque);
      const demande = { ...(v.nouveau ? { tool: 'lot_operations', args: { ops: [{ tool: 'creer_client', args: { nom: v.client } }, { tool: 'vente', args }] } } : { tool: 'vente', args }), summary: direVente(v) + (bloque ? ' (malgré le blocage)' : '') };
      const ajout = await supabase.from('assistant_actions').insert({ id: action.current, user_id: data.session?.user.id ?? profile.id, ...demande });
      // Même fiche renvoyée après une coupure : la demande existe déjà
      if (ajout.error && ajout.error.code !== '23505') throw new Error(ajout.error.message);
      if (ajout.error) await supabase.from('assistant_actions').update(demande).eq('id', action.current).eq('status', 'en_attente').is('decided_at', null);
      const { data: r, error: e } = await supabase.functions.invoke('assistant', { body: { action_id: action.current, decision: 'confirm' }, timeout: 40000 });
      if (e) throw new Error('coupure');
      const reply = String(r?.reply ?? '');
      if (r?.ok ?? !reply.startsWith('⚠️')) return onDone(reply);
      action.current = crypto.randomUUID();
      // Client créé mais vente refusée : il existe maintenant, il ne faut pas le recréer
      if (v.nouveau && /✅ Client/.test(reply)) acheteur(v.client);
      setError((reply.split('\n').find((x) => x.startsWith('⚠️')) ?? reply).replace(/^⚠️\s*/, '').replace(/^Opération \d+ i/, 'I').replace('VENTE BLOQUÉE — ', ''));
      setEssai((n) => n + 1);
    } catch (e) {
      const m = (e as Error).message;
      setError(/coupure|fetch|network|load failed|abort|timeout/i.test(m) ? 'Connexion coupée. Touche encore le bouton : la facture ne sera pas faite deux fois.' : m);
    } finally { envoi.current = false; setBusy(false); }
  };

  return (
    <section className="fiche-vente" aria-label="Vente à confirmer" aria-busy={busy}>
      {v.societeDite && <ChoixSociete titre="" dit={v.societeDite} profile={profile} disabled={locked || busy} onChange={(code) => { const { societeDite: _d, ...r } = v; onChange({ ...r, societe: code }); }} />}
      {v.client ? (
        <div className="acheteur">
          <span><small>{v.nouveau ? 'Nouveau client' : 'Facture pour'}</small><b>{v.client}</b>
            {v.approche && v.dit && <small>{v.voix ? 'J’ai entendu' : 'Tu as écrit'} « {v.dit} »</small>}</span>
          <button type="button" disabled={locked || busy} onClick={() => setListe('client')}>Changer</button>
        </div>
      ) : (
        <div className="choix">
          <p><b>Pour quel client ?</b>{v.dit && <small>{v.choix?.length ? `« ${v.dit} » ressemble à :` : `« ${v.dit} » n’est pas dans ta liste.`}</small>}</p>
          {v.choix?.map((c) => <button type="button" key={c} disabled={locked || busy} onClick={() => acheteur(c)}>{c}</button>)}
          <button type="button" className="autre" disabled={locked || busy} onClick={() => setListe('client')}><Search size={16} aria-hidden="true" /> {v.choix?.length ? 'Un autre client' : 'Choisir dans la liste'}</button>
          {v.dit && canSeeFinance(profile.role) && <button type="button" className="autre" disabled={locked || busy} onClick={() => acheteur(v.dit!.replace(/^./, (c) => c.toUpperCase()), true)}><UserPlus size={16} aria-hidden="true" /> Nouveau client « {v.dit} »</button>}
        </div>
      )}

      <ul>
        {etat.map(({ l, r }, i) => {
          const court = r && !r.choices?.length && l.qte > Number(r.available);
          const alertes = (r?.choices?.length ? [] : r?.warnings ?? []).filter((w) => !/^Stock insuffisant|^Prix à saisir/.test(w));
          const edition = l.sku && (open === i || (!(l.qte > 0) && !l.quantites?.length) || (r && r.price == null && !l.prixChoix));
          return (
            <li key={`${l.sku}-${i}`}>
              {!l.sku && !v.client ? <p className="ligne"><span><b>{l.dit ? `« ${l.dit} »` : 'Produit'}</b><small>{l.qte ? `${qty(l.qte)}, ` : ''}à préciser après le client</small></span></p>
              : !l.sku ? (
                <div className="choix">
                  <p><b>{l.qte ? `${qty(l.qte)} × ` : ''}{l.dit ? `« ${l.dit} »` : 'Produit'} : lequel ?</b></p>
                  {l.choix?.map((a) => <button type="button" key={a.sku} disabled={locked || busy} onClick={() => produit(i, a)}>{a.nom}</button>)}
                  <button type="button" className="autre" disabled={locked || busy} onClick={() => setListe(i)}><Search size={16} aria-hidden="true" /> {l.choix?.length ? 'Un autre produit' : 'Choisir dans la liste'}</button>
                  {v.lignes.length > 1 && <button type="button" className="autre" disabled={locked || busy} onClick={() => ligne(i, null)}>Retirer</button>}
                </div>
              ) : (<>
                <button type="button" className="ligne" disabled={locked || busy} aria-expanded={!!edition} aria-label={`Modifier ${l.nom}`} onClick={() => setOpen(open === i ? null : i)}>
                  <span><b>{l.nom}{(q?.companies?.length ?? 0) > 1 && <> <Pastille code={r?.company} /></>}</b><small>{l.qte > 0 ? mesure(l, l.qte) : 'Quantité ?'}{r?.price != null ? ` × ${fcfa(r.price)}` : ''} <ChevronDown size={14} aria-hidden="true" /></small></span>
                  <b className="montant">{r ? fcfa(r.line_total) : ''}</b>
                </button>
                {!(l.qte > 0) && !!l.quantites?.length && <div className="valeurs"><p>Quelle quantité ?</p>
                  {l.quantites.map((n) => <button type="button" key={n} disabled={locked || busy} onClick={() => ligne(i, { qte: n })}>{qty(n)}</button>)}
                  <button type="button" className="autre" disabled={locked || busy} onClick={() => setOpen(i)}>Autre</button></div>}
                {l.qte > 0 && l.prixChoix && <div className="valeurs"><p>Quel prix ?</p>
                  {l.prixChoix.map((n) => <button type="button" key={n} disabled={locked || busy} onClick={() => ligne(i, { prix: n })}>{fcfa(n)}</button>)}
                  {r?.default_price != null && !l.prixChoix.includes(r.default_price) && <button type="button" disabled={locked || busy} onClick={() => ligne(i, { prix: undefined })}>Habituel, {fcfa(r.default_price)}</button>}
                  <button type="button" className="autre" disabled={locked || busy} onClick={() => setOpen(i)}>Autre</button></div>}
                <DeQuelleSociete ligne={fresh ? r : undefined} disabled={locked || busy} onPick={(code) => chez(i, code)} />
                {court && <p className="alerte" role="alert">{Number(r!.available) > 0 ? <>Il en reste {mesure(l, Number(r!.available))}. <button type="button" disabled={locked || busy} onClick={() => ligne(i, { qte: Number(r!.available) })}>Mettre {qty(Number(r!.available))}</button></> : 'Plus de stock.'}</p>}
                {alertes.map((w) => <p key={w} className="alerte">{w}</p>)}
                {edition && <div className="retouche">
                  <label>Quantité<Input inputMode="decimal" defaultValue={l.qte || ''} disabled={locked || busy} onBlur={(e) => { const n = num(e.target.value); if (n > 0 && n !== l.qte) ligne(i, { qte: n }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
                  <label>Prix unitaire<Input inputMode="numeric" defaultValue={l.prix ?? ''} placeholder={r?.default_price ? qty(r.default_price) : 'FCFA'} disabled={locked || busy} onBlur={(e) => { const n = Math.round(num(e.target.value)); if (n !== (l.prix ?? 0) || (n > 0 && l.prixChoix)) ligne(i, { prix: n || undefined }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
                  <button type="button" disabled={locked || busy} onClick={() => { setOpen(null); setListe(i); }}>Autre produit</button>
                  {v.lignes.length > 1 && <button type="button" className="retirer" disabled={locked || busy} onClick={() => { setOpen(null); ligne(i, null); }}>Retirer</button>}
                </div>}
              </>)}
            </li>
          );
        })}
      </ul>

      <QuiFacture parts={parts} vers={q?.to_company} profile={profile} />
      <div className="total"><span><b>Total</b>{v.client && echeance && !(total != null && paye >= total) && <small>{echeance <= aujourdhui ? 'À payer aujourd’hui' : `À payer avant le ${date(echeance)}`}{v.depot ? `, depuis ${v.depot}` : ''}</small>}</span><b>{total == null ? '…' : fcfa(total)}</b></div>

      {v.payeChoix && !manque({ ...v, payeChoix: undefined }) && <div className="valeurs"><p>Combien a-t-il payé ?</p>
        {v.payeChoix.map((n) => <button type="button" key={n} disabled={locked || busy} onClick={() => payer(n)}>{fcfa(n)}</button>)}
        {total != null && <button type="button" disabled={locked || busy} onClick={() => payer(Math.round(total / 2))}>La moitié, {fcfa(Math.round(total / 2))}</button>}
        <button type="button" disabled={locked || busy} onClick={() => payer(-1)}>Tout</button>
        <button type="button" disabled={locked || busy} onClick={() => payer(0)}>Rien encore</button></div>}
      {paye > 0 && <div className="paye"><span>Payé maintenant{MODES[payMethod(v.mode) ?? 'especes']}<small>{trop ? 'Plus que le total' : total == null ? '' : paye < total ? `Reste ${fcfa(total - paye)}` : 'Rien ne reste à payer'}</small></span>
        <span className="montant">{fcfa(paye)}</span><button type="button" disabled={locked || busy} onClick={() => { const { paye: _p, mode: _m, ...r } = v; onChange(r); }}>Retirer</button></div>}
      {quiRecoit && <ChoixSociete titre={`Qui a reçu les ${fcfa(paye)} ?`} value={v.payeSociete} parmi={parts.map((p) => p.code)} profile={profile} disabled={locked || busy} onChange={(code) => onChange({ ...v, payeSociete: code })} />}
      {credit && <div className="credit" role="alert"><AlertTriangle size={18} aria-hidden="true" /><p>
        <b>Crédit dépassé</b>
        {finance ? parts.filter((p) => p.over_limit).map((p) => <span key={p.code}>Il doit déjà {fcfa(p.balance)}{parts.length > 1 || q!.to_company ? ` à ${p.code}` : ''} et sa limite est {fcfa(q!.credit_limit)}. Avec cette facture : {fcfa(Number(p.balance) + p.total)}.</span>) : <span>Voyez avec la direction avant de livrer.</span>}
      </p></div>}
      {!credit && !!client && finance && q!.client === client && q!.overdue > 0 && <p className="retard">Il a {fcfa(q!.overdue)} en retard de paiement.</p>}

      <ErrorNote error={error} />
      {error && !fresh && payload.length > 0 && <button type="button" className="annuler" onClick={() => { setError(null); setEssai((n) => n + 1); }}>Réessayer</button>}
      <button type="button" className={`facturer${peutForcer ? ' quand-meme' : ''}`} disabled={locked || busy || !pret} onClick={() => void facturer()}>
        {busy ? 'Enregistrement…' : attente || (rupture ? 'Stock insuffisant' : sansPrix ? 'Indique le prix' : !fresh ? 'Vérification…' : bloque && !peutForcer ? 'À valider par la direction' : incomplet ? 'Profil à compléter' : `${parts.length > 1 ? `Faire les ${parts.length} factures` : 'Facturer'}${peutForcer ? ' quand même' : ''}`)}
      </button>
      <button type="button" className="annuler" disabled={locked || busy} onClick={onCancel}>Annuler</button>
      {liste !== null && createPortal(<Liste type={liste === 'client' ? 'client' : 'produit'} onClose={() => setListe(null)}
        onPick={(a) => (liste === 'client' ? acheteur(a.nom) : produit(liste, a))} />, document.querySelector('.hub-shell') ?? document.body)}
    </section>
  );
}

/** Toute la liste, avec une recherche qui pardonne les fautes. */
function Liste({ type, onPick, onClose }: { type: 'client' | 'produit'; onPick: (a: Article) => void; onClose: () => void }) {
  const [rows, setRows] = useState<Article[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [texte, setTexte] = useState('');
  useEffect(() => {
    let on = true;
    (async () => {
      const r = type === 'client' ? await supabase.from('clients').select('name').eq('active', true).order('name').limit(2000)
        : await supabase.from('products').select('sku,name,unit_type').eq('active', true).order('name').limit(1000);
      if (!on) return;
      if (r.error) return setError(r.error.message);
      setRows((r.data as { name: string; sku?: string; unit_type?: string }[]).map((x) => ({ sku: x.sku ?? '', nom: x.name, unite: x.unit_type ?? '' })));
    })();
    return () => { on = false; };
  }, [type]);
  const vus = useMemo(() => {
    if (!rows || !texte.trim()) return rows ?? [];
    const direct = rows.filter((x) => x.nom.toLowerCase().includes(texte.trim().toLowerCase()));
    if (direct.length) return direct;
    const r = rapprocher(texte, rows.map((x) => x.nom));
    return rows.filter((x) => x.nom === r.sur || r.choix.includes(x.nom));
  }, [rows, texte]);
  return <Sheet open title={type === 'client' ? 'Quel client ?' : 'Quel produit ?'} onClose={onClose}>
    <Input value={texte} onChange={(e) => setTexte(e.target.value)} placeholder="Chercher" aria-label="Chercher" />
    <ErrorNote error={error} />
    <div className="fiche-liste">{vus.slice(0, 80).map((x) => <button type="button" key={x.sku + x.nom} onClick={() => onPick(x)}>{x.nom}</button>)}
      {rows && !vus.length && <p>Rien à ce nom.</p>}</div>
  </Sheet>;
}
