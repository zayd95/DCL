import {workspace,workScope} from '../brain/work';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronRight, Camera, ClipboardPaste, Container, Wallet } from 'lucide-react';
import { Receive, Invoice, Transfer, Cash, Inventory, RoomExit, Rental, Relocate, AddClient, EditMark, type HubIcon } from '../icons';
import { supabase, rpc, type Profile, type Role, canSeeFinance, uploadDocument } from '../supabase';
import { cx } from '../cx';
import { useRooms } from './Rooms';
import { InvoiceForm, direFactures } from './Billing';
import { OrderForm } from './OrderForm';
import { ContainerForm } from './ContainerForm';
import { CashClose } from './CashClose';
import { useFullView } from '../prefs';
import type { PendingOp, OpForm } from '../nav';
import { CarteFacture } from '../facture/CarteFacture';
import { ChoixSociete, useSocietes } from '../facture/societes';
import { numeros } from '../facture/charger';
import { Screen, Sheet, Field, Input, Select, Button, ErrorNote, fcfa, qty, useDocPicker } from '../ui';

interface Product { id: string; sku: string; name: string; unit_type: string; default_price_xof: number | null }
interface Named { id: string; name: string; code?: string; company_id?: string | null }
interface LotRow {
  lot_id: string; sku: string; product_name: string; lot_number: string; depot_code: string; room_name: string | null;
  quantity: number; unit_type: string; expiry_date: string | null; cost_unit_xof: number | null; company: string | null;
}
interface JournalItem { at: string; kind: string; title: string; detail: string | null; amount_xof: number | null; by: string | null }
interface Day {
  finance: boolean; sales_count: number; sales_xof: number | null; margin_xof: number | null; payments_xof: number | null;
  receptions_count: number; qty_in: number; qty_out: number; journal: JournalItem[];
}

type Form = OpForm;

const ACTIONS: { key: Form; label: string; icon: HubIcon; roles: Role[] }[] = [
  { key: 'commande', label: 'Coller une commande', icon: ClipboardPaste, roles: ['magasinier', 'manager', 'admin'] },
  { key: 'vente', label: 'Facturer', icon: Invoice, roles: ['magasinier', 'manager', 'cfo', 'admin'] },
  { key: 'reception', label: 'Réception', icon: Receive, roles: ['magasinier', 'manager', 'admin'] },
  { key: 'conteneur', label: 'Conteneurs', icon: Container, roles: ['magasinier', 'manager', 'cfo', 'admin'] },
  { key: 'encaissement', label: 'Encaisser', icon: Cash, roles: ['manager', 'cfo', 'admin'] },
  { key: 'caisse', label: 'Clôturer la caisse', icon: Wallet, roles: ['manager', 'cfo', 'admin'] },
  { key: 'transfert', label: 'Transfert', icon: Transfer, roles: ['magasinier', 'manager', 'admin'] },
  { key: 'deplacer', label: 'Changer de chambre', icon: Relocate, roles: ['magasinier', 'manager', 'admin'] },
  { key: 'inventaire', label: 'Inventaire / perte', icon: Inventory, roles: ['manager', 'admin'] },
  { key: 'client', label: 'Nouveau client', icon: AddClient, roles: ['manager', 'cfo', 'admin'] },
  { key: 'location', label: 'Louer une chambre', icon: Rental, roles: ['manager', 'cfo', 'admin'] },
  { key: 'fin_location', label: 'Fin de location', icon: RoomExit, roles: ['manager', 'cfo', 'admin'] },
  { key: 'completer', label: 'Compléter un lot (DLC, coût)', icon: EditMark, roles: ['manager', 'cfo', 'admin'] },
];

const KIND: Record<string, { icon: HubIcon }> = {
  vente: { icon: Invoice },
  reception: { icon: Receive },
  encaissement: { icon: Cash },
  transfert: { icon: Transfer },
  location: { icon: Rental },
  perte: { icon: AlertTriangle },
  ajustement: { icon: Inventory },
};

const PAY = [
  { value: 'especes', label: 'Espèces' }, { value: 'wave', label: 'Wave' }, { value: 'orange_money', label: 'Orange Money' },
  { value: 'virement', label: 'Virement' }, { value: 'cheque', label: 'Chèque' }, { value: 'autre', label: 'Autre' },
];

const isoDay = (offset: number) => {
  const d = new Date(); d.setDate(d.getDate() - offset);
  return d.toLocaleDateString('fr-CA', { timeZone: 'Africa/Dakar' });
};
const hhmm = (s: string) => new Date(s).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Dakar' });

export const canOpenOp = (role: Role, form: OpForm) =>
  ACTIONS.some(action => action.key === form && action.roles.includes(role));

export function Operations({ profile, pending }: { profile: Profile; pending?: PendingOp | null }) {
  const finance = canSeeFinance(profile.role);
  const { rooms, reload: reloadRooms } = useRooms();
  const [dayOffset, setDayOffset] = useState(0);
  const [day, setDay] = useState<Day | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [clients, setClients] = useState<Named[]>([]);
  const [depots, setDepots] = useState<Named[]>([]);
  const [lots, setLots] = useState<LotRow[]>([]);
  const [v, setV] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const plusieurs = useSocietes().length > 1;
  const [dus, setDus] = useState<{ client: string; chez: string[] }>({ client: '', chez: [] });

  const docPicker = useDocPicker((f) => scanDoc(f));
  const scanDoc = async (file: File) => {
    setBusy(true); setError(null); setDone(null);
    try {
      await uploadDocument(profile.id, file);
      setForm(current => current === 'reception' ? null : current);
      setDone('Document reçu. Vérifiez la proposition dans « À traiter ».');
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  // ── Journal du jour, rafraîchi en direct ──────────────────────────────────
  const loadDay = useCallback(async () => {
    try { setDay(await rpc<Day>('operations_day', { p_date: isoDay(dayOffset) })); } catch { /* garde l'affichage */ }
  }, [dayOffset]);
  useEffect(() => { loadDay(); }, [loadDay]);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const ping = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(loadDay, 600); };
    const ch = supabase.channel('ops-journal')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'stock_movements' }, ping)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'payments' }, ping)
      .subscribe();
    return () => { supabase.removeChannel(ch); window.clearTimeout(timer.current); };
  }, [loadDay]);

  // ── Données des formulaires ───────────────────────────────────────────────
  useEffect(() => {
    if (!form) return;
    (async () => {
      const [p, c, d, l] = await Promise.all([
        supabase.from('products').select('id,sku,name,unit_type,default_price_xof').eq('active', true).order('name'),
        supabase.from('clients').select('id,name,company_id').eq('active', true).order('name'),
        supabase.from('depots').select('id,name,code').eq('active', true).order('code'),
        supabase.from('v_stock_lots').select('lot_id,sku,product_name,lot_number,depot_code,room_name,quantity,unit_type,expiry_date,cost_unit_xof,company')
          .gt('quantity', 0).order('product_name').limit(300),
      ]);
      setProducts((p.data ?? []) as Product[]);
      setClients((c.data ?? []) as Named[]);
      setDepots((d.data ?? []) as Named[]);
      setLots((l.data ?? []) as LotRow[]);
    })();
  }, [form]);

  // Opération ouverte depuis un autre écran (ex. « Réception ici » sur une chambre)
  useEffect(() => {
    if (!pending || !canOpenOp(profile.role, pending.form)) return;
    setForm(pending.form); setV(pending.preset); setError(null); setDone(null);
  }, [pending?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // Le client doit à plusieurs sociétés : l'argent va dans une seule caisse
  useEffect(() => {
    if (form !== 'encaissement' || !v.client || !plusieurs) return;
    let on = true;
    supabase.from('v_client_balances').select('companies').eq('client_name', v.client).maybeSingle()
      .then(({ data }) => { if (on) setDus({ client: v.client, chez: ((data?.companies ?? []) as { code: string; balance_xof: number }[]).filter((x) => Number(x.balance_xof) > 0).map((x) => x.code) }); });
    return () => { on = false; };
  }, [form, v.client, plusieurs]);
  // Le produit à transférer est chez plusieurs sociétés dans cet entrepôt
  const chezQui = form === 'transfert' && v.product && v.from ? [...new Set(lots.filter((l) => l.sku === v.product && l.depot_code === v.from && l.company).map((l) => l.company!))] : [];
  const aPreciser = plusieurs && !v.societe && (form === 'reception' || form === 'location' || (form === 'encaissement' && dus.client === v.client && dus.chez.length > 1) || chezQui.length > 1);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const openForm = (f: Form) => { setForm(f); setV({}); setError(null); setDone(null); };
  const product = products.find((p) => p.sku === v.product);
  const depotCode = v.depot || (depots.length === 1 ? depots[0].code : '');
  const lot = lots.find((l) => `${l.sku}|${l.lot_number}|${l.depot_code}` === v.lot_key)
    ?? (v.lot_id ? lots.find((l) => l.lot_id === v.lot_id) : undefined);
  // Lot pré-sélectionné depuis « À traiter » : on remplit la liste dès que les lots sont chargés
  useEffect(() => {
    if (v.lot_id && !v.lot_key) {
      const l = lots.find((x) => x.lot_id === v.lot_id && (form !== 'deplacer' || !x.room_name)) ?? lots.find((x) => x.lot_id === v.lot_id);
      if (l) setV((cur) => ({ ...cur, lot_key: `${l.sku}|${l.lot_number}|${l.depot_code}` }));
    }
  }, [lots, v.lot_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = (s?: string) => (s ? Number(s.replace(',', '.')) : undefined);
  const int = (s?: string) => (s ? Math.round(Number(s.replace(/\s/g, ''))) : undefined);

  const desk=workspace(workScope(profile));
  const currentDraft=()=>!v.ouryWork||desk.list().some(w=>w.id===v.ouryWork && w.kind===form);
  const finishDraft=()=>{if(v.ouryWork)desk.remove(v.ouryWork);};
  const submit = async () => {
    if(!currentDraft()){setError('Brouillon remplacé ou expiré. Reviens dans OURY.');return;}
    setBusy(true); setError(null);
    try {
      let msg = '';
      switch (form) {
        case 'vente': {
          const r = await rpc<{ invoice_number: string; total_xof: number; picks: { lot_number: string; qty: number }[] }>('dispatch_fefo', {
            p_product: v.product, p_qty: n(v.qty), p_client: v.client, p_depot: depotCode || undefined,
            p_unit_price_xof: int(v.price), p_notes: v.note,
          });
          msg = `Facture ${r.invoice_number} : ${fcfa(r.total_xof)}. Lots : ${r.picks.map((p) => `${p.lot_number} (${qty(p.qty)})`).join(', ')}`;
          break;
        }
        case 'reception': {
          const room = rooms.find((r) => r.room_id === v.room);
          await rpc('receive_lot', {
            p_product: v.product, p_qty: n(v.qty), p_lot_number: v.lot, p_depot: room?.depot_code ?? (depotCode || undefined),
            p_expiry_date: v.expiry || undefined, p_cost_unit: n(v.cost), p_cost_currency: v.currency || 'XOF',
            p_fx_rate_to_xof: n(v.fx), p_supplier: v.supplier, p_container_no: v.container,
            p_owner_client: v.owner || undefined, p_storage_unit: room?.room_code, ...(v.societe ? { p_company: v.societe } : {}),
          });
          msg = `Lot ${v.lot} reçu${v.societe ? ` pour ${v.societe}` : ''} : ${qty(v.qty)} × ${product?.name ?? v.product}${room ? ` → ${room.room_name}` : ''}.`;
          break;
        }
        case 'encaissement': {
          const r = await rpc<{ amount_xof: number; remaining_balance_xof: number }>('record_client_payment', {
            p_client: v.client, p_amount_xof: int(v.amount), p_method: v.method || 'especes', p_reference: v.ref, ...(v.societe ? { p_company: v.societe } : {}),
          });
          msg = `${fcfa(r.amount_xof)} encaissés de ${v.client}${v.societe ? ` pour ${v.societe}` : ''}. Reste dû : ${fcfa(r.remaining_balance_xof)}.`;
          break;
        }
        case 'transfert':
          await rpc('transfer_stock', {
            p_product: v.product, p_qty: n(v.qty), p_from_depot: v.from, p_to_depot: v.to,
            p_to_room: rooms.find((r) => r.room_id === v.room)?.room_code, ...(v.societe ? { p_company: v.societe } : {}),
          });
          msg = `${qty(v.qty)} × ${product?.name ?? v.product} transférés ${v.from} → ${v.to}${v.room ? ` (${rooms.find((r) => r.room_id === v.room)?.room_name})` : ''}.`;
          break;
        case 'deplacer': {
          const room = rooms.find((r) => r.room_id === v.room);
          await rpc('move_lot', { p_product: lot?.sku, p_lot_number: lot?.lot_number, p_room: room?.room_code, p_depot: lot?.depot_code });
          msg = `Lot ${lot?.lot_number} rangé dans ${room?.room_name}.`;
          break;
        }
        case 'inventaire': {
          const r = await rpc<{ delta: number; value_impact_xof: number }>('adjust_stock', {
            p_product: lot?.sku, p_lot_number: lot?.lot_number, p_counted_qty: n(v.counted), p_reason: v.reason,
            p_depot: lot?.depot_code, p_is_loss: v.loss === 'oui',
          });
          msg = Number(r.delta) === 0 ? 'Aucun écart.' : `Écart ${qty(r.delta)} sur le lot ${lot?.lot_number} (impact ${fcfa(r.value_impact_xof)}).`;
          break;
        }
        case 'client':
          await rpc('create_client', {
            p_name: v.name, p_phone: v.phone, p_type: v.type || 'grossiste',
            p_credit_limit_xof: int(v.credit) ?? 0, p_payment_terms_days: int(v.terms) ?? 0,
          });
          msg = `Client ${v.name} créé.`;
          break;
        case 'location': {
          const room = rooms.find((r) => r.room_id === v.room);
          const r = await rpc<{ invoices: { invoice_number: string; total_xof: number }[] }>('rent_room', {
            p_client: v.client, p_room: room?.room_code, p_depot: room?.depot_code, p_billing: v.billing || 'mensuel',
            p_price_xof: int(v.price), p_start: v.start || undefined, p_end: v.end || undefined,
            p_electricity_by_tenant: v.elec !== 'non', p_deposit_xof: int(v.deposit), ...(v.societe ? { p_company: v.societe } : {}),
          });
          const inv = r.invoices?.[0];
          msg = `Chambre ${room?.room_name} louée à ${v.client}.` + (inv ? ` Facture ${inv.invoice_number} : ${fcfa(inv.total_xof)}.` : '');
          break;
        }
        case 'completer': {
          await rpc('update_lot_info', {
            p_product: lot?.sku, p_lot_number: lot?.lot_number, p_expiry_date: v.expiry || undefined,
            p_cost_unit: n(v.cost), p_cost_currency: v.cost ? (v.currency || 'XOF') : undefined, p_fx_rate_to_xof: n(v.fx),
          });
          msg = `Lot ${lot?.lot_number} complété.`;
          break;
        }
        case 'fin_location': {
          const room = rooms.find((r) => r.contract_id === v.contract);
          await rpc('end_rental', { p_contract: v.contract, p_end: v.end || undefined });
          msg = `Location de ${room?.room_name} (${room?.tenant}) terminée${v.end ? ` le ${v.end}` : ''}.`;
          break;
        }
      }
      finishDraft(); setDone(msg); setForm(null); reloadRooms(); loadDay();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // ── Options ───────────────────────────────────────────────────────────────
  const productOpts = products.map((p) => ({ value: p.sku, label: `${p.name} (${p.unit_type})` }));
  const clientOpts = clients.map((c) => ({ value: c.name, label: c.name }));
  // Une de nos sociétés n’est pas locataire : sa marchandise se reçoit à son nom, plus haut
  const locataires = clients.filter((c) => !c.company_id).map((c) => ({ value: c.name, label: c.name }));
  const depotOpts = depots.map((d) => ({ value: d.code!, label: `${d.code} — ${d.name}` }));
  const lotOpts = lots.map((l) => ({
    value: `${l.sku}|${l.lot_number}|${l.depot_code}`,
    label: `${plusieurs && l.company ? `${l.company} · ` : ''}${l.product_name} · lot ${l.lot_number} · ${qty(l.quantity)} ${l.unit_type} · ${l.depot_code}${l.room_name ? ` · ${l.room_name}` : ''}`,
  }));
  const roomLabel = (r: (typeof rooms)[number]) => `${r.depot_code} · ${r.room_name}${r.fill_pct != null ? ` (${r.fill_pct} %)` : ''}`;
  const receptionRooms = rooms.filter((r) => r.status !== 'louee' || (v.owner && r.tenant === v.owner)).map((r) => ({ value: r.room_id, label: roomLabel(r) }));
  const presetRoom = rooms.find((r) => r.room_id === v.room);
  const lotOptsMove = (form === 'deplacer' && presetRoom
    ? lots.filter((l) => l.depot_code === presetRoom.depot_code && l.room_name !== presetRoom.room_name) : lots)
    .map((l) => ({
      value: `${l.sku}|${l.lot_number}|${l.depot_code}`,
      label: `${plusieurs && l.company ? `${l.company} · ` : ''}${l.product_name} · lot ${l.lot_number} · ${qty(l.quantity)} ${l.unit_type} · ${l.depot_code}${l.room_name ? ` · ${l.room_name}` : ' · sans chambre'}`,
    }));
  const moveRooms = rooms.filter((r) => (lot ? r.depot_code === lot.depot_code && r.room_name !== lot.room_name : r.room_id === v.room))
    .map((r) => ({ value: r.room_id, label: roomLabel(r) }));
  const freeRooms = rooms.filter((r) => r.status === 'libre')
    .map((r) => ({ value: r.room_id, label: `${r.depot_code} · ${r.room_name}${r.capacity_tonnes ? ` · ${r.capacity_tonnes} t` : ''}` }));
  const rentedRooms = rooms.filter((r) => r.status === 'louee' && r.contract_id)
    .map((r) => ({ value: r.contract_id!, label: `${r.room_name} — ${r.tenant}` }));
  const total = Number(v.qty || 0) * Number(v.price || product?.default_price_xof || 0);
  const full = useFullView();
  // Masqué tant que ça ne sert pas : locations sans locataire, transfert avec un seul dépôt, facture produit par produit
  const useful = (key: Form) => full || ((key !== 'location' || rooms.some((r) => r.contract_id)) && (key !== 'fin_location' || rooms.some((r) => r.contract_id))
    && (key !== 'transfert' || new Set(rooms.map((r) => r.depot_id)).size > 1) && key !== 'completer');
  const actions = ACTIONS.filter((a) => a.roles.includes(profile.role) && useful(a.key));
  const primary = actions.filter((a) => a.key === 'commande' || a.key === 'vente' || a.key === 'reception');
  const secondary = actions.filter((a) => a.key !== 'commande' && a.key !== 'vente' && a.key !== 'reception');
  const title = ACTIONS.find((a) => a.key === form)?.label ?? '';

  const kpis = day ? (finance
    ? [
      { label: 'Ventes', value: fcfa(day.sales_xof), sub: `${day.sales_count} facture${day.sales_count > 1 ? 's' : ''}` },
      { label: 'Encaissé', value: fcfa(day.payments_xof), sub: 'paiements reçus' },
      { label: 'Marge', value: day.margin_xof == null ? '—' : fcfa(day.margin_xof), sub: day.sales_xof && day.margin_xof != null ? `${Math.round((Number(day.margin_xof) / Number(day.sales_xof)) * 100)} %` : '—' },
      { label: 'Mouvements', value: `+${qty(day.qty_in)} / −${qty(day.qty_out)}`, sub: `${day.receptions_count} réception${day.receptions_count > 1 ? 's' : ''}` },
    ]
    : [
      { label: 'Ventes', value: String(day.sales_count), sub: 'sorties facturées' },
      { label: 'Entrées', value: qty(day.qty_in), sub: 'unités' },
      { label: 'Réceptions', value: String(day.receptions_count), sub: 'lots entrés' },
      { label: 'Sorties', value: qty(day.qty_out), sub: 'unités' },
    ]) : [];

  return (
    <Screen title="Opérations"
      right={<button disabled={busy} className="hub-scan" onClick={docPicker.open}><Camera size={18} />{busy && !form ? 'Envoi…' : 'Scanner'}</button>}
      subtitle={new Date(Date.now() - dayOffset * 86400000).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Dakar' })}>
      {!form && <ErrorNote error={error}/>}
      {done && <p className="rounded-2xl bg-surface-card text-text-primary text-caption px-4 py-3" onClick={() => setDone(null)}><span className="text-status-success font-semibold">Fait · </span>{done}</p>}
      {done && numeros(done).map((n) => <CarteFacture key={n} numero={n} profile={profile} />)}

      <div className="hub-segments">
        {[0, 1].map((o) => (
          <button key={o} onClick={() => setDayOffset(o)}
            aria-pressed={dayOffset === o}>
            {o === 0 ? 'Aujourd’hui' : 'Hier'}
          </button>
        ))}
      </div>

      <div className="hub-totals bg-surface-card rounded-2xl">
        {kpis.map((k) => (
          <div key={k.label}>
            <p className="text-caption text-text-secondary">{k.label}</p>
            <p className="hub-amount">{k.value}</p>
            <p className="text-label text-text-muted">{k.sub}</p>
          </div>
        ))}
      </div>

      {primary.length > 0 && (
        <div className="operation-actions flex flex-wrap gap-3">
          {primary.map(({ key, label, icon: Icon }, i) => (
            <button key={key} disabled={busy} onClick={() => openForm(key)}
              className={cx('flex-1 rounded-2xl py-3.5 flex items-center justify-center gap-2 text-body font-semibold active:opacity-80 transition',
                key === 'commande' && 'basis-full',
                i === 0 ? 'bg-brand text-white' : 'bg-surface-card text-brand')}>
              <Icon size={18} />{label}
            </button>
          ))}
        </div>
      )}

      {secondary.length > 0 && <>
        <p className="hub-section-title">Autres opérations</p>
        <div className="bg-surface-card rounded-2xl overflow-hidden">
          {secondary.map(({ key, label, icon: Icon }, i) => (
            <button key={key} disabled={busy} onClick={() => openForm(key)}
              className="w-full flex items-center gap-3 pl-4 active:bg-surface-subtle transition">
              <span className="hub-glyph"><Icon size={15} /></span>
              <span className={cx('flex-1 flex items-center justify-between py-3 pr-4 text-left', i > 0 && 'border-t border-border-default')}>
                <span className="text-body text-text-primary">{label}</span>
                <ChevronRight size={18} className="text-text-muted" />
              </span>
            </button>
          ))}
        </div>
      </>}

      <div className="flex items-center justify-between px-4 pt-3">
        <p className="text-caption text-text-secondary">Journal {dayOffset === 0 ? 'du jour' : 'd’hier'}</p>
        {dayOffset === 0 && <span className="flex items-center gap-1.5 text-micro text-text-muted"><span className="w-1.5 h-1.5 rounded-full bg-status-success" />En direct</span>}
      </div>
      {day && day.journal.length === 0
        ? <div className="bg-surface-card rounded-2xl py-8 text-center text-caption text-text-muted">Aucune opération {dayOffset === 0 ? 'pour l’instant' : 'hier'}.</div>
        : (
          <div className="bg-surface-card rounded-2xl overflow-hidden">
            {day?.journal.map((j, i) => {
              const k = KIND[j.kind] ?? KIND.ajustement;
              return (
                <div key={i} className="flex gap-3 pl-4">
                  <span className="hub-glyph mt-3"><k.icon size={14} /></span>
                  <div className={cx('min-w-0 flex-1 py-3 pr-4', i > 0 && 'border-t border-border-default')}>
                    <div className="flex justify-between gap-3">
                      <p className="text-body text-text-primary truncate">{j.title}</p>
                      <p className="text-caption text-text-muted shrink-0 tabular-nums">{hhmm(j.at)}</p>
                    </div>
                    <div className="flex justify-between gap-3">
                      <p className="text-caption text-text-secondary truncate">{j.detail}{j.by ? ` · ${j.by}` : ''}</p>
                      {j.amount_xof != null && <p className="text-caption font-semibold text-text-primary shrink-0 tabular-nums">{fcfa(j.amount_xof)}</p>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

      {docPicker.element}
      <Sheet open={form !== null} title={title} onClose={() => setForm(null)}>
        {form === 'commande' && (
          <OrderForm key={pending?.n} profile={profile} initialText={v.text} onClose={() => setForm(null)}
            onSaved={(r) => { setDone(direFactures(r)); loadDay(); }} />
        )}
        {form === 'caisse' && <CashClose key={pending?.n} initialDay={v.day} onDone={(m) => { setForm(null); setDone(m); loadDay(); }} />}
        {form === 'conteneur' && <ContainerForm key={pending?.n} initial={v.container} profile={profile} onDone={(m) => { setDone(m); loadDay(); }} />}
        {form === 'vente' && (
          <InvoiceForm key={v.ouryWork} profile={profile} initialClient={v.client}
            initial={v.ouryWork?v:undefined} currentDraft={currentDraft}
            onDone={(r) => { finishDraft(); setForm(null); setDone(direFactures(r)); loadDay(); }} />
        )}

        {form === 'reception' && <>
          <ChoixSociete titre="Cette marchandise est à quelle société ?" value={v.societe} onChange={(x) => setV({ ...v, societe: x })} profile={profile} disabled={busy} />
          <button onClick={docPicker.open} disabled={busy}
            className="w-full flex items-center gap-3 rounded-2xl bg-surface-subtle px-4 py-3 text-left">
            <Camera size={20} className="text-brand shrink-0" />
            <span>
              <span className="block text-body font-semibold text-text-primary">Photo ou fichier du bon de livraison</span>
              <span className="block text-caption text-text-muted">DEPOTEK remplit tout : produits, quantités, lots, dates</span>
            </span>
          </button>
          <p className="text-caption text-text-muted text-center">ou saisir à la main</p>
          <Field label="Produit"><Select options={productOpts} value={v.product ?? ''} onChange={set('product')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantité"><Input inputMode="decimal" value={v.qty ?? ''} onChange={set('qty')} /></Field>
            <Field label="N° de lot"><Input value={v.lot ?? ''} onChange={set('lot')} /></Field>
          </div>
          <Field label="Date d’expiration"><Input type="date" value={v.expiry ?? ''} onChange={set('expiry')} /></Field>
          <Field label="Marchandise d’un locataire (optionnel)"><Select options={locataires} value={v.owner ?? ''} onChange={set('owner')} /></Field>
          {v.ouryWork&&<Field label="Dépôt"><Select options={depotOpts} value={v.depot} onChange={e=>setV({...v,depot:e.target.value,room:''})}/></Field>}
          <Field label="Chambre froide"><Select options={v.ouryWork?receptionRooms.filter(opt=>rooms.some(r=>r.room_id===opt.value&&r.depot_code===v.depot)):receptionRooms} value={v.room ?? ''} onChange={set('room')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Coût unitaire"><Input inputMode="decimal" value={v.cost ?? ''} onChange={set('cost')} /></Field>
            <Field label="Devise"><Select options={[{ value: 'XOF', label: 'FCFA' }, { value: 'EUR', label: 'EUR' }, { value: 'USD', label: 'USD' }]}
              value={v.currency ?? 'XOF'} onChange={set('currency')} /></Field>
          </div>
          {v.currency === 'USD' && <Field label="Taux USD → FCFA"><Input inputMode="decimal" value={v.fx ?? ''} onChange={set('fx')} /></Field>}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Fournisseur"><Input value={v.supplier ?? ''} onChange={set('supplier')} /></Field>
            <Field label="N° conteneur"><Input value={v.container ?? ''} onChange={set('container')} /></Field>
          </div>
        </>}

        {form === 'encaissement' && <>
          <Field label="Client"><Select options={clientOpts} value={v.client ?? ''} onChange={(e) => setV({ ...v, client: e.target.value, societe: '' })} /></Field>
          {dus.client === v.client && dus.chez.length > 1 && <ChoixSociete titre={`${v.client} doit à plusieurs sociétés. Laquelle a reçu l’argent ?`} parmi={dus.chez} value={v.societe} onChange={(x) => setV({ ...v, societe: x })} profile={profile} disabled={busy} />}
          <Field label="Montant (FCFA)"><Input inputMode="numeric" value={v.amount ?? ''} onChange={set('amount')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Mode"><Select options={PAY} value={v.method ?? 'especes'} onChange={set('method')} /></Field>
            <Field label="Référence"><Input value={v.ref ?? ''} onChange={set('ref')} /></Field>
          </div>
          <p className="text-caption text-text-muted">Imputé automatiquement sur les factures les plus anciennes du client.</p>
        </>}

        {form === 'transfert' && <>
          <Field label="Produit"><Select options={productOpts} value={v.product ?? ''} onChange={(e) => setV({ ...v, product: e.target.value, societe: '' })} /></Field>
          <Field label="Quantité"><Input inputMode="decimal" value={v.qty ?? ''} onChange={set('qty')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="De"><Select options={depotOpts} value={v.from ?? ''} onChange={(e) => setV({ ...v, from: e.target.value, societe: '' })} /></Field>
            <Field label="Vers"><Select options={depotOpts.filter((d) => d.value !== v.from)} value={v.to ?? ''} onChange={set('to')} /></Field>
          </div>
          {chezQui.length > 1 && <ChoixSociete titre="Le stock de quelle société ?" parmi={chezQui} value={v.societe} onChange={(x) => setV({ ...v, societe: x })} profile={profile} disabled={busy} />}
          {v.to && <Field label="Chambre d’arrivée"><Select options={rooms.filter((r) => r.depot_code === v.to && r.status !== 'louee')
            .map((r) => ({ value: r.room_id, label: roomLabel(r) }))} value={v.room ?? ''} onChange={set('room')} /></Field>}
          {depots.length < 2 && <p className="text-caption text-text-muted">Ajoute un deuxième entrepôt dans Réglages pour transférer.</p>}
        </>}

        {form === 'deplacer' && <>
          <Field label="Lot"><Select options={lotOptsMove} value={v.lot_key ?? ''} onChange={set('lot_key')} /></Field>
          <Field label="Nouvelle chambre"><Select options={moveRooms} value={v.room ?? ''} onChange={set('room')} /></Field>
        </>}

        {form === 'inventaire' && <>
          <Field label="Lot compté"><Select options={lotOpts} value={v.lot_key ?? ''} onChange={set('lot_key')} /></Field>
          {lot && <p className="text-caption text-text-muted">Quantité système : {qty(lot.quantity)} {lot.unit_type}</p>}
          <Field label="Quantité comptée"><Input inputMode="decimal" value={v.counted ?? ''} onChange={set('counted')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type"><Select options={[{ value: 'non', label: 'Comptage' }, { value: 'oui', label: 'Perte / avarie' }]}
              value={v.loss ?? 'non'} onChange={set('loss')} /></Field>
            <Field label="Motif"><Input value={v.reason ?? ''} onChange={set('reason')} /></Field>
          </div>
        </>}

        {form === 'client' && <>
          <Field label="Nom"><Input value={v.name ?? ''} onChange={set('name')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Téléphone"><Input inputMode="tel" value={v.phone ?? ''} onChange={set('phone')} /></Field>
            <Field label="Type"><Select options={[
              { value: 'grossiste', label: 'Grossiste' }, { value: 'detaillant', label: 'Détaillant' }, { value: 'restaurant', label: 'Restaurant' },
              { value: 'supermarche', label: 'Supermarché' }, { value: 'locataire_froid', label: 'Locataire chambre' }, { value: 'autre', label: 'Autre' },
            ]} value={v.type ?? 'grossiste'} onChange={set('type')} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Limite de crédit"><Input inputMode="numeric" value={v.credit ?? ''} onChange={set('credit')} /></Field>
            <Field label="Délai (jours)"><Input inputMode="numeric" value={v.terms ?? ''} onChange={set('terms')} /></Field>
          </div>
        </>}

        {form === 'location' && <>
          <ChoixSociete titre="Quelle société loue cette chambre ?" facture value={v.societe} onChange={(x) => setV({ ...v, societe: x })} profile={profile} disabled={busy} />
          <Field label="Client"><Select options={clientOpts} value={v.client ?? ''} onChange={set('client')} /></Field>
          <Field label="Chambre (libres uniquement)"><Select options={freeRooms} value={v.room ?? ''} onChange={set('room')} /></Field>
          {freeRooms.length === 0 && <p className="text-caption text-text-muted">Aucune chambre libre : une chambre doit être vide pour être louée.</p>}
          <Field label="Facturation"><Select options={[{ value: 'mensuel', label: 'Loyer mensuel' }, { value: 'forfait', label: 'Forfait pour la période' }]}
            value={v.billing ?? 'mensuel'} onChange={set('billing')} /></Field>
          <Field label={(v.billing ?? 'mensuel') === 'mensuel' ? 'Loyer par mois (FCFA)' : 'Prix total du forfait (FCFA)'}>
            <Input inputMode="numeric" value={v.price ?? ''} onChange={set('price')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Début"><Input type="date" value={v.start ?? ''} onChange={set('start')} /></Field>
            <Field label={(v.billing ?? 'mensuel') === 'forfait' ? 'Fin' : 'Fin (optionnel)'}><Input type="date" value={v.end ?? ''} onChange={set('end')} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Électricité (Senelec)"><Select options={[{ value: 'oui', label: 'Payée par le locataire' }, { value: 'non', label: 'Incluse dans le prix' }]}
              value={v.elec ?? 'oui'} onChange={set('elec')} /></Field>
            <Field label="Caution (FCFA)"><Input inputMode="numeric" value={v.deposit ?? ''} onChange={set('deposit')} /></Field>
          </div>
          <p className="text-caption text-text-muted">
            {(v.billing ?? 'mensuel') === 'mensuel'
              ? 'Facturé d’avance chaque mois, au prorata le premier et le dernier mois. Première facture créée tout de suite.'
              : 'Facturé une seule fois, tout de suite.'} La chambre n’acceptera que la marchandise de ce client.
          </p>
        </>}

        {form === 'completer' && <>
          <Field label="Lot"><Select options={lotOpts} value={v.lot_key ?? ''} onChange={set('lot_key')} /></Field>
          {lot && <p className="text-caption text-text-muted">
            DLC : {lot.expiry_date ?? 'non renseignée'} · Coût : {lot.cost_unit_xof != null ? `${fcfa(lot.cost_unit_xof)} / ${lot.unit_type}` : 'non renseigné'}</p>}
          <Field label="Date limite (DLC)"><Input type="date" value={v.expiry ?? ''} onChange={set('expiry')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Coût par carton"><Input inputMode="decimal" value={v.cost ?? ''} onChange={set('cost')} /></Field>
            <Field label="Devise"><Select options={[{ value: 'XOF', label: 'FCFA' }, { value: 'EUR', label: 'EUR' }, { value: 'USD', label: 'USD' }]}
              value={v.currency ?? 'XOF'} onChange={set('currency')} /></Field>
          </div>
          {v.currency === 'USD' && <Field label="Taux USD → FCFA"><Input inputMode="decimal" value={v.fx ?? ''} onChange={set('fx')} /></Field>}
          <p className="text-caption text-text-muted">L’euro est converti au taux fixe 655,957. Seule la fiche du lot change, pas le grand livre.</p>
        </>}

        {form === 'fin_location' && <>
          <Field label="Chambre louée"><Select options={rentedRooms} value={v.contract ?? ''} onChange={set('contract')} /></Field>
          {rentedRooms.length === 0 && <p className="text-caption text-text-muted">Aucune chambre louée en ce moment.</p>}
          <Field label="Date de fin (défaut : aujourd’hui)"><Input type="date" value={v.end ?? ''} onChange={set('end')} /></Field>
        </>}

        {form !== 'vente' && form !== 'commande' && form !== 'conteneur' && form !== 'caisse' && <>
          <ErrorNote error={error} />
          <Button className="w-full" disabled={busy || aPreciser || !ready(form, v) || !!v.ouryWork && form==='reception' && !v.depot} onClick={submit}>{busy ? '…' : 'Valider'}</Button>
        </>}
      </Sheet>
    </Screen>
  );
}

function ready(form: Form | null, v: Record<string, string>): boolean {
  const num = (s?: string) => Number((s ?? '').replace(',', '.')) > 0;
  switch (form) {
    case 'vente': return !!v.product && !!v.client && num(v.qty);
    case 'reception': return !!v.product && !!v.lot && num(v.qty);
    case 'encaissement': return !!v.client && num(v.amount);
    case 'transfert': return !!v.product && num(v.qty) && !!v.from && !!v.to && v.from !== v.to;
    case 'deplacer': return !!v.lot_key && !!v.room;
    case 'inventaire': return !!v.lot_key && v.counted !== undefined && v.counted !== '' && !!v.reason;
    case 'client': return !!v.name?.trim();
    case 'location': return !!v.client && !!v.room && num(v.price) && (v.billing !== 'forfait' || !!v.end);
    case 'fin_location': return !!v.contract;
    case 'completer': return !!v.lot_key && (!!v.expiry || Number((v.cost ?? '').replace(',', '.')) > 0);
  }
  return false;
}
