import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, Download, FileText, Mic, Pencil, RotateCcw, Share2 } from 'lucide-react';
import { begin, externalChange, find, fresh, issue, message, money, sample, total, type Draft } from './model';
import { invoiceFile } from './pdf';
import './invoice-demo.css';

type Recognition = {
  lang: string; start(): void; abort(): void;
  onresult?: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror?: () => void; onend?: () => void;
};

function Logo() {
  return <svg aria-label="Logo fictif de l’émetteur" role="img" viewBox="0 0 44 44" width="44" height="44">
    <rect width="44" height="44" rx="11" fill="#11376b" />
    <path d="M9 32 22 10 35 32Z" fill="#fff" />
  </svg>;
}

function Lines({ draft }: { draft: Draft }) {
  return <div className="billing-demo-line">
    <div><strong>{sample.product}</strong><small>{draft.quantity} feuilles · {money(draft.price)} l’unité</small></div>
    <strong>{money(total(draft))}</strong>
  </div>;
}

export default function InvoiceDemo() {
  const [state, setState] = useState(fresh);
  const [input, setInput] = useState('');
  const [last, setLast] = useState('');
  const [editing, setEditing] = useState(false);
  const [camera, setCamera] = useState(false);
  const [notice, setNotice] = useState('');
  const [pdf, setPdf] = useState<{ file: File; url: string } | null>(null);
  const recognition = useRef<Recognition | null>(null);
  useEffect(() => () => recognition.current?.abort(), []);
  useEffect(() => {
    const inv = state.issued;
    if (!inv) { setPdf(null); return; }
    let disposed = false;
    let url: string | undefined;
    invoiceFile(inv).then(file => {
      if (!disposed) {
        url = URL.createObjectURL(file);
        setPdf({ file, url });
      }
    }).catch(() => { if (!disposed) setNotice('Le PDF n’a pas pu être généré. Réessaie la démo.'); });
    return () => { disposed = true; if (url) URL.revokeObjectURL(url); };
  }, [state.issued]);
  const send = (line: string) => {
    if (!line.trim()) return;
    setLast(line);
    setInput('');
    setEditing(false);
    setNotice('');
    setState(s => message(s, line));
  };
  const voice = () => {
    if (recognition.current) { recognition.current.abort(); return; }
    const host = window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Speech = host.SpeechRecognition || host.webkitSpeechRecognition;
    if (!Speech) { setNotice('Dictée navigateur indisponible. Utilise le micro du clavier ou écris.'); return; }
    try {
      const mic = new Speech();
      recognition.current = mic;
      mic.lang = 'fr-FR';
      mic.onresult = e => {
        const transcript = Array.from(e.results).map(row => row[0]?.transcript || '').join(' ').trim();
        if (transcript) { setInput(transcript); setNotice('Relis la dictée, puis envoie-la à OURY.'); }
      };
      mic.onerror = () => setNotice('Micro indisponible. Tu peux écrire ta demande.');
      mic.onend = () => { recognition.current = null; setCamera(false); };
      mic.start(); setCamera(true);
    } catch { recognition.current = null; setCamera(false); setNotice('Impossible d’ouvrir le micro.'); }
  };
  const reset = () => {
    recognition.current?.abort(); setLast(''); setInput(''); setEditing(false); setNotice(''); setPdf(null); setState(fresh());
  };
  const card = state.showIssued ? state.issued : state.draft;
  const issued = state.showIssued && state.issued;
  const shareable = pdf && typeof navigator.share === 'function' && navigator.canShare?.({files:[pdf.file]});
  const canIssue = Boolean(state.draft && (state.draft.revision !== state.revision || state.draft.quantity <= state.draft.stock));
  return <div className="billing-demo">
    <header className="billing-demo-top">
      <a className="billing-demo-brand" href={window.location.pathname}><FileText size={18} /> <b>Depotek</b></a>
      <span>Préversion · données fictives</span>
      <button type="button" onClick={reset} aria-label="Réinitialiser la démo"><RotateCcw size={17} /><span>Recommencer</span></button>
    </header>
    <main className="billing-demo-main">
      <div className="billing-demo-intro">
        <span className="billing-demo-kicker">OURY / FACTURATION</span>
        <h1>Facturer dans OURY.</h1>
        <p>Une carte à relire. Un bouton pour émettre. Le PDF revient au même endroit.</p>
      </div>
      <section className="billing-demo-chat" aria-label="Conversation de facturation">
        {last && <p className="billing-demo-request">{last}</p>}
        {!card && <div className="billing-demo-start">
          <h2>{state.issued ? 'Retrouve la facture émise' : 'Essaie avec une vente fictive'}</h2>
          <button type="button" onClick={() => { if(state.issued) setState(find); else { setLast('Facture 5 feuilles à Moussa à 45 000 F'); setState(begin); } }}>
            {state.issued ? 'Retrouver la facture' : 'Facture 5 feuilles à Moussa à 45 000 F'} <ArrowUp size={16} />
          </button>
        </div>}
        {card && <article className="billing-demo-card" aria-label={issued ? 'Facture de démonstration' : 'Brouillon de facture'}>
          <header className="billing-demo-card-top">
            <div className="billing-demo-company"><Logo /><div><span className="billing-demo-kicker">ÉMETTEUR FICTIF</span><b>{sample.company}</b></div></div>
            <span className={'billing-demo-pill' + (issued ? ' issued' : '')}>{issued ? 'Émise · démo' : 'Brouillon'}</span>
          </header>
          <div className="billing-demo-card-main">
            <div className="billing-demo-details">
              <div><small>Client</small><b>{sample.client}</b></div><div><small>{issued ? 'Numéro' : 'Dépôt'}</small><b>{issued ? issued.number : sample.depot}</b></div>
            </div>
            <Lines draft={card}/>
            {!issued && <div className={card.quantity <= card.stock ? 'billing-demo-stock' : 'billing-demo-stock short'}>
              <span>Stock simulé · {sample.depot}</span><strong>{card.quantity <= card.stock ? `${card.stock} → ${card.stock-card.quantity} feuilles` : `Seulement ${card.stock} feuilles disponibles`}</strong>
            </div>}
            {issued && <div className="billing-demo-stock"><span>Règlement</span><strong>Non réglée</strong></div>}
            <div className="billing-demo-total"><span>{issued ? 'Reste à payer' : 'Total'}</span><strong>{money(total(card))}</strong></div>
            {!issued && editing && <div className="billing-demo-edit">
              <button type="button" onClick={() => send('mets 4 feuilles')}>Mettre 4 feuilles</button>
              <button type="button" onClick={() => send('mets le prix à 42 000 F')}>Mettre 42 000 F / feuille</button>
              <button type="button" onClick={() => { setInput(''); document.getElementById('demo-ask')?.focus(); }}>Autre correction</button>
            </div>}
            {!issued ? <div className="billing-demo-actions">
              <button type="button" className="billing-demo-secondary" onClick={() => setEditing(x => !x)} aria-expanded={editing}><Pencil size={16} /> Modifier</button>
              <button type="button" className="billing-demo-primary" disabled={!canIssue} onClick={() => { setEditing(false); setNotice(''); setState(x => issue(x, new Date().toISOString())); }}><Check size={17}/>{state.review ? 'Émettre après vérification' : 'Émettre la facture'}</button>
            </div> : <div className="billing-demo-actions">
              {pdf ? <>
                <a className="billing-demo-secondary" href={pdf.url} target="_blank" rel="noreferrer"><FileText size={16} /> Ouvrir</a>
                <a className="billing-demo-primary" href={pdf.url} download={pdf.file.name}><Download size={16} /> Télécharger le PDF</a>
                {shareable && <button type="button" className="billing-demo-secondary" onClick={() => {
                  navigator.share({ files:[pdf.file],title:issued.number }).catch(e => { if(e.name !== 'AbortError') setNotice('Partage indisponible. Télécharge le PDF.'); });
                }}><Share2 size={16}/> Partager</button>}
              </> : <small>Préparation du PDF…</small>}
            </div>}
          </div>
        </article>}
        {(notice || state.notice) && <p className="billing-demo-notice" role="status">{notice || state.notice}</p>}
        <form onSubmit={e => {e.preventDefault(); send(input);}} className="billing-demo-input">
          <label htmlFor="demo-ask" className="sr-only">Écrire à OURY</label>
          <input id="demo-ask" value={input} onChange={e => setInput(e.target.value)} placeholder={state.draft ? 'Ex. mets 4 feuilles' : 'Écrire à OURY'} maxLength={140}/>
          <button type="button" onClick={voice} aria-label={camera ? 'Arrêter la dictée' : 'Dicter une demande'} aria-pressed={camera}><Mic size={19}/></button>
          <button className="billing-demo-send" type="submit" disabled={!input.trim()} aria-label="Envoyer"><ArrowUp size={19}/></button>
        </form>
        <footer className="billing-demo-sandbox">
          <span>Aucune connexion aux données réelles. La démo se réinitialise en rechargeant.</span>
          {state.draft && <button type="button" onClick={() => setState(externalChange)}>Simuler un changement de stock</button>}
        </footer>
      </section>
    </main>
  </div>;
}
