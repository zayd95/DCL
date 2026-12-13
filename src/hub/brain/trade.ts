import { fmt } from '../pilot/decisions';
import type { Attachment } from '../attach';

const normalized = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
export const asksTrade = (s: string) =>
  /^(?:CONTROLE(?:R)?|ANALYSE(?:R)?|VERIFIE(?:R)?|AUDIT) (?:LE |CE |DU )?DOSSIER(?: IMPORT| FOURNISSEUR| BANCAIRE)?[.!?]?$/.test(
    normalized(s),
  );
export function tradeGuide(s: string) {
  const q = normalized(s)
    .replace(/[?!]+$/, '')
    .trim();
  if (
    /^(?:COMMENT |QUE FAUT IL )?(?:CONTROLER|VERIFIER) (?:UNE |LA )?TRAITE$/.test(
      q,
    ) ||
    q === 'CONTROLE TRAITE'
  )
    return 'Comparer le tiré, le bénéficiaire, le numéro, l’échéance et le montant avec la facture et la demande. Conserver chaque version. Exiger séparément l’aval de la banque puis le débit et la réception des fonds. Une demande ne vaut pas paiement.';
  if (
    /^(?:COMMENT )?(?:EXPLIQUER |RAPPROCHER )?(?:L )?ECART (?:CA|CHIFFRE D AFFAIRES) (?:ET |VS )?BANQUE$/.test(
      q,
    )
  )
    return 'Aligner période, société et base HT/TTC. Partir des créances d’ouverture, ajouter les factures nettes des avoirs et soustraire les créances de clôture. Isoler avances, compensations et pertes. Pointer les règlements par caisse, banque et mobile, puis les dépôts de caisse sans les recompter. Écarter emprunts et transferts internes. Documenter le résidu sans présumer un détournement.';
  if (/^(?:PARCOURS|CYCLE|SUIVI) (?:D UN |DU )?(?:CONTENEUR|IMPORT)$/.test(q))
    return 'Proforma et conditions → facture et acompte → conteneur, connaissement et certificats → solde et confirmation du fournisseur → bon à délivrer et sortie du port → réception physique par lot → vente ou dépôt-vente → encaissement rapproché. Vérifier à chaque étape la société, la devise, la référence et la pièce datée.';
  if (
    /^(?:COMMENT )?(?:RAPPROCHER|CONTROLER) (?:ODS ET BOXUS|DEUX SOCIETES)$/.test(
      q,
    )
  )
    return 'Rapprocher les deux journaux par facture, lot, bon de livraison et paiement. Identifier séparément importateur, propriétaire, payeur et bénéficiaire. Conserver la dette et la créance en miroir. En consolidation, ne compter qu’une fois la vente externe. Aucun rapprochement sur le seul montant.';
  if (asksTrade(s))
    return 'Joins les pièces du même dossier et écris « Contrôle dossier ». Je vérifierai les références et les montants localement, sans écriture.';
  return null;
}

type Part = { name: string; text: string };
const money = (cents: number) =>
  (cents / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' USD';
function usd(raw?: string) {
  if (!raw || !/^\d{1,3}(?:,\d{3})*\.\d{2}$|^\d+\.\d{2}$/.test(raw))
    return null;
  const cents = Number(raw.replace(/[,.]/g, ''));
  return Number.isSafeInteger(cents) ? cents : null;
}
function francs(raw?: string) {
  if (!raw) return null;
  const amount = Number(raw.replace(/\s/g, ''));
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}
export function inspectTrade(parts: Part[]) {
  const lines = ['**Contrôle documentaire · ' + parts.length + ' pièce(s)**'];
  const invoices = new Map<
    string,
    { total: number; deposit: number; balance: number; container: string }
  >();
  const instruments = new Map<string, Set<number>>();
  const totals = new Map<string, number[]>();
  const promises = new Set<string>();
  let conflict = false;
  for (const { name, text } of parts) {
    const t = normalized(text);
    const note = (message: string) =>
      lines.push('• **' + name + '** · ' + message);
    if (/EXTRAIT TRONQUE|PAGE ILLISIBLE/.test(t)) {
      note('Lecture incomplète. Reprendre la pièce.');
      continue;
    }
    if (/LECTURE INCERTAINE|OCR ·/.test(t))
      note('Transcription OCR à confirmer sur l’original.');
    const ref = t.match(/INVOICE:? (?:NO\.?|NUMBER)\s*:?\s*([A-Z0-9/-]+)/)?.[1];
    const container = t.match(
      /(?:CNTR|CONTAINER NUMBER)\s*:\s*([A-Z]{4}\d{7})/,
    )?.[1];
    if (/LETTER OF UNDERTAKING|ENGAGEMENT DE PAIEMENT/.test(t)) {
      if (ref && container) promises.add(ref + '|' + container);
      note(
        'Engagement ' +
          [ref, container].filter(Boolean).join(' · ') +
          '. Confirmer le paiement, la libération et les frais de retard séparément.',
      );
      continue;
    }
    if (/PROFORMA INVOICE|FACTURE PROFORMA/.test(t)) {
      const rate = t.match(/(\d{1,3})\s*%\s*(?:ADVANCE|ACOMPTE)/)?.[1];
      note(
        'Proforma' +
          (rate ? ' · acompte indiqué ' + rate + ' %' : '') +
          '. À exclure des factures définitives et du stock reçu.',
      );
      continue;
    }
    if (/TOTAL INVOICE VALUE/.test(t)) {
      const total = usd(t.match(/TOTAL INVOICE VALUE\s*\$\s*([\d,.]+)/)?.[1]);
      const deposit = usd(
        t.match(/ADVANCED? PAYMENTS?\s*\(-\)\s*\$?\s*([\d,.]+)/)?.[1],
      );
      const balance = usd(t.match(/BALANCE DUE\s*\$\s*([\d,.]+)/)?.[1]);
      if (
        !ref ||
        !container ||
        total === null ||
        deposit === null ||
        balance === null ||
        total - deposit !== balance ||
        !/\bUSD\b|US DOLLARS/.test(t)
      ) {
        note(
          'Vérifier devise USD, numéro, conteneur et calcul du solde. Pièce écartée.',
        );
        conflict = true;
        continue;
      }
      const key = ref + '|' + container;
      const prior = invoices.get(key);
      if (prior) {
        if (
          prior.total !== total ||
          prior.deposit !== deposit ||
          prior.balance !== balance
        ) {
          note('Versions divergentes pour ' + ref + '. Vérifier l’original.');
          conflict = true;
        } else
          note(
            'Même référence, conteneur et montants · copie possible, comptée une fois.',
          );
        continue;
      }
      if (
        [...invoices].some(
          ([id, x]) => id.startsWith(ref + '|') || x.container === container,
        )
      ) {
        conflict = true;
        note('Référence ou conteneur partagé. Vérifier la ventilation.');
      }
      invoices.set(key, { total, deposit, balance, container });
      note(
        ref +
          ' · ' +
          container +
          ' · ' +
          money(total) +
          ' − ' +
          money(deposit) +
          ' = ' +
          money(balance) +
          ' selon facture.',
      );
      continue;
    }
    if (/MOUVEMENTS DE STOCK/.test(t)) {
      const refs = [...t.matchAll(/\bFAC\s+(FV\d+)\b/g)].map((x) => x[1]);
      note(
        refs.length
          ? refs.length +
              ' lignes de facturation · ' +
              new Set(refs).size +
              ' références distinctes. Séparer reports et entrées. Une sortie ne prouve pas un encaissement.'
          : 'Mouvements à pointer par dépôt, article et pièce.',
      );
      continue;
    }
    if (/BALANCE DES TIERS/.test(t)) {
      note(
        'Balance des tiers · vérifier la date de tirage, les reports et les soldes débiteurs et créditeurs par numéro de compte.',
      );
      continue;
    }
    if (/BILL OF LADING|CONNAISSEMENT/.test(t)) {
      const boxes = t.match(/\b(\d+) CARTONS\b/)?.[1];
      note(
        'Transport' +
          (boxes ? ' · ' + boxes + ' cartons déclarés' : '') +
          '. Recouper le poids net, le numéro du conteneur et le bon de réception.',
      );
      continue;
    }
    const type = /DEMANDE DE TIRAGE/.test(t)
      ? 'Demande'
      : /LETTRE DE CHANGE|BPF\s*:/.test(t)
        ? 'Traite'
        : /FACTURE/.test(t)
          ? 'Facture'
          : '';
    const amount =
      type === 'Demande'
        ? francs(t.match(/\(([\d ]+)\) FRANCS? CFA EN TRAITE/)?.[1])
        : type === 'Traite'
          ? francs(t.match(/BPF\s*:?\s*#?\s*([\d ]+)\s*#?\s*F\s*CFA/)?.[1])
          : type === 'Facture'
            ? francs(t.match(/TOTAL HT EN FRANCS CFA\s*([\d ]+)/)?.[1])
            : null;
    if (amount && type) {
      const id =
        type === 'Traite' ? t.match(/\b(\d{1,5}\/20\d{2})\b/)?.[1] : undefined;
      if (id) {
        const values = instruments.get(id) ?? new Set<number>();
        values.add(amount);
        instruments.set(id, values);
      }
      totals.set(type, [...(totals.get(type) ?? []), amount]);
      note(
        type +
          ' ' +
          (id ?? '') +
          ' · ' +
          fmt(amount) +
          (type === 'Traite'
            ? ' · vérifier bénéficiaire, échéance et aval.'
            : '.'),
      );
      continue;
    }
    if (/SWIFT|REMISE CHEQUE|ORDRE DE VIREMENT/.test(t))
      note(
        'Pièce de règlement · vérifier le sens du flux et le crédit effectif chez le bénéficiaire.',
      );
    else note('Format non reconnu. Vérification manuelle nécessaire.');
  }
  if (invoices.size) {
    if (conflict) lines.push('Total suspendu · dossier à rapprocher.');
    else
      lines.push(
        'Soldes imprimés sur les factures retenues · ' +
          money([...invoices.values()].reduce((n, v) => n + v.balance, 0)) +
          '. Vérifier les paiements postérieurs.',
      );
    for (const key of invoices.keys())
      if (promises.has(key))
        lines.push(
          'Engagement repéré pour ' +
            key.split('|')[0] +
            ' uniquement sur le conteneur cité.',
        );
  }
  for (const [id, values] of instruments)
    if (values.size > 1)
      lines.push(
        'Traite ' +
          id +
          ' · montants divergents, écart ' +
          fmt(Math.max(...values) - Math.min(...values)) +
          '. Identifier la version acceptée. Ne pas cumuler.',
      );
  const bills = totals.get('Facture') ?? [];
  if (bills.length === 1)
    for (const type of ['Demande', 'Traite'])
      for (const value of totals.get(type) ?? []) {
        const gap = Math.abs(value - bills[0]);
        lines.push(
          type +
            ' et facture · ' +
            (gap ? 'écart ' + fmt(gap) : 'même montant') +
            '. Confirmer les parties et la livraison.',
        );
      }
  lines.push(
    'Même dossier et devise à confirmer. Aucun paiement, aval ou mouvement de stock validé.',
  );
  return lines.join('\n');
}

export async function tradeFiles(
  files: Attachment[],
  progress: (s: string) => void,
) {
  const { transcribe } = await import('./reader');
  const parts: Part[] = [];
  const coverage: string[] = [];
  for (const file of files) {
    const text = await transcribe([file], progress, 100000);
    const body = text.split('\n').slice(2).join('\n');
    const report =
      file.kind === 'table' && !body.includes('Extrait tronqué')
        ? await bankCoverage(body)
        : null;
    if (report) coverage.push('**' + file.name + '**\n' + report);
    else parts.push({ name: file.name, text: body });
  }
  return [parts.length ? inspectTrade(parts) : '', ...coverage]
    .filter(Boolean)
    .join('\n\n');
}

// A coverage ratio compares two declared aggregates, not two reconciled ledgers.
export async function bankCoverage(text: string) {
  if (!normalized(text).includes('ENCAISSEMENTS COMMERCIAUX')) return null;
  const x = await import('xlsx');
  const out: string[] = [];
  for (const sheet of text
    .split(/^### Feuille .*?\r?\n/gm)
    .filter((s) => s.trim())) {
    const wb = x.read(sheet, { type: 'string', raw: true });
    const rows = x.utils.sheet_to_json<string[]>(wb.Sheets[wb.SheetNames[0]], {
      header: 1,
      defval: '',
      raw: false,
    });
    const find = (re: RegExp) =>
      rows.filter((r) => re.test(normalized(String(r[0]))));
    const headers = find(/^INDICATEUR$/),
      sales = find(/^CHIFFRE D['’]AFFAIRES.*HT/),
      bank = find(/^ENCAISSEMENTS COMMERCIAUX/),
      gap = find(/^ECART NON RETROUVE/);
    if (headers.length !== 1 || sales.length !== 1 || bank.length !== 1)
      return null;
    const read = (value: string) => {
      const raw = value?.replace(/\s/g, '') ?? '';
      if (/^\d{1,3}(,\d{3}){2,}$/.test(raw))
        return Number(raw.replaceAll(',', ''));
      return /^\d+(?:[.,]0{1,2})?$/.test(raw)
        ? Number(raw.replace(',', '.'))
        : NaN;
    };
    for (let i = 1; i < headers[0].length; i++) {
      const ca = read(sales[0][i]),
        paid = read(bank[0][i]);
      if (!Number.isSafeInteger(ca) || !Number.isSafeInteger(paid) || ca <= 0)
        return null;
      const ratio = ((100 * paid) / ca).toLocaleString('fr-FR', {
        maximumFractionDigits: 2,
      });
      out.push(
        headers[0][i] +
          ' · ' +
          ratio +
          ' % de couverture · CA HT moins encaissements identifiés = ' +
          (ca - paid).toLocaleString('fr-FR') +
          ' (unité du fichier).' +
          (gap.length === 1 && read(gap[0][i]) !== ca - paid
            ? ' Écart déclaré à vérifier.'
            : ''),
      );
    }
  }
  return out.length
    ? out.join('\n') + '\n' + tradeGuide('Écart CA banque')
    : null;
}
