// User-authored text only. Nothing here is an instruction to a ledger or a model.
export type Memo = { id: number; text: string; due?: string; done?: boolean };
export type Journal = { next: number; items: Memo[] };
export type Command =
  | { kind: 'list'; query?: string; reminders?: boolean }
  | { kind: 'save'; text: string; due?: string; id?: number }
  | { kind: 'forget'; id: number; reminder: boolean }
  | { kind: 'done'; id: number }
  | { kind: 'help'; message: string };

export const day = (date = new Date()) => date.toISOString().slice(0, 10);
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const addDays = (now: Date, n: number) => day(new Date(+now + n * 86400000));
function resolveDate(s: string, now: Date) {
  const french = s.match(/^(\d\d)\/(\d\d)\/(\d{4})$/);
  if (french) s = [french[3], french[2], french[1]].join('-');
  if (/^\d{4}-\d\d-\d\d$/.test(s)) {
    const d = new Date(s);
    return Number.isFinite(+d) && day(d) === s ? s : undefined;
  }
  const q = fold(s);
  if (['aujourd hui', 'today'].includes(q)) return day(now);
  if (['demain', 'tomorrow'].includes(q)) return addDays(now, 1);
  if (q === 'apres demain') return addDays(now, 2);
  const delta = q.match(/^(?:dans|in) (\d{1,3}) (?:jours?|days?)$/);
  if (delta) return addDays(now, Number(delta[1]));
  const weekdays = [
    'dimanche',
    'lundi',
    'mardi',
    'mercredi',
    'jeudi',
    'vendredi',
    'samedi',
    'sunday',
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
  ];
  const i = weekdays.indexOf(q);
  if (i >= 0) return addDays(now, (i + 7 - now.getUTCDay()) % 7);
}

const when =
  "(?:aujourd['’ ]hui|today|tomorrow|après[- ]demain|demain|(?:dans|in) \\d{1,3} (?:jours?|days?)|\\d{4}-\\d\\d-\\d\\d|\\d\\d/\\d\\d/\\d{4}|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday)";
const front = new RegExp('^(?:le |on )?(' + when + ')(?:[, :]+)(.+)$', 'i');
const back = new RegExp('^(.+?) (?:le |on )?(' + when + ')$', 'i');
const help: Command = {
  kind: 'help',
  message:
    'Quel jour et pour quoi ? Précise une date et le sujet du rappel, avec une heure de Dakar si nécessaire. Les rappels apparaissent dans OURY à l’ouverture.',
};

export function memoryCommand(input: string, now = new Date()): Command | undefined {
  const q = input
    .trim()
    .replace(/^(?:peux[- ]tu |please |tu peux )/i, '')
    .replace(/[?!]+$/, '')
    .trim();
  if (
    /^(?:mes notes|ma mémoire|que sais[- ]tu de moi|qu.as[- ]tu retenu|rappelle[- ]moi mes notes|lis mes notes|my notes|what do you remember)\.?$/i.test(
      q,
    )
  )
    return { kind: 'list' };
  if (
    /^(?:mes rappels|mes engagements|qu.ai[- ]je à faire|my reminders|montre[- ]moi mes rappels)\.?$/i.test(q)
  )
    return { kind: 'list', reminders: true };
  const find = q.match(
    /^(?:mes notes sur|qu.as[- ]tu retenu sur|cherche dans mes notes|my notes (?:on|about)) (.+?)\.?$/i,
  );
  if (find) return { kind: 'list', query: find[1] };
  const remove = q.match(
    /^(?:oublie|supprime|forget|delete) (?:la |le )?(note|rappel|reminder) #?(\d+)\.?$/i,
  );
  if (remove) return { kind: 'forget', reminder: remove[1].toLowerCase() !== 'note', id: Number(remove[2]) };
  const done = q.match(
    /^(?:termine le rappel|rappel|done reminder|mark reminder) #?(\d+)(?: fait| terminé| done)?\.?$/i,
  );
  if (done && /termine|fait|terminé|done/i.test(q)) return { kind: 'done', id: Number(done[1]) };
  const edit = q.match(
    /^(?:corrige|modifie|change|update|edit) (?:la |le )?(note|rappel|reminder) #?(\d+)(?:\s*[:–-]\s*| +)(.+)$/i,
  );
  const note = q.match(
    /^(?:retiens que|mémorise que|souviens[- ]toi que|note pour moi|rappelle[- ]toi que|garde en mémoire que|remember that|remember to note|make a note that)\s+(.+)$/i,
  );
  if (note) return { kind: 'save', text: note[1] };
  if (edit && edit[1].toLowerCase() === 'note') return { kind: 'save', id: Number(edit[2]), text: edit[3] };
  const reminder = q.match(/^(?:rappelle[- ]moi|pense à me rappeler|remind me|crée un rappel)\s+(.+)$/i);
  if (!reminder && !edit) return;
  let body = (edit?.[3] || reminder![1]).replace(/\.$/, '');
  // Clock time is always Dakar (UTC). Never infer AM/PM from a bare number.
  const times = [...body.matchAll(/(?:^|\s)(?:(?:à|at)\s+)?(\d{1,2})(?:h(\d{2})?|:(\d{2}))(?![\w:])/gi)];
  let at = '';
  if (times.length) {
    if (times.length !== 1 || /\b(?:am|pm)\b/i.test(body)) return help;
    const [raw, h, hm, mm] = times[0];
    const minutes = hm || mm || '00';
    if (+h > 23 || +minutes > 59) return help;
    at = 'T' + h.padStart(2, '0') + ':' + minutes;
    body = body.replace(raw, ' ').trim().replace(/\s+/g, ' ');
  }
  const first = body.match(front),
    last = body.match(back);
  if (!first && !last) {
    // A request to recall a fact should still reach the conversation or ledger.
    if (
      !edit &&
      /^(?:combien|quell?e?s?|qui|comment|pourquoi|ce que|le solde|la dette|le stock|what|how|when|who)\b/i.test(
        body,
      )
    )
      return;
    return help;
  }
  const due = resolveDate(first?.[1] || last![2], now);
  const text = (first?.[2] || last![1]).replace(/^(?:de |d['’]|to )/i, '').trim();
  if (
    !due ||
    due < day(now) ||
    (at && due + at <= now.toISOString().slice(0, 16)) ||
    !text ||
    /\b(?:\d{1,2}\s*(?:heures?|hours?|h|:)\s*\d{0,2}|midi|minuit|am|pm)\b/i.test(text) ||
    front.test(text) ||
    back.test(text)
  )
    return help;
  return { kind: 'save', text, due: due + at, id: edit ? Number(edit[2]) : undefined };
}

export function matching(items: Memo[], query: string) {
  const needle = fold(query);
  return needle ? items.filter((m) => (' ' + fold(m.text) + ' ').includes(' ' + needle + ' ')) : [];
}
export function upcoming(items: Memo[]) {
  return items.filter((m) => m.due && !m.done).sort((a, b) => a.due!.localeCompare(b.due!) || a.id - b.id);
}
export function describe(m: Memo) {
  return (
    (m.due
      ? 'Rappel ' + m.id + ' · ' + m.due.replace('T', ' à ') + (m.done ? ' · terminé' : '')
      : 'Note ' + m.id) +
    ' · ' +
    m.text
  );
}

export function applyMemory(state: Journal, cmd: Command, account = false): string {
  const location = account ? 'ton compte' : 'ce navigateur';
  if (cmd.kind === 'help') return cmd.message;
  if (cmd.kind === 'list') {
    const rows = cmd.reminders
      ? upcoming(state.items)
      : cmd.query
        ? matching(state.items, cmd.query)
        : state.items;
    return rows.length
      ? 'Mémoire de ' + location + ' · à vérifier\n' + rows.map(describe).join('\n')
      : 'Aucun élément correspondant dans ' + location + '.';
  }
  const current = state.items.find((m) => m.id === cmd.id);
  if (cmd.id !== undefined && !current) return 'Numéro inconnu. Consulte tes notes.';
  if (cmd.kind === 'forget') {
    if (!!current?.due !== cmd.reminder) return 'Vérifie le numéro et le type avant suppression.';
    state.items = state.items.filter((m) => m.id !== cmd.id);
    return 'Élément supprimé de la mémoire de ' + location + '.';
  }
  if (cmd.kind === 'done') {
    if (!current?.due) return 'Ce numéro ne correspond pas à un rappel.';
    current.done = true;
    return 'Rappel terminé. Aucun versement ni mouvement enregistré.';
  }
  if (cmd.kind !== 'save') throw Error();
  if (current && !!current.due !== !!cmd.due) return 'Précise le bon type, note ou rappel.';
  const text = cmd.text.trim();
  if (!text || text.length > 300 || /[\r\n]/.test(text))
    return 'Garde une seule ligne de 300 caractères maximum.';
  if (
    /\b(?:mot de passe|code pin|password|cle api|api key|numero de carte|secret|cvv|otp)\b/.test(fold(text))
  )
    return 'Garde les codes et secrets hors de la mémoire.';
  const duplicate = state.items.find(
    (m) => m.id !== cmd.id && !m.done && m.due === cmd.due && m.text.toLowerCase() === text.toLowerCase(),
  );
  if (duplicate) return 'Déjà en mémoire · ' + describe(duplicate);
  if (!current && state.items.length >= 50)
    return 'Mémoire pleine. Supprime une note ou un rappel avant de continuer.';
  const item = { id: current?.id ?? state.next++, text, due: cmd.due };
  if (current) state.items[state.items.indexOf(current)] = item;
  else state.items.push(item);
  return (
    describe(item) +
    '\n' +
    (current ? 'Modification conservée' : 'Conservé') +
    (account ? ' dans ton compte.' : ' dans ce navigateur uniquement.') +
    (item.due ? ' Consulte tes notes pour ajouter une alerte à ton agenda.' : '')
  );
}

// Resolve only an explicit reminder about the client just looked up.
// Do not infer identity from prose, a draft, a file or a previous session.
export function bindReminder(cmd: Command, client?: string): Command {
  if (cmd.kind !== 'save' || !cmd.due || cmd.id !== undefined) return cmd;
  const action = cmd.text
    .replace(/^(?:le |la |l['’])(relancer|rappeler|appeler|contacter)\b/i, '$1 ce client')
    .replace(/^(?:lui )?(écrire|envoyer)\b/i, (s, verb) => (/^lui /i.test(s) ? verb + ' à ce client' : s))
    .replace(/^(call|contact|follow up with|remind) (?:him|her|them)\b/i, '$1 this client');
  const reference = /\b(?:ce client|cette cliente|this client|this customer)\b/i;
  if (!reference.test(action)) return cmd;
  if (!client) return { kind: 'help', message: 'De quel client s’agit-il ? Indique son nom dans le rappel.' };
  return { ...cmd, text: action.replace(reference, () => client) };
}
