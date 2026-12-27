import React from 'react';
import { supabase } from './supabase';

declare const __BUILD__: string;
const sent = new Set<string>();

/** Note une erreur dans la base pour que l'administrateur la voie. Jamais bloquant, une seule fois par message et par session. */
export function reportError(place: string, error: unknown) {
  const e = error as { message?: string; stack?: string } | undefined;
  const message = String(e?.message ?? error ?? '').slice(0, 400);
  // Coupures de réseau et annulations : normales dans une chambre froide
  if (!message || sent.has(place + message) || sent.size > 40 || /abort|failed to fetch|load failed|networkerror|resizeobserver/i.test(message)) return;
  sent.add(place + message);
  const build = typeof __BUILD__ === 'undefined' ? null : __BUILD__;
  void supabase.rpc('log_error', { p_place: place, p_message: message, p_detail: e?.stack?.slice(0, 2000) ?? null, p_build: build }).then(() => undefined, () => undefined);
}

let watching = false;
export function watchErrors() {
  if (watching) return;
  watching = true;
  window.addEventListener('error', (e) => reportError('page', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => reportError('action', e.reason));
}

/** Un écran qui plante ne bloque plus toute l'app. */
export class Guard extends React.Component<{ place: string; children: React.ReactNode }, { failed: boolean }> {
  declare props: { place: string; children: React.ReactNode };
  declare setState: (s: { failed: boolean }) => void;
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { reportError(this.props.place, error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="h-full flex flex-col items-center justify-center gap-4 p-8 text-center" role="alert">
        <p className="text-body text-text-secondary">Cet écran a rencontré un problème. Il est signalé, et vos données sont intactes.</p>
        <button className="bg-brand text-white rounded-xl px-6 py-3 font-bold" onClick={() => this.setState({ failed: false })}>Réessayer</button>
      </div>
    );
  }
}
