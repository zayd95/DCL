import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Mic, Square, PackageOpen, Boxes, ScanLine } from 'lucide-react';
import { blank, parseReceipt, receiptSchema, type Draft } from './brain/intake';
import { prepareFile } from './attach';
import './intake.css';
import { Starters, StockLab, type Job } from './StockLab';
import { inspect, sampleSheet, type Source } from './brain/stockStudy';
import { stockQuestion, periodOf, type Topic } from './brain/stockQuestion';
import { readSheet, downloadStudy } from './brain/studyFiles';
import { Paperclip, FileUp } from 'lucide-react';
const demo = inspect(sampleSheet);

const ai = new URLSearchParams(location.search).get('reception-essai') === 'ia';
type Progress = (s: string) => void;
async function extract(body: Record<string, string>, progress: Progress, echo: Progress) {
  const { supabase } = await import('./supabase');
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  if (!token)
    throw Error('Ouvre Depotek avec ton compte Direction sur cette préversion pour activer l’IA.');
  const response = await fetch('/api/oury-intake', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(32000),
  });
  if (!response.ok || !response.body)
    throw Error(
      response.status === 429
        ? 'Patiente une minute avant de réessayer.'
        : 'Lecture IA indisponible. Vérifie ton accès Direction.',
    );
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    pending += value;
    const parts = pending.split('\n');
    pending = parts.pop()!;
    for (const part of parts) {
      const event = JSON.parse(part);
      if (event.progress) progress(event.progress);
      if (event.transcript) echo(event.transcript);
      if (event.topic) return null;
      if (event.draft) return receiptSchema.parse(event.draft);
    }
  }
  throw Error('Lecture interrompue. Réessaie ou complète la fiche.');
}
async function barcode(file: File) {
  const Detector = (window as any).BarcodeDetector;
  if (!Detector) return '';
  const bitmap = await createImageBitmap(file);
  try {
    const codes = await new Detector().detect(bitmap);
    return codes.length === 1 ? String(codes[0].rawValue).trim().toUpperCase() : '';
  } finally {
    bitmap.close();
  }
}
export function IntakeChat({
  sample,
  prepare,
  stock,
  hideStock,
  children,
  active,
  reset,
}: {
  sample: () => Draft;
  prepare: (d: Draft) => void;
  stock: () => void;
  hideStock: () => void;
  children: React.ReactNode;
  active: boolean;
  reset: number;
}) {
  const [job, setJob] = useState<Job>(),
    [source, setSource] = useState<Source>(demo);
  const [report, setReport] = useState('');
  const [pending, setPending] = useState<Topic>(),
    [lang, language] = useState('fr-FR');
  const [rev, increment] = useState(0);
  const start = (topic: Topic, src = source, days = 7) => {
    hideStock();
    setError('');
    setEcho('');
    setJob(undefined);
    increment((v) => v + 1);
    if (!src) {
      setPending(topic);
      return;
    }
    if (src.supplier && (topic === 'transfer' || topic === 'forecast')) {
      setError('Ce bon ne contient pas de stock. Ajoute un inventaire avec les ventes S1 à S4.');
      return;
    }
    setPending(undefined);
    setJob({ topic, src, days });
  };
  const [text, setText] = useState(''),
    [echo, setEcho] = useState(''),
    [error, setError] = useState('');
  const [progress, setProgress] = useState(''),
    [listening, setListening] = useState(false);
  const picker = useRef<HTMLInputElement>(null),
    stop = useRef<() => void>(null),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop.current?.();
    };
  }, []);
  useEffect(() => {
    setEcho('');
    setError('');
    setReport('');
  }, [reset]);
  async function read(source: string | File | Blob) {
    setReport('');
    setJob(undefined);
    setError('');
    setProgress('Lecture en cours…');
    try {
      if (typeof source === 'string') {
        const goal = stockQuestion(source) ?? (periodOf(source) && job ? job.topic : undefined);
        if (goal) {
          start(goal, undefined, periodOf(source) ?? job?.days ?? 7);
          setText('');
          return;
        }
        setEcho(source);
        if (/^(?:voir (?:le )?)?stock\s*\??$/i.test(source)) {
          stock();
          setText('');
          return;
        }
        prepare(ai ? await extract({ text: source }, setProgress, setEcho) : parseReceipt(source));
      } else if (source instanceof File) {
        if (/\.(csv|tsv|xlsx|xls|ods)$/i.test(source.name)) {
          setSource(undefined);
          setEcho('');
          setProgress('Repérage des colonnes…');
          const src = await readSheet(source);
          setSource(src);
          start(pending || 'clean', src);
          setText('');
          return;
        }
        setEcho(source.name);
        setProgress('Lecture du bon…');
        const f = await prepareFile(source);
        if (f.kind !== 'image' && f.kind !== 'pdf') throw Error('Choisis une photo ou un PDF.');
        const code = f.kind === 'image' ? await barcode(source).catch(() => '') : '';
        let d: Draft;
        if (ai && f.kind === 'image') d = await extract({ image: f.data }, setProgress, setEcho);
        else {
          const { transcribe } = await import('./brain/reader');
          const raw = (await transcribe([{ ...f, name: 'Bon' }], setProgress)).split('**Bon**').pop()!;
          if (raw.includes('Extrait tronqué')) throw Error('Document trop long. Envoie un seul bon.');
          d = parseReceipt(raw, true);
        }
        if (/^[A-Z]{4}\d{7}$/.test(code)) {
          if (d.container && d.container !== code)
            throw Error('Le code-barres et le numéro lu diffèrent. Vérifie le conteneur.');
          d.container = code;
        }
        const missing = d.lines.filter((l) => !l.product || !l.lot || !l.expected).length;
        setReport(
          d.lines.length +
            ' ligne' +
            (d.lines.length === 1 ? '' : 's') +
            ' à vérifier · ' +
            missing +
            ' à compléter (produit, lot ou quantité). Comptage physique requis.',
        );
        prepare(d);
      } else {
        if (!source.size || source.size > 2600000) throw Error('Enregistre une note courte et audible.');
        const data = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result).split(',')[1]);
          r.onerror = reject;
          r.readAsDataURL(source);
        });
        let transcript = '';
        const draft = await extract({ audio: data }, setProgress, (t) => {
          transcript = t;
          setEcho(t);
          setText(t);
        });
        const goal = stockQuestion(transcript) ?? (periodOf(transcript) && job ? job.topic : undefined);
        if (goal) start(goal, undefined, periodOf(transcript) ?? job?.days ?? 7);
        else if (draft) prepare(draft);
        else throw Error('Précise la question.');
      }
      setText('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lecture impossible. Réessaie.');
    } finally {
      setProgress('');
    }
  }
  async function mic() {
    if (listening) {
      stop.current?.();
      return;
    }
    setError('');
    try {
      if (ai) {
        setProgress('Ouverture du micro…');
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const close = () => stream.getTracks().forEach((t) => t.stop());
        if (!alive.current) {
          close();
          return;
        }
        try {
          const recorder = new MediaRecorder(stream),
            chunks: Blob[] = [];
          recorder.ondataavailable = (e) => chunks.push(e.data);
          const end = () => {
            if (recorder.state !== 'inactive') recorder.stop();
            close();
          };
          const timer = setTimeout(end, 45000);
          recorder.onstop = () => {
            clearTimeout(timer);
            close();
            stop.current = null;
            setListening(false);
            if (alive.current) void read(new Blob(chunks, { type: recorder.mimeType }));
          };
          stop.current = end;
          recorder.start();
          setListening(true);
        } catch (e) {
          close();
          throw e;
        }
      } else {
        const w = window as any,
          Speech = w.SpeechRecognition || w.webkitSpeechRecognition;
        if (!Speech) throw Error();
        const recognition = new Speech();
        recognition.lang = lang;
        let phrase = '';
        recognition.onresult = (e: any) => {
          phrase = e.results[0][0].transcript;
        };
        recognition.onerror = () => {
          phrase = '';
          setError('Je n’ai pas entendu. Réessaie ou utilise le clavier.');
        };
        recognition.onend = () => {
          stop.current = null;
          setListening(false);
          if (alive.current && phrase) void read(phrase);
        };
        stop.current = () => recognition.stop();
        setListening(true);
        recognition.start();
      }
    } catch {
      setListening(false);
      stop.current = null;
      setError('Micro indisponible. Vérifie les autorisations ou utilise la dictée du clavier.');
    } finally {
      setProgress('');
    }
  }
  return (
    <div className="intake">
      <div className="identity">
        <i /> OURY <small>{ai ? 'IA · Direction' : 'Essai local'}</small>
      </div>
      {!active && !progress && !job && (
        <>
          <h1>Que veux-tu vérifier ?</h1>
          <p>Pose ta question ou joins un bon, une photo ou un inventaire.</p>
          <div className="switcher">
            <button
              disabled={listening}
              aria-pressed={!!source?.sheet.sample}
              onClick={() => {
                setSource(demo);
                setError('');
                if (pending) start(pending, demo);
              }}
            >
              Données d’exemple
            </button>
            <button
              disabled={listening}
              aria-pressed={!source?.sheet.sample}
              onClick={() => {
                hideStock();
                if (source?.sheet.sample) setSource(undefined);
                setError('');
              }}
            >
              Mon fichier
            </button>
          </div>
          {!source?.sheet.sample && (
            <div className="upload">
              <button disabled={listening} onClick={() => picker.current?.click()}>
                <FileUp size={18} />
                {source ? source.sheet.name : 'Choisir un fichier Excel ou CSV'}
              </button>
              {pending && <p>Joins ton fichier pour préparer le plan.</p>}
              <p>
                Une ligne par SKU et dépôt. S1 à S4 sont les ventes en cartons des quatre dernières
                semaines complètes.
              </p>
              <button
                onClick={() => downloadStudy().catch(() => setError('Téléchargement indisponible.'))}
              >
                Modèle Excel
              </button>
            </div>
          )}
          <Starters disabled={listening} onPick={(t) => start(t)} />
          <div className="pills">
            <button disabled={listening} onClick={() => picker.current?.click()}>
              <ScanLine />
              Scanner un bon
            </button>
            <button
              disabled={listening}
              onClick={() => {
                setReport('');
                setError('');
                const d = sample();
                setEcho('Réception d’essai · ' + d.container);
                prepare(d);
              }}
            >
              <PackageOpen />
              Réception fictive
            </button>
            <button disabled={listening} onClick={stock}>
              <Boxes />
              Réceptions
            </button>
          </div>
        </>
      )}
      {!active && job && (
        <StockLab
          key={rev}
          job={job}
          update={setJob}
          close={() => {
            setJob(undefined);
            setError('');
          }}
        />
      )}
      {echo && <div className="bubble">{echo}</div>}
      {progress && (
        <div className="reading" role="status">
          {progress}
        </div>
      )}
      {active && report && <p className="readout">{report}</p>}
      {children}
      <input
        hidden
        ref={picker}
        type="file"
        accept="image/*,application/pdf,.csv,.tsv,.xlsx,.xls,.ods"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void read(f);
        }}
      />
      {error && <p role="alert">{error}</p>}
      {!active && (
        <>
          <form
            className="compose"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim() && !progress && !listening) void read(text.trim());
            }}
          >
            <button
              type="button"
              disabled={!!progress || listening}
              aria-label="Joindre une photo, un PDF ou un tableur"
              onClick={() => picker.current?.click()}
            >
              <Paperclip />
            </button>
            <input
              aria-label="Message à OURY"
              disabled={!!progress || listening}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={listening ? 'Je t’écoute…' : 'Écrire à OURY'}
            />
            {text.trim() ? (
              <button disabled={!!progress} aria-label="Envoyer">
                <ArrowUp />
              </button>
            ) : (
              <button
                type="button"
                disabled={!!progress}
                aria-label={listening ? 'Arrêter' : 'Dicter'}
                onClick={mic}
              >
                {listening ? <Square /> : <Mic />}
              </button>
            )}
          </form>
          <small>
            {ai
              ? 'Photos, texte et voix traités par IA · PDF lu localement'
              : 'Photo et PDF sur cet appareil · dictée du navigateur'}
          </small>
          {!ai && (
            <select
              className="locale"
              aria-label="Langue de dictée du navigateur"
              disabled={listening || !!progress}
              value={lang}
              onChange={(e) => language(e.target.value)}
            >
              <option value="fr-FR">Dictée · Français</option>
              <option value="wo-SN">Wolof · selon le navigateur</option>
              <option value="en-US">Dictée · English</option>
            </select>
          )}
          {!job && (
            <button
              className="manual"
              disabled={listening || !!progress}
              onClick={() => {
                setReport('');
                setEcho('');
                setError('');
                prepare(blank());
              }}
            >
              Saisie manuelle
            </button>
          )}
        </>
      )}
    </div>
  );
}
