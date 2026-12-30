import React from 'react';
import './reglages.css';

/** Un champ dans une carte : son nom au-dessus, sa valeur en grand. */
export const Champ = ({ nom, ...p }: { nom: string } & React.InputHTMLAttributes<HTMLInputElement>) => <label className="rg-champ"><span>{nom}</span><input {...p} /></label>;
export function Choix({ nom, options, ...p }: { nom: string; options: { value: string; label: string }[] } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const inconnu = p.value && !options.some((o) => o.value === p.value) ? [{ value: String(p.value), label: String(p.value) }] : [];
  return <label className="rg-champ"><span>{nom}</span><select {...p}>{[...inconnu, ...options].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
}
