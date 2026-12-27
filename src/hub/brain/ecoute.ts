import { enSuspens } from '../../../backend/parole';

/** Recolle deux morceaux d'une même phrase. Un morceau qui reprend le précédent en entier le remplace : rien n'est compté deux fois. */
export function recoller(morceaux: string[]): string {
  const nu = (s: string) => s.toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
  return morceaux.map((m) => m.trim()).filter(Boolean).reduce<string[]>((l, m) => {
    const avant = l.at(-1);
    if (avant && ` ${nu(m)} `.startsWith(` ${nu(avant)} `)) l[l.length - 1] = m; else l.push(m);
    return l;
  }, []).join(' ').replace(/(?:\.{3}|…|(?<!\d)\.)\s+(?=\p{Ll})/gu, ' ').trim();
}

/** Silence accepté avant de répondre : court quand la phrase est finie, long après « et… », « pour le… », « euh… ». */
export const patience = (texte: string): number => (enSuspens(texte) ? 3500 : 250);

/**
 * L'oreille d'OURY. La parole arrive par morceaux, parfois dans le désordre : ils sont remis dans l'ordre où ils ont été dits,
 * et la phrase ne part que lorsque la personne a fini.
 */
export function ecoute(phrase: (texte: string) => void, partiel: (texte: string) => void = () => {}, attente = patience) {
  let morceaux: { id: string; texte?: string }[] = [];
  let parle = false;
  let timer: ReturnType<typeof setTimeout> | undefined, secours: ReturnType<typeof setTimeout> | undefined;
  const lu = () => recoller(morceaux.map((m) => m.texte ?? ''));
  function envoyer() {
    clearTimeout(timer); clearTimeout(secours);
    const texte = lu();
    morceaux = [];
    if (texte) phrase(texte);
  }
  function voir() {
    clearTimeout(timer);
    if (parle || !morceaux.length) return;
    // Transcription perdue : après six secondes, ce qui a été entendu part quand même
    if (morceaux.some((m) => m.texte === undefined)) { clearTimeout(secours); secours = setTimeout(envoyer, 6000); return; }
    clearTimeout(secours);
    const texte = lu();
    if (!texte) { morceaux = []; return; }
    timer = setTimeout(envoyer, attente(texte));
  }
  return {
    debut(id?: string) { parle = true; clearTimeout(timer); clearTimeout(secours); const k = id ?? `m${morceaux.length}`; if (!morceaux.some((m) => m.id === k)) morceaux.push({ id: k }); },
    fin(id?: string) { parle = false; if (id && !morceaux.some((m) => m.id === id)) morceaux.push({ id }); voir(); },
    texte(id: string, dit: string) {
      const m = morceaux.find((x) => x.id === id) ?? morceaux.find((x) => x.texte === undefined && /^m\d+$/.test(x.id));
      if (m) m.texte = dit.trim(); else morceaux.push({ id, texte: dit.trim() });
      const deja = lu();
      if (deja) partiel(deja);
      voir();
    },
    parle: () => parle || morceaux.length > 0,
    stop() { clearTimeout(timer); clearTimeout(secours); morceaux = []; },
  };
}
