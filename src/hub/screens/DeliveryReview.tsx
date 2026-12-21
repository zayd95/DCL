import React, { useEffect, useRef, useState } from 'react';
import { Button, Field, Input, Select, Sheet } from '../ui';
import { supabase, rpc } from '../supabase';
import type { Reading, DeliveryLine } from '../brain/delivery';
import { fold } from '../brain/stockQuestion';

type Product = { name: string; sku: string };
type Props = { reading: Reading; close: () => void; done: (text: string) => void };

export function DeliveryReview({ reading, close, done }: Props) {
  const [draft, setDraft] = useState(reading.delivery);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, warn] = useState('');
  const [review, preview] = useState(false);
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error, count } = await supabase
        .from('products')
        .select('sku,name', { count: 'exact' })
        .eq('active', true)
        .eq('unit_type', 'carton');
      if (!active) return;
      if (error || !data || data.length !== count || !data.length)
        throw Error('Catalogue indisponible ou incomplet.');
      setProducts(data);
      setDraft((d) => ({
        ...d,
        lines: d.lines.map((line) => {
          const matches = data.filter(
            (p) =>
              p.sku.toLowerCase() === line.product.toLowerCase() || fold(p.name) === fold(line.product),
          );
          return { ...line, product: matches.length === 1 ? matches[0].sku : '' };
        }),
      }));
    }
    void load().catch((e) => warn(e.message));
    return () => {
      active = false;
    };
  }, []);
  const change = (i: number, patch: Partial<DeliveryLine>) =>
    setDraft((d) => ({ ...d, lines: d.lines.map((r, j) => (i === j ? { ...r, ...patch } : r)) }));
  const lines = draft.lines.map((l) => ({
    ...l,
    lot: l.lot.trim().toUpperCase(),
    expected: Number(l.expected),
    received: Number(l.received),
  }));
  const total = lines.reduce((n, l) => n + l.received, 0);
  const expected = lines.reduce((n, l) => n + l.expected, 0);
  const ref = draft.reference.trim().toUpperCase();
  const container = draft.container.trim().toUpperCase();
  const ready =
    !!draft.depot &&
    /^[A-Z0-9][A-Z0-9/._-]{2,49}$/.test(ref) &&
    (!container || /^[A-Z]{4}\d{7}$/.test(container)) &&
    draft.lines.every(
      (l) =>
        l.product &&
        /^[a-z0-9][a-z0-9/._-]{0,63}$/i.test(l.lot.trim()) &&
        l.expiry &&
        [l.expected, l.received].every((v) => /^[1-9]\d{0,5}$/.test(v)),
    ) &&
    new Set(lines.map((l) => JSON.stringify([l.product, l.lot]))).size === lines.length;
  async function confirm() {
    if (!review || !ready || lock.current || reading.blocked) return;
    lock.current = true;
    wait(true);
    warn('');
    try {
      const common = { p_depot: draft.depot, p_lines: lines };
      const result = await rpc<{ received: number; duplicate: boolean }>(
        container ? 'confirm_container_receipt' : 'confirm_document_receipt',
        container ? { ...common, p_bl: ref, p_container: container } : { ...common, p_reference: ref },
      );
      done(
        (result.duplicate ? 'Déjà enregistré, aucun doublon.' : 'Entrée validée.') +
          '\nDepotek · ' +
          ref +
          ' · ' +
          (draft.depot === 'ALM2' ? 'Almadies 2' : 'Foire') +
          '\n' +
          result.received +
          ' cartons reçus · Écart ' +
          (result.received - expected) +
          '\nPropriété ODS ou BOXUS à vérifier séparément.',
      );
    } catch (e) {
      warn((e as Error).message + ' Vérifie le journal avant de modifier la référence.');
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  return (
    <Sheet
      open
      title={review ? 'Vérifier l’entrée' : 'Préparer la réception'}
      onClose={() => {
        if (!lock.current) close();
      }}
    >
      <p className="text-caption break-words">{reading.name} · Stock fictif</p>
      {review ? (
        <>
          <p>
            <strong>
              {draft.depot === 'ALM2' ? 'Almadies 2' : 'Foire'} · {ref}
            </strong>{' '}
            {container}
          </p>
          {lines.map((l, i) => (
            <p key={i}>
              {products.find((p) => p.sku === l.product)?.name} · {l.lot} · DLC {l.expiry}
              <br />
              {l.received} comptés sur {l.expected} prévus
            </p>
          ))}
          <p>
            <strong>
              {total} cartons à ajouter · Écart {total - expected}
            </strong>
          </p>
          {lines.some((l) => l.received !== l.expected) && (
            <p>Signale les écarts au fournisseur avant de solder la facture.</p>
          )}
          <p>
            Confirme uniquement une réception complète, hors stock de tiers. Aucun paiement ne sera créé.
          </p>
          <Button disabled={busy} variant="ghost" onClick={() => preview(false)}>
            Corriger
          </Button>
          <Button className="w-full" disabled={busy} onClick={confirm}>
            Valider l’entrée en stock
          </Button>
        </>
      ) : products.length ? (
        <>
          <p className="text-caption">
            Compare les champs au bon. Saisis le comptage physique de chaque lot. Les quantités annoncées
            ne sont pas encore en stock.
          </p>
          <Field label="Référence du bon ou B/L">
            <Input
              value={draft.reference}
              onChange={(e) => setDraft({ ...draft, reference: e.target.value })}
            />
          </Field>
          <Field label="Conteneur si applicable">
            <Input
              placeholder="ABCD1234567"
              value={draft.container}
              onChange={(e) => setDraft({ ...draft, container: e.target.value })}
            />
          </Field>
          <Field label="Dépôt">
            <Select
              options={[
                { value: 'ALM2', label: 'Almadies 2' },
                { value: 'FOIRE', label: 'Foire' },
              ]}
              value={draft.depot}
              onChange={(e) => setDraft({ ...draft, depot: e.target.value })}
            />
          </Field>
          {draft.lines.map((l, i) => (
            <fieldset key={i} className="space-y-2 border-t pt-3 min-w-0">
              <legend>
                Lot {i + 1} · {reading.delivery.lines[i]?.product || 'à vérifier'}
              </legend>
              <Field label="Produit">
                <Select
                  options={products.map((p) => ({ value: p.sku, label: p.name + ' · ' + p.sku }))}
                  value={l.product}
                  onChange={(e) => change(i, { product: e.target.value })}
                />
              </Field>
              <Field label="N° de lot">
                <Input value={l.lot} onChange={(e) => change(i, { lot: e.target.value })} />
              </Field>
              <Field label="Date d’expiration">
                <Input
                  type="date"
                  value={l.expiry}
                  onChange={(e) => change(i, { expiry: e.target.value })}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                {(['expected', 'received'] as const).map((k) => (
                  <Field key={k} label={k === 'expected' ? 'Cartons prévus' : 'Cartons comptés'}>
                    <Input
                      inputMode="numeric"
                      value={l[k]}
                      onChange={(e) => change(i, { [k]: e.target.value })}
                    />
                  </Field>
                ))}
              </div>
              {i >= reading.delivery.lines.length && (
                <button
                  onClick={() => setDraft({ ...draft, lines: draft.lines.filter((_, j) => j !== i) })}
                >
                  Retirer ce lot
                </button>
              )}
            </fieldset>
          ))}
          {draft.lines.length < 40 && (
            <Button
              variant="ghost"
              onClick={() =>
                setDraft({
                  ...draft,
                  lines: [
                    ...draft.lines,
                    { product: '', lot: '', expected: '', expiry: '', received: '' },
                  ],
                })
              }
            >
              Ajouter un lot
            </Button>
          )}
          <Button className="w-full" disabled={!ready} onClick={() => preview(true)}>
            Vérifier la réception
          </Button>
        </>
      ) : (
        !error && <p>Vérification du catalogue…</p>
      )}
      {error && <p role="alert">{error}</p>}
    </Sheet>
  );
}
