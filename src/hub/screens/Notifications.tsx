import React, { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { Alerts } from '../icons';
import { supabase, rpc, type Profile } from '../supabase';
import { Button, ErrorNote, Badge } from '../ui';
import './reglages.css';

const toKey = (base64url: string) => {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

/** Réglages des alertes du moteur : notifications iPhone et Telegram. */
export function NotificationSettings({ profile, onChange }: { profile: Profile; onChange: () => void }) {
  const [pushOn, setPushOn] = useState(false);
  const [bot, setBot] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  useEffect(() => {
    supabase.from('app_settings').select('value').eq('key', 'telegram_bot').maybeSingle().then(({ data }) => setBot(data?.value ?? null));
    if (pushSupported) {
      navigator.serviceWorker.ready.then((reg) => reg.pushManager.getSubscription()).then((s) => setPushOn(!!s)).catch(() => {});
    }
  }, [pushSupported]);

  const enablePush = async () => {
    setBusy(true); setError(null);
    try {
      const key = await rpc<string | null>('vapid_public_key', {});
      if (!key) throw new Error('Le moteur prépare les clés de notification. Réessaie dans une minute.');
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications refusées dans les réglages du téléphone.');
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(key) });
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      await supabase.from('push_subscriptions').delete().eq('endpoint', j.endpoint);
      const { error } = await supabase.from('push_subscriptions')
        .insert({ user_id: profile.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
      if (error) throw error;
      setPushOn(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const disablePush = async () => {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
      await sub.unsubscribe();
    }
    setPushOn(false);
  };

  const linkTelegram = async () => {
    setError(null);
    const c = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 6).toUpperCase();
    await supabase.from('telegram_links').delete().eq('user_id', profile.id);
    const { error } = await supabase.from('telegram_links').insert({ code: c, user_id: profile.id });
    if (error) { setError(error.message); return; }
    setCode(c);
  };

  return (
    <div className="space-y-4">
      <p className="rg-aide">OURY surveille ton stock, tes lots et tes paiements, et te prévient même quand l’app est fermée.</p>
      <div className="rg-carte"><div className="p-4 space-y-3">
        <div className="flex items-center gap-3"><span className="rg-icone"><Alerts size={20} /></span><h3 className="flex-1 text-body font-bold">Sur ce téléphone</h3>{pushOn && <Badge tone="ok">Activées</Badge>}</div>
        {!pushSupported || (isIOS() && !isInstalled()) ? (
          <p className="rg-aide !p-0">Sur iPhone : ouvre DEPOTEK dans Safari, touche Partager puis « Sur l’écran d’accueil ». Ouvre ensuite l’app depuis l’écran d’accueil et reviens ici.</p>
        ) : pushOn ? (
          <Button variant="ghost" className="w-full" onClick={disablePush}>Ne plus me prévenir ici</Button>
        ) : (
          <Button className="w-full" disabled={busy} onClick={enablePush}>{busy ? '…' : 'Me prévenir ici'}</Button>
        )}
      </div></div>
      <div className="rg-carte"><div className="p-4 space-y-3">
        <div className="flex items-center gap-3"><span className="rg-icone"><Send size={19} /></span><h3 className="flex-1 text-body font-bold">Telegram</h3>{profile.telegram_chat_id && <Badge tone="ok">Relié</Badge>}</div>
        <p className="rg-aide !p-0">Tes alertes avec les boutons Valider et Refuser, et l’envoi de factures ou reçus en photo.</p>
        {!bot ? (
          <p className="rg-aide !p-0">Telegram n’est pas encore configuré.</p>
        ) : code ? (
          <a href={`https://t.me/${bot}?start=${code}`} target="_blank" rel="noreferrer" onClick={() => setTimeout(onChange, 15000)}
            className="block text-center w-full rounded-xl px-4 py-3 text-body font-bold bg-status-info text-white">
            Ouvrir @{bot} et toucher « Démarrer »
          </a>
        ) : (
          <Button className="w-full" variant={profile.telegram_chat_id ? 'ghost' : 'primary'} onClick={linkTelegram}>{profile.telegram_chat_id ? 'Relier un autre compte' : 'Relier mon Telegram'}</Button>
        )}
      </div></div>
      <ErrorNote error={error} />
    </div>
  );
}
