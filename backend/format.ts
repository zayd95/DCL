// Formatage partagé (FCFA, dates, briefing) — français, lisible sur téléphone.

export const fcfa = (n: number | string | null | undefined): string => {
  const v = Math.round(Number(n ?? 0));
  return v.toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ") + " FCFA";
};

export const qty = (n: number | string | null | undefined): string =>
  Number(n ?? 0).toLocaleString("fr-FR", { maximumFractionDigits: 2 }).replace(/[\u202f\u00a0]/g, " ");
