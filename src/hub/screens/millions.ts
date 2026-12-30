/** 323 143 901 → « 323 M », 11 849 663 → « 11,8 M ». Au-delà de 100 millions, plus de décimale : minimum et maximum bougent ensemble, sinon le navigateur refuse et l'écran tombe. */
export const millions = (n: number) => {
  const a = Math.abs(n), d = a >= 1e8 ? 0 : 1;
  return (a >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d })} M` : a >= 1e3 ? `${Math.round(n / 1e3)} k` : String(Math.round(n))).replace(/[\u202f\u00a0]/g, ' ');
};
