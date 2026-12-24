// No messaging credentials or send capability. Only customer-facing text
// is copied. Keep the evidence and the internal client name in Depotek.
export function reminderDraft(name: string, balance: unknown, overdue: unknown, english = false) {
  function amount(raw: unknown) {
    if (typeof raw !== 'string' && typeof raw !== 'number') return NaN;
    return /^\d+$/.test(String(raw)) ? Number(raw) : NaN;
  }
  const due = amount(balance);
  const late = amount(overdue);
  if (!Number.isSafeInteger(due) || !Number.isSafeInteger(late) || late > due) {
    return { text: 'Solde ou échéance à vérifier dans Créances. Aucun message préparé.' };
  }
  if (!due) return { text: 'Depotek · Créances · ' + name + '\nCompte soldé. Aucune relance à préparer.' };
  const money = (n: number) => n.toLocaleString(english ? 'en-US' : 'fr-FR') + (english ? ' CFA' : ' F CFA');
  const text = 'Depotek · Créances · ' + name + '\n' +
    (late ? money(late) + ' échus sur ' + money(due) + ' de solde.' :
      money(due) + ' de solde. Aucune échéance dépassée.') + '\nBrouillon WhatsApp · rien envoyé';
  const reminder = english
    ? late
      ? 'Hello, our records show an overdue amount of ' + money(late) + '. Could you confirm when we can expect payment? If you have already paid, please share the reference so we can check. Thank you.'
      : 'Hello, I’m following up on the outstanding balance of ' + money(due) + '. Could you confirm your planned payment date? Thank you.'
    : late
      ? 'Bonjour, sauf erreur de notre part, le montant arrivé à échéance est de ' + money(late) + '. Pouvez-vous me confirmer la date de règlement prévue ? Si vous avez déjà réglé, merci de me transmettre la référence pour vérification.'
      : 'Bonjour, je reviens vers vous au sujet du solde de ' + money(due) + '. Pour notre suivi, pouvez-vous me confirmer la date de règlement prévue ? Merci beaucoup.';
  return { text, reminder };
}
