import React from 'react';
import { cx as cn } from './cx';

export const fcfa = (n: number | string | null | undefined) =>
  Math.round(Number(n ?? 0)).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ') + ' FCFA';

export const qty = (n: number | string | null | undefined) =>
  Number(n ?? 0).toLocaleString('fr-FR', { maximumFractionDigits: 2 }).replace(/[\u202f\u00a0]/g, ' ');

export const shortDate = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' }) : '—';

export function Screen({ title, subtitle, right, children }: {
  title: string; subtitle?: string; right?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <div className="hub-screen h-full overflow-y-auto">
      <header className="hub-heading px-5 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-display font-bold text-brand-ink tracking-tight">{title}</h1>
          {subtitle && <p className="text-caption text-text-secondary mt-0.5">{subtitle}</p>}
        </div>
        {right}
      </header>
      <div className="hub-stack px-4 space-y-3">{children}</div>
    </div>
  );
}

export function Card({ className, children, onClick }: { className?: string; children: React.ReactNode; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick}
      className={cn('hub-panel w-full text-left bg-surface-card rounded-2xl p-4', onClick && 'active:scale-[0.99] transition', className)}>
      {children}
    </Tag>
  );
}

export function Button({ variant = 'primary', className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost' | 'danger';
}) {
  return (
    <button {...p}
      className={cn('hub-button rounded-xl px-4 py-3 text-body font-semibold transition active:scale-95 disabled:opacity-50',
        variant === 'primary' && 'bg-brand text-white',
        variant === 'ghost' && 'bg-surface-subtle text-text-primary',
        variant === 'danger' && 'bg-status-danger-bg text-status-danger',
        className)} />
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-caption font-semibold text-text-secondary">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  );
}

const inputCls = 'w-full rounded-xl border border-border-strong bg-surface-card px-3 py-3 text-body text-text-primary focus:outline-none focus:border-border-focus';

export const Input = (p: React.InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cn(inputCls, p.className)} />;

export function Select({ options, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[] }) {
  return (
    <select {...p} className={cn(inputCls, p.className)}>
      <option value="">—</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function Badge({ tone, children }: { tone: 'ok' | 'warn' | 'danger' | 'info' | 'muted'; children: React.ReactNode }) {
  return (
    <span className={cn('inline-block rounded-full px-2.5 py-1 text-label font-semibold',
      tone === 'ok' && 'bg-status-success-bg text-status-success',
      tone === 'warn' && 'bg-status-warning-bg text-status-warning',
      tone === 'danger' && 'bg-status-danger-bg text-status-danger',
      tone === 'info' && 'bg-status-info-bg text-status-info',
      tone === 'muted' && 'bg-surface-subtle text-text-secondary')}>
      {children}
    </span>
  );
}

export const fefoTone = (s?: string | null) =>
  s === 'EXPIRE' || s === 'CRITIQUE' ? 'danger' : s === 'ATTENTION' ? 'warn' : s === 'OK' ? 'ok' : 'muted';

/** `full` : tout l'écran, pour ce qui se lit comme une page. */
export function Sheet({ open, title, onClose, children, full }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode; full?: boolean }) {
  if (!open) return null;
  return (
    <div className="hub-overlay fixed inset-0 z-[600] flex items-end justify-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cn('hub-sheet w-full max-w-[480px] overflow-y-auto bg-surface-card rounded-t-3xl p-5 pb-10 space-y-4', full ? 'hub-sheet-full' : 'max-h-[88dvh]')}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-title font-bold text-brand-ink">{title}</h2>
          <button onClick={onClose} className="text-brand text-body font-semibold px-2 min-h-11">Fermer</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-center text-body text-text-muted py-10">{children}</p>;
}

export function ErrorNote({ error }: { error?: string | null }) {
  if (!error) return null;
  return <p className="rounded-xl bg-status-danger-bg text-status-danger text-body p-3">{error}</p>;
}

/** Choix d'un document : prendre une photo OU choisir un fichier (photo, PDF) déjà sur le téléphone. */
export function useDocPicker(onFile: (f: File) => void, opts: { multiple?: boolean; accept?: string } = {}) {
  const camRef = React.useRef<HTMLInputElement>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [open, setOpen] = React.useState(false);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    setOpen(false);
    for (const f of opts.multiple ? files : files.slice(0, 1)) onFile(f);
  };
  const element = (
    <>
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} />
      <input ref={fileRef} type="file" accept={opts.accept ?? 'image/*,application/pdf'} multiple={opts.multiple} className="hidden" onChange={pick} />
      {open && (
        <div className="hub-overlay fixed inset-0 z-[700] flex items-end justify-center" onClick={() => setOpen(false)}>
          <div className="w-full max-w-[480px] p-3 pb-8 space-y-2" onClick={(e) => e.stopPropagation()}>
            <div className="bg-surface-card rounded-2xl overflow-hidden">
              <button onClick={() => camRef.current?.click()} className="w-full py-4 text-body text-brand font-semibold border-b border-border-default">
                Prendre une photo
              </button>
              <button onClick={() => fileRef.current?.click()} className="w-full py-4 text-body text-brand font-semibold">
                {opts.multiple ? 'Choisir des fichiers (PDF, photos, Excel…)' : 'Choisir un fichier ou une photo'}
              </button>
            </div>
            <button onClick={() => setOpen(false)} className="w-full py-4 bg-surface-card rounded-2xl text-body font-bold text-text-primary">Annuler</button>
          </div>
        </div>
      )}
    </>
  );
  return { open: () => setOpen(true), element };
}

/** Photo de profil (Google) ou initiales. */
export function Avatar({ name, url, size = 40 }: { name?: string | null; url?: string | null; size?: number }) {
  const [broken, setBroken] = React.useState(false);
  const initials = (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
  return url && !broken ? (
    <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)}
      className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />
  ) : (
    <span className="rounded-full bg-brand text-white font-bold flex items-center justify-center shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials}</span>
  );
}
