import {preset,repMemory,type RepPlan} from '../brain/repDesk';
import {workScope} from '../brain/work';
import type {Profile} from '../supabase';
import React, { useEffect, useState } from 'react';
import { rpc } from '../supabase';
import {
  Card,
  Button,
  Field,
  Input,
  Select,
  Sheet,
  ErrorNote,
  fcfa,
  shortDate,
} from '../ui';
import { summary, names, type Kind, type Snapshot } from './repLedger';

const day = (n = 0) =>
  new Date(Date.now() + 86400000 * n).toISOString().slice(0, 10);
const money = (n: number) =>
  n < 0 ? 'Avance ' + fcfa(-n) : n === 0 ? 'Soldé' : fcfa(n) + ' dus';
const modes = [
  'especes',
  'wave',
  'orange_money',
  'virement',
  'cheque',
  'autre',
].map((value, i) => ({
  value,
  label: ['Espèces', 'Wave', 'Orange Money', 'Virement', 'Chèque', 'Autre'][i],
}));
export function Commercials({initial,consume,profile}:{initial?:RepPlan;consume?:()=>void;profile:Profile}) {
  const memory=repMemory(workScope(profile));
  const [source,setSource]=useState<RepPlan>();
  const [data, setData] = useState<Snapshot | null>(null),
    [id, select] = useState(''),
    [kind, form] = useState<Kind | null>(null);
  const [v, set] = useState<Record<string, string>>({}),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  async function load() {
    try {
      setData(await rpc<Snapshot>('rep_snapshot', {}));
      fail('');
    } catch (e) {
      setData(null);
      fail((e as Error).message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  useEffect(()=>{
    if(!initial||!data)return;
    consume?.();
    try{
      if(initial.id&&!data.accounts.some(a=>a.id===initial.id&&a.name===initial.name))throw Error('Compte changé ou introuvable.');
      if(initial.kind){
        if(JSON.stringify(memory.get())!==JSON.stringify(initial))throw Error('Brouillon modifié. Reprends le dossier dans OURY.');
        set(preset(initial,data));form(initial.kind);setSource(initial);
      }
      select(initial.id);
    }catch(e){fail((e as Error).message);}
  },[initial,data]);
  function start(k: Kind | null, parent = '') {
    setSource(undefined);
    set({ parent, due: day(7), method: 'especes' });
    fail('');
    form(k);
  }
  const accounts =
    data?.accounts
      .map((a) => summary(a, data.events, day()))
      .sort(
        (a, b) => b.late - a.late || b.check - a.check || b.balance - a.balance,
      ) ?? [];
  const a = accounts.find((x) => x.id === id);
  const src = a?.entries.find((e) => String(e.id) === v.parent);
  const stock = data?.stock.find((x) => x.lot + '|' + x.depot === v.stock);
  const outgoing = kind === 'credit' || kind === 'deposit';
  const debit = kind === 'credit' || kind === 'sold';
  const settlement =
    kind === 'cash' || kind === 'advance' || kind === 'opening';
  const price = src?.price ?? Number(v.price || 0);
  const amount = settlement
    ? Number(v.amount || 0)
    : Number(v.qty || 0) * price;
  const limit = src?.held ?? stock?.qty ?? 0;
  const after =
    (a?.balance ?? 0) +
    (debit || kind === 'opening' ? amount : settlement ? -amount : 0);
  const over = outgoing && a?.room != null && amount > a.room;
  const bind = (key: string) => ({
    value: v[key] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      set({ ...v, [key]: e.target.value }),
  });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || over || !kind) return;
    wait(true);
    fail('');
    try {
      if(source&&JSON.stringify(memory.get())!==JSON.stringify(source))throw Error('Brouillon remplacé ou expiré. Reprends-le dans OURY.');
      const account = await rpc<string>('rep_post', {
        p: {
          ...v,
          kind,
          account: id,
          lot: stock?.lot,
          depot: stock?.depot,
          ceiling: v.ceiling || 0,
        },
      });
      if(source&&JSON.stringify(memory.get())===JSON.stringify(source))memory.put();
      setSource(undefined);
      select(account);
      form(null);
      setData(null);
      await load();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  if (!data)
    return error ? (
      <>
        <ErrorNote error={error} />
        <Button onClick={load}>Réessayer</Button>
      </>
    ) : (
      <p>Chargement des comptes…</p>
    );
  return (
    <>
      {!kind&&error&&<ErrorNote error={error}/>}
      {!a ? (
        <>
          <Card>
            <div className="hub-receivable">
              <p>À recevoir des commerciaux</p>
              <strong>
                {fcfa(accounts.reduce((n, x) => n + Math.max(0, x.balance), 0))}
              </strong>
              <p>
                Avances ·{' '}
                {fcfa(
                  accounts.reduce((n, x) => n + Math.max(0, -x.balance), 0),
                )}
              </p>
              <p>{accounts.reduce((n, x) => n + x.held, 0)} cartons confiés</p>
            </div>
          </Card>
          <Button className="w-full" onClick={() => start('create')}>
            Nouveau commercial
          </Button>
          {accounts.map((x) => (
            <Card key={x.id} onClick={() => select(x.id)}>
              <div className="flex justify-between gap-2 flex-wrap">
                <b>{x.name}</b>
                <b>{money(x.balance)}</b>
              </div>
              <p>{x.held} cartons confiés</p>
              {x.late > 0 && (
                <p className="text-status-danger">{fcfa(x.late)} en retard</p>
              )}
              {x.check > 0 && <p>{x.check} cartons à vérifier</p>}
            </Card>
          ))}
        </>
      ) : (
        <>
          <button
            className="text-brand font-semibold"
            onClick={() => select('')}
          >
            ‹ Tous les commerciaux
          </button>
          <Card>
            <div className="hub-receivable">
              <p>{a.name}</p>
              <strong>{money(a.balance)}</strong>
              {a.late > 0 && (
                <p className="text-status-danger">En retard · {fcfa(a.late)}</p>
              )}
              <p>
                {a.held} cartons confiés · {fcfa(a.value)}
              </p>
              <p>
                {a.room === null
                  ? 'Sans plafond'
                  : 'Disponible sur plafond · ' + fcfa(a.room)}
              </p>
            </div>
          </Card>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                'credit',
                'deposit',
                'cash',
                ...(!a.entries.length ? ['opening', 'advance'] : []),
              ] as Kind[]
            ).map((k) => (
              <Button
                key={k}
                variant={k === 'cash' ? 'primary' : 'ghost'}
                onClick={() => start(k)}
              >
                {names[k]}
              </Button>
            ))}
          </div>
          {a.entries
            .filter((e) => e.held > 0)
            .map((e) => (
              <Card key={e.id}>
                <b>
                  {e.held} cartons · {e.product}
                </b>
                <p>
                  {e.lot} · {e.ref} · {fcfa(e.price)} / carton
                </p>
                <p className={e.due! <= day() ? 'text-status-danger' : ''}>
                  Point prévu le {shortDate(e.due)}
                  {e.expiry ? ' · DLC ' + shortDate(e.expiry) : ''}
                </p>
                <div className="flex gap-2 pt-2">
                  <Button onClick={() => start('sold', String(e.id))}>
                    Vendus
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => start('return', String(e.id))}
                  >
                    Retour
                  </Button>
                </div>
              </Card>
            ))}
          <Card>
            <b>Relevé du compte</b>
            {a.entries.map((e) => (
              <details
                key={e.id}
                className="py-3 border-b border-border-default"
              >
                <summary>
                  {names[e.kind]} · {e.qty ? e.qty + ' cartons · ' : ''}
                  {e.amount ? fcfa(Math.abs(e.amount)) : e.ref}
                  <p className="text-caption">
                    {shortDate(e.stamp)} · {e.ref} · {money(e.balance)}
                  </p>
                  {e.outstanding > 0 && (
                    <p className={e.due! < day() ? 'text-status-danger' : ''}>
                      Reste {fcfa(e.outstanding)} · échéance {shortDate(e.due)}
                    </p>
                  )}
                </summary>
                <p>
                  {e.product} {e.lot} {e.container} {e.depot}{' '}
                  {e.parent && ' · bon ' + e.parent}
                </p>
                <p>
                  {e.price
                    ? fcfa(e.price) + ' / carton'
                    : modes.find((m) => m.value === e.method)?.label}{' '}
                  · {e.by} ·{' '}
                  {new Date(e.stamp).toLocaleString('fr-FR', {
                    timeZone: 'Africa/Dakar',
                  })}
                </p>
              </details>
            ))}
          </Card>
        </>
      )}
      <Button
        variant="ghost"
        onClick={() => {
          setData(null);
          load();
        }}
      >
        Actualiser
      </Button>
      <Sheet
        open={!!kind}
        title={kind ? names[kind] : ''}
        onClose={() => !busy && start(null)}
      >
        <form className="space-y-3" onSubmit={submit}>
          {kind === 'create' ? (
            <>
              <Field label="Nom ou code unique">
                <Input required maxLength={100} {...bind('name')} />
              </Field>
              <Field label="Plafond en FCFA, cartons confiés inclus">
                <Input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  placeholder="0 = sans plafond"
                  {...bind('ceiling')}
                />
              </Field>
            </>
          ) : (
            <>
              <b>{a?.name}</b>
              {source&&<p className="text-caption text-text-secondary">Brouillon OURY · vérifie le bon et les montants avant de confirmer.{source.lot?' Lot demandé '+source.lot+'.':''}{source.site?' Dépôt demandé '+source.site+'.':''}</p>}
              {v.method==='cheque'&&<p className="text-caption text-status-danger">La validation réduit la dette. Vérifie la compensation bancaire avant de confirmer.</p>}
              {outgoing && (
                <>
                  <Field label="Produit · lot · conteneur · dépôt">
                    <Select
                      required
                      options={data.stock.map((x) => ({
                        value: x.lot + '|' + x.depot,
                        label: x.label + ' · ' + x.qty + ' cartons',
                      }))}
                      {...bind('stock')}
                    />
                  </Field>
                  {!data.stock.length && (
                    <p>Aucun lot de cartons disponible.</p>
                  )}
                  <Field label="Prix convenu par carton · FCFA">
                    <Input
                      required
                      type="number"
                      inputMode="numeric"
                      min="1"
                      {...bind('price')}
                    />
                  </Field>
                </>
              )}
              {src && (
                <p>
                  {src.product} · {src.ref} · {src.held} cartons confiés
                </p>
              )}
              {settlement ? (
                <Field label="Montant · FCFA">
                  <Input
                    type="number"
                    required
                    min="1"
                    inputMode="numeric"
                    {...bind('amount')}
                  />
                </Field>
              ) : (
                <Field label="Cartons">
                  <Input
                    required
                    type="number"
                    min="1"
                    max={limit}
                    inputMode="numeric"
                    {...bind('qty')}
                  />
                </Field>
              )}
              {kind === 'cash' && (
                <Field label="Mode">
                  <Select required options={modes} {...bind('method')} />
                </Field>
              )}
              {(outgoing || kind === 'sold' || kind === 'opening') && (
                <Field
                  label={
                    kind === 'deposit'
                      ? 'Date du point sur les invendus'
                      : 'Échéance de paiement'
                  }
                >
                  <Input
                    required
                    type="date"
                    min={kind === 'opening' ? undefined : day()}
                    {...bind('due')}
                  />
                </Field>
              )}
              <Field label="Référence unique du bon ou du reçu">
                <Input required maxLength={100} {...bind('ref')} />
              </Field>
              {kind === 'deposit' && (
                <p>{fcfa(amount)} confiés · dette à la revente uniquement.</p>
              )}
              {kind === 'return' && (
                <p>
                  Confirmer uniquement les cartons contrôlés et remis en stock.
                </p>
              )}
              {kind === 'cash' && (
                <p>
                  Imputation aux dettes les plus anciennes. Le surplus reste en
                  avance.
                </p>
              )}
              {debit && <p>Débit · {fcfa(amount)}</p>}
              <b>Après validation · {money(after)}</b>
              {over && (
                <ErrorNote error="Plafond dépassé, cartons confiés inclus." />
              )}
            </>
          )}
          <ErrorNote error={error} />
          <Button className="w-full" disabled={busy || over}>
            {busy ? 'Enregistrement…' : 'Confirmer'}
          </Button>
        </form>
      </Sheet>
    </>
  );
}
