-- ═════════════════════════════════════════════════════════════════════════════
-- DEPOTEK — Prêt pour une première vraie journée au dépôt
--   1. Équipe : le Super Admin peut ouvrir un accès magasinier ou finance.
--   2. Confidentialité : un magasinier ne lit ni coût, ni valeur, ni crédit.
--   3. Moteur : une seule alerte par sujet, mise à jour puis fermée toute seule ;
--      conteneurs attendus, frais oubliés, caisse non clôturée.
--   4. Caisse : clôture du jour enregistrée, depuis le téléphone.
--   5. Sauvegarde complète et restauration ; journal des erreurs de l'app.
-- ═════════════════════════════════════════════════════════════════════════════

-- ─── Outils ──────────────────────────────────────────────────────────────────

create or replace function public.fr_num(n numeric) returns text language sql immutable set search_path = public as $$
  select replace(to_char(trunc(n), 'FM999G999G999G999G990'), ',', ' ')
      || case when n <> trunc(n) then ',' || rtrim(split_part(trim_scale(round(abs(n), 2))::text, '.', 2), '0') else '' end
$$;
create or replace function public.fr_qty(n numeric, unit text) returns text language sql immutable set search_path = public as $$
  select fr_num(n) || ' ' || case unit when 'piece' then 'pièce' else unit end
      || case when abs(n) >= 2 and unit in ('carton', 'sac', 'palette', 'piece', 'tonne', 'litre') then 's' else '' end
$$;

-- Appel interne (moteur, tâche planifiée) : jamais une session d'utilisateur
create or replace function public.is_backend() returns boolean language sql stable set search_path = public as $$
  select auth.uid() is null and coalesce(auth.role(), '') not in ('authenticated', 'anon')
$$;
create or replace function public.sees_stock() returns boolean language sql stable security definer set search_path = public as $$
  select is_backend() or is_member()
$$;
create or replace function public.sees_costs() returns boolean language sql stable security definer set search_path = public as $$
  select is_backend() or has_role('manager', 'cfo')
$$;
revoke execute on function public.sees_stock(), public.sees_costs(), public.is_backend(), public.is_member(),
  public.tg_notify_pending_user(), public.tg_user_updated() from public, anon;
grant execute on function public.sees_stock(), public.sees_costs(), public.is_backend(), public.is_member() to authenticated, service_role;

-- ─── 1. Équipe ───────────────────────────────────────────────────────────────

create or replace function public.direction_setup_check() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
 lock table public.profiles in share row exclusive mode;
 if not exists(select from profiles where id=new.owner_id and active and role='admin')
 or (new.ceo_id is not null and not exists(select from profiles where id=new.ceo_id and active and role='manager'))
 or exists(select from profiles where active and role in ('admin','manager') and id<>new.owner_id and id is distinct from new.ceo_id)
 then raise exception 'Profils actifs incompatibles avec la direction'; end if;
 return new;
end $$;

create or replace function public.direction_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare pair public.direction_pair;
begin
 select * into pair from direction_pair;
 if not found then return new; end if;
 if tg_op='UPDATE' then
   if new.id<>old.id then raise exception 'Identité protégée'; end if;
   if (new.active,new.role,new.depot_id) is distinct from (old.active,old.role,old.depot_id)
      and auth.uid() is distinct from pair.owner_id then raise exception 'Super Admin requis'; end if;
 elsif new.active and new.id<>pair.owner_id and auth.uid() is distinct from pair.owner_id then
   raise exception 'Super Admin requis';
 end if;
 if (new.id=pair.owner_id and (not new.active or new.role<>'admin'))
 or (new.id=pair.ceo_id and new.role<>'manager') then raise exception 'Accès réservé au binôme de direction'; end if;
 -- Hors direction, un compte actif est magasinier ou finance, jamais manager ni admin
 if new.id<>pair.owner_id and new.id is distinct from pair.ceo_id and new.active and new.role not in ('magasinier','cfo')
 then raise exception 'La direction reste à deux : choisissez Magasinier ou Finance'; end if;
 return new;
end $$;

-- La demande d'accès se ferme avec la décision
create or replace function public.tg_close_pending_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.active and not old.active then
    update tasks set status = 'validee', decided_by = auth.uid(), decided_at = now()
     where dedupe_key = 'compte:' || new.id and status = 'ouverte';
  end if;
  return new;
end $$;
drop trigger if exists on_profile_activated on public.profiles;
create trigger on_profile_activated after update of active on public.profiles
  for each row execute function public.tg_close_pending_user();
revoke execute on function public.tg_close_pending_user() from public, anon, authenticated;

-- Un inconnu qui s'inscrit ne peut pas s'abonner aux alertes de l'entreprise
alter policy push_own on public.push_subscriptions with check (user_id = auth.uid() and public.is_member());
alter policy tg_links_own on public.telegram_links with check (user_id = auth.uid() and public.is_member());

-- ─── 2. Confidentialité ──────────────────────────────────────────────────────

revoke select on public.lots from authenticated, anon;
grant select (id, product_id, lot_number, supplier_id, container_no, container_id, production_date, expiry_date,
              original_qty, owner_client_id, created_by, created_at) on public.lots to authenticated;
revoke select on public.clients from authenticated, anon;
grant select (id, name, phone, type, payment_terms_days, active, demo, created_at) on public.clients to authenticated;
alter policy contracts_read on public.storage_contracts using (public.has_role('manager', 'cfo'));

create or replace view public.v_clients with (security_invoker = false, security_barrier = true) as
select c.id, c.name, c.phone, c.type, c.payment_terms_days, c.active, c.demo, c.created_at,
       case when (select sees_costs()) then c.credit_limit_xof end as credit_limit_xof,
       case when (select sees_costs()) then c.notes end            as notes
  from public.clients c where (select sees_stock());

create or replace view public.v_stock_lots with (security_invoker = false, security_barrier = true) as
select
  b.lot_id,
  b.depot_id,
  d.code                                   as depot_code,
  d.name                                   as depot_name,
  p.id                                     as product_id,
  p.sku,
  p.name                                   as product_name,
  p.category,
  p.unit_type,
  l.lot_number,
  l.container_no,
  s.name                                   as supplier,
  l.expiry_date,
  l.created_at::date                       as received_on,
  b.quantity,
  round(b.quantity * coalesce(p.unit_weight_kg, case p.unit_type when 'kg' then 1 when 'tonne' then 1000 else null end), 1) as weight_kg,
  case when (select sees_costs()) then round(b.quantity * coalesce(l.cost_unit_xof, 0))::bigint end as value_xof,
  (l.expiry_date - current_date)           as days_to_expiry,
  case
    when l.expiry_date is null                   then 'INCONNU'
    when l.expiry_date <  current_date           then 'EXPIRE'
    when l.expiry_date <= current_date + 15      then 'CRITIQUE'
    when l.expiry_date <= current_date + 45      then 'ATTENTION'
    else 'OK'
  end                                      as fefo_status,
  l.owner_client_id,
  oc.name                                  as owner_client,
  su.code                                  as room_code,
  su.name                                  as room_name,
  case when (select sees_costs()) then l.cost_unit_xof end::numeric(14,2) as cost_unit_xof,
  case when (select sees_costs()) then l.cost_unit end::numeric(14,4) as cost_unit,
  l.cost_currency                          as cost_currency
from public.stock_balances b
join public.lots     l on l.id = b.lot_id
join public.products p on p.id = l.product_id
join public.depots   d on d.id = b.depot_id
left join public.suppliers s on s.id = l.supplier_id
left join public.clients  oc on oc.id = l.owner_client_id
left join public.storage_units su on su.id = b.storage_unit_id
where b.quantity > 0 and (select sees_stock());

create or replace view public.v_storage_rooms with (security_invoker = false, security_barrier = true) as
with stock as (
  select b.storage_unit_id,
         sum(b.quantity * coalesce(p.unit_weight_kg, case p.unit_type when 'kg' then 1 when 'tonne' then 1000 end, 0)) as kg,
         sum(b.quantity) filter (where p.unit_type = 'carton') as cartons,
         sum(round(b.quantity * coalesce(l.cost_unit_xof, 0)))::bigint as value_xof,
         count(distinct l.id) as lots,
         string_agg(distinct p.name, ', ') as products
    from stock_balances b
    join lots l on l.id = b.lot_id
    join products p on p.id = l.product_id
   where b.quantity > 0 and b.storage_unit_id is not null
   group by b.storage_unit_id
)
select
  u.id as room_id, u.code as room_code, u.name as room_name, u.kind, u.temp_min_c, u.temp_max_c,
  u.capacity_tonnes, u.capacity_cartons, u.categories,
  d.id as depot_id, d.code as depot_code, d.name as depot_name,
  round(coalesce(s.kg, 0) / 1000.0, 2)     as used_tonnes,
  coalesce(s.cartons, 0)                    as used_cartons,
  case when (select sees_costs()) then coalesce(s.value_xof, 0) else 0 end as value_xof,
  coalesce(s.lots, 0)                       as lots,
  s.products,
  greatest(
    case when u.capacity_tonnes  > 0 then 100.0 * coalesce(s.kg, 0) / 1000.0 / u.capacity_tonnes end,
    case when u.capacity_cartons > 0 then 100.0 * coalesce(s.cartons, 0) / u.capacity_cartons end
  )::numeric(6,1)                           as fill_pct,
  c.id as contract_id, cl.name as tenant, c.billing,
  case when (select sees_costs()) then c.price_xof end as price_xof,
  c.start_date, c.end_date, c.electricity_by_tenant,
  case when c.id is not null then 'louee' when coalesce(s.lots, 0) > 0 then 'ods' else 'libre' end as status
from storage_units u
join depots d on d.id = u.depot_id
left join stock s on s.storage_unit_id = u.id
left join lateral (select k.* from storage_contracts k
   where k.storage_unit_id = u.id and k.active and k.start_date <= current_date and (k.end_date is null or k.end_date >= current_date)
   order by k.start_date desc limit 1) c on true
left join clients cl on cl.id = c.client_id
where u.active and d.active and (select sees_stock());
-- active_contract() renvoyait aussi le loyer : réservé aux vues et fonctions internes
revoke execute on function public.active_contract(uuid, date) from authenticated;

create or replace view public.v_stock_products with (security_invoker = false, security_barrier = true) as
with onhand as (
  select l.product_id,
         sum(b.quantity)                                   as quantity,
         sum(round(b.quantity * coalesce(l.cost_unit_xof, 0)))::bigint as value_xof,
         min(l.expiry_date) filter (where l.expiry_date >= current_date) as earliest_expiry,
         count(distinct l.id)                              as lots
  from public.stock_balances b
  join public.lots l on l.id = b.lot_id
  where b.quantity > 0 and l.owner_client_id is null
  group by l.product_id
),
sales as (
  select l.product_id, -sum(m.qty) / 30.0 as avg_daily_out
  from public.stock_movements m
  join public.lots l on l.id = m.lot_id
  where m.type = 'exit' and m.created_at >= now() - interval '30 days' and l.owner_client_id is null
    and not exists (select 1 from public.invoices i where i.id = m.invoice_id and i.status = 'annulee')
  group by l.product_id
)
select
  p.id as product_id, p.sku, p.name as product_name, p.category, p.unit_type,
  coalesce(o.quantity, 0)         as quantity,
  case when (select sees_costs()) then coalesce(o.value_xof, 0) end as value_xof,
  o.earliest_expiry,
  coalesce(o.lots, 0)             as lots,
  round(coalesce(s.avg_daily_out, 0), 2) as avg_daily_out,
  case when coalesce(s.avg_daily_out, 0) > 0
       then floor(coalesce(o.quantity, 0) / s.avg_daily_out)::integer end as days_of_cover,
  p.lead_time_days,
  p.min_stock,
  (coalesce(o.quantity, 0) < p.min_stock)
    or (coalesce(s.avg_daily_out, 0) > 0
        and coalesce(o.quantity, 0) / s.avg_daily_out <= p.lead_time_days + 15) as needs_reorder
from public.products p
left join onhand o on o.product_id = p.id
left join sales  s on s.product_id = p.id
where p.active and (select sees_stock());

create or replace view public.v_client_balances with (security_invoker = false, security_barrier = true) as
select
  c.id as client_id, c.name as client_name, c.phone, c.type, c.credit_limit_xof,
  coalesce(sum(i.total_xof - i.paid_xof), 0)::bigint                                                 as balance_xof,
  coalesce(sum(i.total_xof - i.paid_xof) filter (where i.due_date < current_date), 0)::bigint         as overdue_xof,
  max(greatest(current_date - i.due_date, 0))                                                        as max_days_overdue,
  count(i.id)                                                                                        as open_invoices,
  (c.credit_limit_xof > 0 and coalesce(sum(i.total_xof - i.paid_xof), 0) > c.credit_limit_xof)       as over_limit
from public.clients c
left join public.invoices i on i.client_id = c.id and i.status in ('emise', 'partielle')
where c.active and (select sees_costs())
group by c.id;

alter policy containers_read on public.containers using (public.has_role('manager', 'cfo'));
create or replace view public.v_containers with (security_invoker = false, security_barrier = true) as
select c.id, c.number, c.supplier, c.invoice_ref, c.currency, c.eta, c.status, c.depot_id, c.received_at, c.created_at,
  case when (select sees_costs()) then c.fx_rate_to_xof end as fx_rate_to_xof,
  case when (select sees_costs()) then c.lines
       else (select coalesce(jsonb_agg(l - 'cost_unit' order by n), '[]') from jsonb_array_elements(c.lines) with ordinality x(l, n)) end as lines,
  case when (select sees_costs()) then c.fees else '{}'::jsonb end as fees,
  case when (select sees_costs()) then c.fees_xof end as fees_xof
from public.containers c where (select sees_stock());

revoke all on public.v_clients, public.v_containers, public.v_stock_lots, public.v_storage_rooms, public.v_stock_products, public.v_client_balances from public, anon, authenticated;
grant select on public.v_clients, public.v_containers, public.v_stock_lots, public.v_storage_rooms, public.v_stock_products, public.v_client_balances to authenticated, service_role;

-- Montants et quantités lisibles dans les messages de vente (« 2 000 000 », pas « 2000000 » ni « 90.000 »)
do $$
declare
  f text; v_src text; r text[];
  v_all text[][] := array[
    ['v_client.name, v_balance, v_total, v_client.credit_limit_xof;', 'v_client.name, fr_num(v_balance), fr_num(v_total), fr_num(v_client.credit_limit_xof);'],
    ['v_prod.name, v_asked, v_avail;', 'v_prod.name, fr_num(v_asked), fr_num(v_avail);'],
    ['v_prod.name, p_qty, v_available;', 'v_prod.name, fr_num(p_qty), fr_num(v_available);'],
    ['v_prod.name, v_price, round(r.cost_xof), r.lot_number;', 'v_prod.name, fr_num(v_price), fr_num(round(r.cost_xof)), r.lot_number;'],
    ['|| '' ('' || v_total || '' FCFA)', '|| '' ('' || fr_num(v_total) || '' FCFA)'],
    ['trim(to_char(v_avail, ''FM999G999G990''))', 'fr_num(v_avail)'],
    ['round(v_min_cost) || '' FCFA)', 'fr_num(round(v_min_cost)) || '' FCFA)']];
begin
  foreach f in array array['sale_quote(text,jsonb,text)', 'create_sale(text,jsonb,text,integer,boolean,text)', 'dispatch_fefo(text,numeric,text,text,bigint,integer,boolean,boolean,text)'] loop
    v_src := pg_get_functiondef(('public.' || f)::regprocedure);
    foreach r slice 1 in array v_all loop v_src := replace(v_src, r[1], r[2]); end loop;
    if position('fr_num' in v_src) = 0 then raise exception '% : version inattendue', f; end if;
    execute v_src;
  end loop;
end $$;

-- Journal du jour : quantités et moyens de paiement en clair
do $$
declare v_src text := pg_get_functiondef('public.operations_day(date,integer)'::regprocedure); r text[];
begin
  foreach r slice 1 in array array[
    ['''Encaissement '' || coalesce(method::text, '''')', '''Encaissement '' || case method::text when ''especes'' then ''en espèces'' when ''orange_money'' then ''Orange Money'' when ''wave'' then ''Wave'' when ''cheque'' then ''par chèque'' when ''virement'' then ''par virement'' else coalesce(method::text, '''') end'],
    ['qty || '' '' || unit_type || '' · lot ''', 'fr_qty(qty, unit_type::text) || '' · lot '''],
    ['else ''Inventaire — '' || product end', 'else case when reason like ''Annulation %'' then ''Vente annulée, remise en stock — '' else ''Inventaire — '' end || product end'],
    ['number || '' · '' || qty || '' × ''', 'number || '' · '' || fr_num(qty) || '' × ''']] loop
    if position(r[1] in v_src) = 0 then raise exception 'operations_day : version inattendue'; end if;
    v_src := replace(v_src, r[1], r[2]);
  end loop;
  execute v_src;
end $$;

-- Ventes : le contrôle reste entier, mais les montants confidentiels ne sortent pas dans un message
alter function public.sale_quote(text, jsonb, text) rename to sale_quote_internal;
alter function public.create_sale(text, jsonb, text, integer, boolean, text) rename to create_sale_internal;
alter function public.dispatch_fefo(text, numeric, text, text, bigint, integer, boolean, boolean, text) rename to dispatch_fefo_internal;
revoke all on function public.sale_quote_internal(text, jsonb, text), public.create_sale_internal(text, jsonb, text, integer, boolean, text),
  public.dispatch_fefo_internal(text, numeric, text, text, bigint, integer, boolean, boolean, text) from public, anon, authenticated;

create function public.sale_quote(p_client text, p_lines jsonb, p_depot text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q jsonb; v_lines jsonb;
begin
  q := sale_quote_internal(p_client, p_lines, p_depot);
  if sees_costs() then return q; end if;
  select coalesce(jsonb_agg((l - 'cost' - 'margin' - 'unit_cost') || jsonb_build_object('warnings',
           (select coalesce(jsonb_agg(case when w like 'Sous le prix de revient%' then 'Prix à valider par la direction' else w end), '[]')
              from jsonb_array_elements_text(l->'warnings') w)) order by n), '[]')
    into v_lines from jsonb_array_elements(q->'lines') with ordinality x(l, n);
  return jsonb_build_object('client', q->'client', 'terms_days', q->'terms_days', 'total', q->'total', 'due_date', q->'due_date',
    'over_limit', q->'over_limit', 'ok', q->'ok', 'lines', v_lines);
end $$;

create or replace function public.staff_sale_error(p text) returns text language sql immutable set search_path = public as $$
  select case when p like 'VENTE BLOQUÉE%limite de crédit%' then 'VENTE BLOQUÉE — le crédit de ce client doit être validé par la direction'
              when p like 'VENTE BLOQUÉE%' then 'VENTE BLOQUÉE — ce prix doit être validé par la direction' else p end
$$;
create function public.create_sale(
  p_client text, p_lines jsonb, p_depot text default null, p_due_days integer default null,
  p_force boolean default false, p_notes text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return create_sale_internal(p_client, p_lines, p_depot, p_due_days, p_force, p_notes);
exception when raise_exception then
  if sees_costs() or staff_sale_error(sqlerrm) = sqlerrm then raise; end if;
  raise exception '%', staff_sale_error(sqlerrm);
end $$;
create function public.dispatch_fefo(
  p_product text, p_qty numeric, p_client text, p_depot text default null,
  p_unit_price_xof bigint default null, p_due_days integer default null,
  p_create_invoice boolean default true, p_force boolean default false, p_notes text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return dispatch_fefo_internal(p_product, p_qty, p_client, p_depot, p_unit_price_xof, p_due_days, p_create_invoice, p_force, p_notes);
exception when raise_exception then
  if sees_costs() or staff_sale_error(sqlerrm) = sqlerrm then raise; end if;
  raise exception '%', staff_sale_error(sqlerrm);
end $$;
revoke execute on function public.staff_sale_error(text), public.sale_quote(text, jsonb, text), public.create_sale(text, jsonb, text, integer, boolean, text),
  public.dispatch_fefo(text, numeric, text, text, bigint, integer, boolean, boolean, text) from public, anon;
grant execute on function public.sale_quote(text, jsonb, text), public.create_sale(text, jsonb, text, integer, boolean, text),
  public.dispatch_fefo(text, numeric, text, text, bigint, integer, boolean, boolean, text) to authenticated;

-- ─── 4. Clôture de caisse (avant le moteur, qui la surveille) ────────────────

create table public.cash_closings (
  day             date primary key,
  opening_xof     bigint not null check (opening_xof >= 0),
  cash_in_xof     bigint not null check (cash_in_xof >= 0),
  cash_out_xof    bigint not null default 0 check (cash_out_xof >= 0),
  out_note        text,
  counted_xof     bigint not null check (counted_xof >= 0),
  difference_xof  bigint generated always as (counted_xof - (opening_xof + cash_in_xof - cash_out_xof)) stored,
  note            text,
  history         jsonb not null default '[]'::jsonb,   -- clôtures corrigées, jamais effacées
  closed_by       uuid references auth.users(id),
  closed_at       timestamptz not null default now()
);
alter table public.cash_closings enable row level security;
revoke all on public.cash_closings from public, anon, authenticated;
grant select on public.cash_closings to authenticated;
grant all on public.cash_closings to service_role;
create policy cash_closings_read on public.cash_closings for select to authenticated using (public.has_role('manager', 'cfo'));

create or replace function public.cash_receipts(p_day date) returns table (method text, amount_xof bigint, n bigint, demo boolean)
language sql stable security definer set search_path = public as $$
  select x.method, sum(x.amount)::bigint, count(*), x.demo from (
    select p.method::text, p.amount_xof as amount, c.demo from payments p join invoices i on i.id = p.invoice_id join clients c on c.id = i.client_id
     where p.paid_at >= p_day::timestamp at time zone 'Africa/Dakar' and p.paid_at < (p_day + 1)::timestamp at time zone 'Africa/Dakar'
    union all
    select e.method::text, -e.amount, false from rep_events e
     where e.kind = 'cash' and e.stamp >= p_day::timestamp at time zone 'Africa/Dakar' and e.stamp < (p_day + 1)::timestamp at time zone 'Africa/Dakar'
  ) x group by x.method, x.demo
$$;
revoke execute on function public.cash_receipts(date) from public, anon, authenticated;

create or replace function public.cash_day(p_day date default current_date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_prev cash_closings; v_row cash_closings;
begin
  perform require_role('manager', 'cfo');
  if p_day is null or p_day > current_date then raise exception 'Date invalide'; end if;
  select * into v_prev from cash_closings where day < p_day order by day desc limit 1;
  select * into v_row from cash_closings where day = p_day;
  return jsonb_build_object('day', p_day,
    'opening', coalesce(v_row.opening_xof, v_prev.counted_xof, 0), 'previous_day', v_prev.day,
    'cash_in', (select coalesce(sum(amount_xof), 0) from cash_receipts(p_day) where method = 'especes' and not demo),
    'by_method', (select coalesce(jsonb_object_agg(method, amount_xof), '{}') from cash_receipts(p_day) where not demo),
    'receipts', (select coalesce(sum(n), 0) from cash_receipts(p_day) where not demo),
    'demo_receipts', (select coalesce(sum(n), 0) from cash_receipts(p_day) where demo),
    'closing', case when v_row.day is not null then to_jsonb(v_row) - 'closed_by' - 'history'
                 || jsonb_build_object('by', (select full_name from profiles where id = v_row.closed_by)) end);
end $$;

create or replace function public.close_cash(
  p_day date, p_counted_xof bigint, p_opening_xof bigint default null, p_cash_out_xof bigint default 0,
  p_out_note text default null, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_old cash_closings; v cash_closings; v_in bigint; v_open bigint;
begin
  perform require_role('manager', 'cfo');
  if p_day is null or p_day > current_date or p_day < current_date - 31 then raise exception 'Date invalide'; end if;
  if p_counted_xof is null or p_counted_xof < 0 then raise exception 'Indiquez les espèces comptées'; end if;
  if coalesce(p_cash_out_xof, 0) < 0 or coalesce(p_opening_xof, 0) < 0 then raise exception 'Montant invalide'; end if;
  if coalesce(p_cash_out_xof, 0) > 0 and nullif(trim(p_out_note), '') is null then raise exception 'Précisez à quoi a servi l''argent sorti'; end if;
  perform pg_advisory_xact_lock(hashtext('cash_closings'));
  if exists (select 1 from cash_closings where day > p_day) then raise exception 'Une journée plus récente est déjà clôturée'; end if;
  select * into v_old from cash_closings where day = p_day;
  select coalesce(sum(amount_xof), 0) into v_in from cash_receipts(p_day) where method = 'especes' and not demo;
  v_open := coalesce(p_opening_xof, (select counted_xof from cash_closings where day < p_day order by day desc limit 1), 0);
  insert into cash_closings (day, opening_xof, cash_in_xof, cash_out_xof, out_note, counted_xof, note, closed_by)
  values (p_day, v_open, v_in, coalesce(p_cash_out_xof, 0), nullif(trim(p_out_note), ''), p_counted_xof, nullif(trim(p_note), ''), auth.uid())
  on conflict (day) do update set opening_xof = excluded.opening_xof, cash_in_xof = excluded.cash_in_xof, cash_out_xof = excluded.cash_out_xof,
    out_note = excluded.out_note, counted_xof = excluded.counted_xof, note = excluded.note, closed_by = excluded.closed_by, closed_at = now(),
    history = cash_closings.history || (to_jsonb(v_old) - 'history')
  returning * into v;
  if v.difference_xof <> 0 then
    insert into tasks (kind, severity, title, body, audience, dedupe_key)
    values ('caisse', 'warning', 'Écart de caisse du ' || to_char(p_day, 'DD/MM') || ' : ' || case when v.difference_xof > 0 then '+' else '−' end || fr_num(abs(v.difference_xof)) || ' FCFA',
      'Attendu ' || fr_num(v.opening_xof + v.cash_in_xof - v.cash_out_xof) || ' FCFA, compté ' || fr_num(v.counted_xof) || ' FCFA.' || coalesce(' Motif : ' || v.note, ' Aucun motif indiqué.'),
      '{manager,cfo,admin}', 'ecart:' || p_day)
    on conflict (dedupe_key) do update set title = excluded.title, body = excluded.body, status = 'ouverte', decided_at = null, decided_by = null;
  else
    update tasks set status = 'resolue', decided_at = now() where dedupe_key = 'ecart:' || p_day and status = 'ouverte';
  end if;
  update tasks set status = 'resolue', decided_at = now() where topic_key(dedupe_key) = 'caisse:' || p_day and status = 'ouverte';
  return to_jsonb(v) - 'history' - 'closed_by';
end $$;
revoke execute on function public.cash_day(date), public.close_cash(date, bigint, bigint, bigint, text, text) from public, anon;
grant execute on function public.cash_day(date), public.close_cash(date, bigint, bigint, bigint, text, text) to authenticated;

-- ─── Corriger une erreur : annuler un encaissement ou une vente ──────────────
-- Rien ne disparaît : ce qui est annulé reste ici, avec la raison et la personne.
create table public.cancellations (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  kind       text not null check (kind in ('paiement', 'vente')),
  invoice_id uuid references public.invoices(id) on delete cascade,
  amount_xof bigint not null,
  reason     text not null,
  by_user    uuid references auth.users(id) on delete set null,
  detail     jsonb not null default '{}'
);
alter table public.cancellations enable row level security;
revoke all on public.cancellations from public, anon, authenticated;
grant select on public.cancellations to authenticated;
grant all on public.cancellations to service_role;
create policy cancellations_read on public.cancellations for select to authenticated using (public.has_role('manager', 'cfo'));

create or replace function public.cancel_payment(p_payment uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_pay payments; v_inv invoices; v_paid bigint; v_day date;
begin
  perform require_role('manager', 'cfo');
  if nullif(trim(p_reason), '') is null then raise exception 'Dites pourquoi vous annulez'; end if;
  select * into v_pay from payments where id = p_payment for update;
  if not found then raise exception 'Encaissement introuvable'; end if;
  v_day := (v_pay.paid_at at time zone 'Africa/Dakar')::date;
  if v_pay.method = 'especes' and exists (select 1 from cash_closings where day >= v_day) then
    raise exception 'La caisse du % est clôturée : corrigez la clôture, ou enregistrez la sortie d''argent aujourd''hui', to_char(v_day, 'DD/MM'); end if;
  select * into v_inv from invoices where id = v_pay.invoice_id for update;
  insert into cancellations (kind, invoice_id, amount_xof, reason, by_user, detail)
  values ('paiement', v_inv.id, v_pay.amount_xof, trim(p_reason), auth.uid(), to_jsonb(v_pay));
  delete from payments where id = v_pay.id;
  select coalesce(sum(amount_xof), 0) into v_paid from payments where invoice_id = v_inv.id;
  update invoices set paid_xof = v_paid, status = case when v_paid > 0 then 'partielle' else 'emise' end::invoice_status where id = v_inv.id;
  return jsonb_build_object('invoice_number', v_inv.number, 'amount_xof', v_pay.amount_xof, 'balance_xof', v_inv.total_xof - v_paid);
end $$;

create or replace function public.cancel_sale(p_invoice uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_inv invoices; r record; v_qty numeric := 0;
begin
  perform require_role('manager');
  if nullif(trim(p_reason), '') is null then raise exception 'Dites pourquoi vous annulez'; end if;
  select * into v_inv from invoices where id = p_invoice for update;
  if not found then raise exception 'Facture introuvable'; end if;
  if v_inv.kind <> 'vente' then raise exception 'Seule une facture de vente s''annule ici'; end if;
  if v_inv.status = 'annulee' then raise exception 'Facture % déjà annulée', v_inv.number; end if;
  if v_inv.paid_xof > 0 then raise exception 'Annulez d''abord les encaissements de cette facture'; end if;
  for r in select lot_id, depot_id, storage_unit_id, client_id, -sum(qty) as qty from stock_movements
            where invoice_id = v_inv.id group by lot_id, depot_id, storage_unit_id, client_id having sum(qty) < 0 loop
    insert into stock_movements (lot_id, depot_id, storage_unit_id, type, qty, reason, client_id, invoice_id, created_by)
    values (r.lot_id, r.depot_id, r.storage_unit_id, 'adjustment', r.qty, 'Annulation ' || v_inv.number || ' : ' || trim(p_reason), r.client_id, v_inv.id, auth.uid());
    v_qty := v_qty + r.qty;
  end loop;
  update invoices set status = 'annulee' where id = v_inv.id;
  insert into cancellations (kind, invoice_id, amount_xof, reason, by_user, detail)
  values ('vente', v_inv.id, v_inv.total_xof, trim(p_reason), auth.uid(), jsonb_build_object('number', v_inv.number));
  update tasks set status = 'resolue', decided_at = now() where status = 'ouverte' and dedupe_key = 'derogation:' || v_inv.id;
  return jsonb_build_object('invoice_number', v_inv.number, 'total_xof', v_inv.total_xof, 'quantity', v_qty);
end $$;
revoke execute on function public.cancel_payment(uuid, text), public.cancel_sale(uuid, text) from public, anon;
grant execute on function public.cancel_payment(uuid, text), public.cancel_sale(uuid, text) to authenticated;

-- ─── 5a. Journal des erreurs de l'app ────────────────────────────────────────

create table public.app_errors (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  user_id  uuid references auth.users(id) on delete set null,
  place    text not null,
  message  text not null,
  detail   text,
  build    text
);
create index app_errors_at on public.app_errors (at desc);
alter table public.app_errors enable row level security;
revoke all on public.app_errors from public, anon, authenticated;
grant select on public.app_errors to authenticated;
grant all on public.app_errors to service_role;
create policy app_errors_read on public.app_errors for select to authenticated using (public.has_role('admin'));

create or replace function public.log_error(p_place text, p_message text, p_detail text default null, p_build text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or nullif(trim(p_message), '') is null then return; end if;
  if (select count(*) from app_errors where user_id = auth.uid() and at > now() - interval '1 hour') >= 30 then return; end if;
  insert into app_errors (user_id, place, message, detail, build)
  values (auth.uid(), left(coalesce(p_place, '?'), 80), left(p_message, 400), left(p_detail, 2000), left(p_build, 40));
end $$;
revoke execute on function public.log_error(text, text, text, text) from public, anon;
grant execute on function public.log_error(text, text, text, text) to authenticated, service_role;

-- ─── 3. Moteur : un sujet = une alerte ───────────────────────────────────────

-- 'creance:<client>:2026-52' → 'creance:<client>' ; null pour les alertes ponctuelles
create or replace function public.topic_key(k text) returns text language sql immutable set search_path = public as $$
  select case split_part(k, ':', 1)
    when 'fefo' then split_part(k, ':', 1) || ':' || split_part(k, ':', 2) || ':' || split_part(k, ':', 3)
    when 'erreurs' then 'erreurs' when 'sauvegarde' then 'sauvegarde'
    else case when split_part(k, ':', 1) in ('rupture', 'reappro', 'creance', 'credit', 'chambre', 'conteneur', 'frais', 'caisse')
              then split_part(k, ':', 1) || ':' || split_part(k, ':', 2) end
  end
$$;
create index tasks_topic_idx on public.tasks (public.topic_key(dedupe_key)) where status = 'ouverte';

create or replace function public.engine_findings()
returns table (kind text, severity public.alert_level, title text, body text, action jsonb, link text, audience public.user_role[], topic text, period text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_week text := to_char(current_date, 'IYYY-IW');
  v_all  user_role[] := '{magasinier,manager,cfo,admin}';
  v_fin  user_role[] := '{manager,cfo,admin}';
  v_firm text := coalesce(nullif((select value from app_settings where key = 'company_name'), ''), 'notre dépôt');
begin
  -- Rupture, puis réapprovisionnement
  return query select 'rupture', 'critical'::alert_level, 'Rupture : ' || s.product_name,
      'Plus aucun stock disponible. Ventes récentes : ' || fr_qty(s.avg_daily_out, s.unit_type::text) || ' par jour.',
      jsonb_build_object('tool', 'bon_commande', 'args', jsonb_build_object('produit', s.sku,
        'quantite', greatest(ceil(s.avg_daily_out * (s.lead_time_days + 30)), s.min_stock * 2, 1))),
      null::text, v_all, 'rupture:' || s.product_id, v_week
    from v_stock_products s where s.quantity = 0 and s.avg_daily_out > 0;

  return query select 'reappro', 'warning'::alert_level, 'Commander : ' || s.product_name,
      'Stock ' || fr_qty(s.quantity, s.unit_type::text) || coalesce(', soit ' || s.days_of_cover || ' j de ventes', '') ||
        ' pour un délai fournisseur de ' || s.lead_time_days || ' j.',
      jsonb_build_object('tool', 'bon_commande', 'args', jsonb_build_object('produit', s.sku,
        'quantite', greatest(ceil(s.avg_daily_out * (s.lead_time_days + 30) - s.quantity), s.min_stock * 2 - s.quantity, 1))),
      null::text, v_fin, 'reappro:' || s.product_id, v_week
    from v_stock_products s where s.needs_reorder and s.quantity > 0;

  -- Lots expirés ou à 15 jours
  return query select 'fefo', case when l.fefo_status = 'EXPIRE' then 'critical' else 'warning' end::alert_level,
      case when l.fefo_status = 'EXPIRE' then 'Lot expiré à retirer : ' else 'Lot à écouler : ' end || l.product_name,
      'Lot ' || l.lot_number || ' (' || coalesce(l.room_name, l.depot_name) || ') : ' || fr_qty(l.quantity, l.unit_type::text) ||
        case when l.fefo_status = 'EXPIRE' then ', expiré depuis ' || -l.days_to_expiry || ' j. Il ne peut plus être vendu.'
             else ', expire dans ' || l.days_to_expiry || ' j. Proposez-le en priorité, au besoin avec une remise.' end,
      null::jsonb, null::text, v_all, 'fefo:' || l.lot_id || ':' || l.depot_id, l.fefo_status
    from v_stock_lots l where l.fefo_status in ('EXPIRE', 'CRITIQUE') and l.owner_client_id is null;

  -- Argent dû
  return query select 'creance', case when b.max_days_overdue > 30 then 'critical' else 'warning' end::alert_level,
      'Relancer ' || b.client_name,
      fr_num(b.overdue_xof) || ' FCFA en retard (jusqu''à ' || b.max_days_overdue || ' j). Encours total : ' || fr_num(b.balance_xof) || ' FCFA.',
      null::jsonb,
      case when b.phone is not null then
        'https://wa.me/' || case when length(regexp_replace(b.phone, '\D', '', 'g')) = 9 then '221' else '' end || regexp_replace(b.phone, '\D', '', 'g') ||
        '?text=' || replace(replace(replace(replace(replace(replace(
          'Bonjour ' || b.client_name || ', petit rappel : votre solde chez ' || v_firm || ' est de ' || fr_num(b.balance_xof) || ' FCFA, dont ' ||
          fr_num(b.overdue_xof) || ' FCFA échus. Merci de nous indiquer la date de règlement.',
          '%', '%25'), ' ', '%20'), '''', '%27'), ',', '%2C'), '&', '%26'), '#', '%23') end,
      v_fin, 'creance:' || b.client_id, v_week
    from v_client_balances b where b.overdue_xof > 0;

  return query select 'credit', 'warning'::alert_level, 'Limite de crédit dépassée : ' || b.client_name,
      'Encours ' || fr_num(b.balance_xof) || ' FCFA pour une limite de ' || fr_num(b.credit_limit_xof) || ' FCFA. Les nouvelles ventes à crédit sont bloquées.',
      null::jsonb, null::text, v_fin, 'credit:' || b.client_id, v_week
    from v_client_balances b where b.over_limit;

  -- Chambres
  return query select 'chambre', case when r.fill_pct >= 100 then 'critical' else 'warning' end::alert_level,
      'Chambre presque pleine : ' || r.room_name || ' (' || r.depot_name || ')',
      'Remplissage ' || fr_num(r.fill_pct) || ' %' ||
        case when r.capacity_tonnes is not null then ', ' || fr_num(r.used_tonnes) || ' t sur ' || fr_num(r.capacity_tonnes) || ' t'
             when r.capacity_cartons is not null then ', ' || fr_num(r.used_cartons) || ' cartons sur ' || fr_num(r.capacity_cartons) else '' end ||
        '. Prévoyez une autre chambre pour les prochaines réceptions.',
      null::jsonb, null::text, v_all, 'chambre:' || r.room_id, v_week
    from v_storage_rooms r where r.fill_pct >= 90 and r.status <> 'louee';

  -- Conteneurs attendus sous 3 jours, ou en retard de déchargement
  return query select 'conteneur', case when c.eta < current_date then 'critical' else 'warning' end::alert_level,
      'Conteneur ' || c.number || case when c.eta < current_date then ' à décharger, prévu le ' || to_char(c.eta, 'DD/MM')
        when c.eta = current_date then ' attendu aujourd’hui' when c.eta = current_date + 1 then ' attendu demain'
        else ' attendu le ' || to_char(c.eta, 'DD/MM') end,
      (select string_agg(coalesce(l->>'product', l->>'sku') || ' : ' || fr_qty((l->>'expected')::numeric, coalesce(l->>'unit', 'carton')), ', ') from jsonb_array_elements(c.lines) l) ||
        '. Place libre en chambre : ' || fr_num(coalesce((select round(sum(greatest(r.capacity_tonnes - r.used_tonnes, 0)), 1) from v_storage_rooms r where r.status <> 'louee'), 0)) || ' t.',
      null::jsonb, null::text, v_all, 'conteneur:' || c.id,
      c.eta || case when c.eta < current_date then ':retard' when c.eta = current_date then ':jour' else '' end
    from containers c where c.status = 'en_route' and c.eta <= current_date + 3;

  return query select 'frais', 'warning'::alert_level, 'Frais à saisir : conteneur ' || c.number,
      'Fret, douane et transit manquent. Sans eux, le prix de revient des cartons est trop bas et la marge affichée trop belle.',
      null::jsonb, null::text, v_fin, 'frais:' || c.id, v_week
    from containers c where c.status = 'recu' and c.fees_xof = 0 and c.received_at > now() - interval '45 days';

  -- Caisse : dernière journée avec des espèces, passée et non clôturée
  return query select 'caisse', 'warning'::alert_level, 'Caisse du ' || to_char(d.day, 'DD/MM') || ' à clôturer',
      fr_num(d.amount) || ' FCFA encaissés en espèces ce jour-là. Comptez et enregistrez la clôture.',
      null::jsonb, null::text, v_fin, 'caisse:' || d.day, 'jour'
    from (select g.day::date as day, (select sum(x.amount_xof) from cash_receipts(g.day::date) x where x.method = 'especes' and not x.demo) as amount
            from generate_series(current_date - 7, current_date - 1, interval '1 day') g(day)) d
   where d.amount > 0 and not exists (select 1 from cash_closings k where k.day >= d.day)
   order by d.day desc limit 1;

  -- L'app elle-même
  return query select 'technique', 'warning'::alert_level, 'L’app a rencontré ' || e.n || ' erreurs en 24 h',
      'Dernière : ' || e.last || '. Le détail est dans Réglages › Sauvegarde et suivi.', null::jsonb, null::text, '{admin}'::user_role[], 'erreurs', to_char(current_date, 'YYYY-MM-DD')
    from (select count(*) n, (array_agg(a.message order by a.at desc))[1] last from app_errors a where a.at > now() - interval '24 hours') e where e.n >= 3;
  return query select 'technique', 'warning'::alert_level, 'Sauvegarde automatique en retard',
      'Aucune sauvegarde depuis 3 jours. Téléchargez-en une dans Réglages › Sauvegarde et suivi.', null::jsonb, null::text, '{admin}'::user_role[], 'sauvegarde', v_week
    from app_settings a where a.key = 'last_backup_at' and nullif(a.value, '')::timestamptz < now() - interval '3 days';
end $$;
revoke execute on function public.engine_findings(), public.topic_key(text) from public, anon, authenticated;
grant execute on function public.engine_findings(), public.topic_key(text) to service_role;

create or replace function public.engine_scan() returns integer
language plpgsql security definer set search_path = public as $$
declare v_f jsonb; v_n integer := 0; v_k integer;
begin
  perform pg_advisory_xact_lock(hashtext('engine_scan'));
  select coalesce(jsonb_agg(to_jsonb(f)), '[]') into v_f from engine_findings() f;

  -- Fini : le sujet n'est plus d'actualité
  update tasks t set status = 'resolue', decided_at = now()
   where t.status = 'ouverte' and topic_key(t.dedupe_key) is not null
     and not exists (select 1 from jsonb_to_recordset(v_f) f(topic text) where f.topic = topic_key(t.dedupe_key));

  -- Déjà signalé : on met à jour la même alerte ; un passage à « urgent » prévient de nouveau
  update tasks t set title = f.title, body = f.body, severity = f.severity, action = f.action, link = f.link, audience = f.audience,
      notified_at = case when f.severity = 'critical' and t.severity <> 'critical' then null else t.notified_at end,
      dedupe_key = case when exists (select 1 from tasks o where o.dedupe_key = f.topic || ':' || f.period and o.id <> t.id) then t.dedupe_key else f.topic || ':' || f.period end
    from jsonb_to_recordset(v_f) f(title text, body text, severity alert_level, action jsonb, link text, audience user_role[], topic text, period text)
   where t.status = 'ouverte' and topic_key(t.dedupe_key) = f.topic
     and (t.title, t.body, t.severity, t.dedupe_key) is distinct from (f.title, f.body, f.severity, f.topic || ':' || f.period);

  insert into tasks (kind, severity, title, body, action, link, audience, dedupe_key)
  select f.kind, f.severity, f.title, f.body, f.action, f.link, f.audience, f.topic || ':' || f.period
    from jsonb_to_recordset(v_f) f(kind text, severity alert_level, title text, body text, action jsonb, link text, audience user_role[], topic text, period text)
   where not exists (select 1 from tasks o where o.status = 'ouverte' and topic_key(o.dedupe_key) = f.topic)
  on conflict (dedupe_key) do nothing;
  get diagnostics v_n = row_count;

  -- Pertes importantes (> 100 000 FCFA) déclarées aujourd'hui
  insert into tasks (kind, severity, title, body, dedupe_key)
  select 'anomalie', 'warning', 'Perte déclarée : ' || p.name,
         fr_qty(abs(m.qty), p.unit_type::text) || ' (lot ' || l.lot_number || '), soit ' ||
           fr_num(round(abs(m.qty) * coalesce(l.cost_unit_xof, 0))) || ' FCFA. Motif : ' || coalesce(m.reason, 'non précisé'),
         'perte:' || m.id
    from stock_movements m join lots l on l.id = m.lot_id join products p on p.id = l.product_id
   where m.type in ('loss', 'adjustment') and m.qty < 0 and m.created_at >= current_date
     and abs(m.qty) * coalesce(l.cost_unit_xof, 0) > 100000
  on conflict (dedupe_key) do nothing;
  get diagnostics v_k = row_count; v_n := v_n + v_k;

  v_n := v_n + engine_scan_rooms();
  v_n := v_n + engine_scan_promises();
  v_n := v_n + engine_scan_data();
  delete from app_errors where at < now() - interval '30 days';
  return v_n;
end $$;

-- L'accueil demande un passage immédiat : un conteneur déchargé ou une facture payée quitte la liste tout de suite
create or replace function public.refresh_alerts() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not is_member() then raise exception 'Accès réservé à l''équipe'; end if;
  if not pg_try_advisory_xact_lock(hashtext('engine_scan')) then return false; end if;
  perform engine_scan();
  return true;
end $$;
revoke execute on function public.refresh_alerts() from public, anon;
grant execute on function public.refresh_alerts() to authenticated;

-- Chambres : le remplissage est désormais un sujet suivi ; restent les fins de location
create or replace function public.engine_scan_rooms() returns integer
language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  insert into tasks (kind, severity, title, body, dedupe_key)
  select 'location', 'warning', 'Fin de location : ' || cl.name || ', chambre ' || u.name,
         'Le contrat se termine le ' || to_char(c.end_date, 'DD/MM/YYYY') ||
           '. Renouveler avec le client, ou prévoir la libération de la chambre.',
         'location:' || c.id || ':' || c.end_date
    from storage_contracts c join clients cl on cl.id = c.client_id join storage_units u on u.id = c.storage_unit_id
   where c.active and c.end_date between current_date and current_date + 7
  on conflict (dedupe_key) do nothing;
  get diagnostics v_n = row_count;
  update storage_contracts set active = false where active and end_date < current_date;
  return v_n;
end $$;

-- Doublons déjà ouverts : on garde le plus récent de chaque sujet
update public.tasks t set status = 'resolue', decided_at = now()
 where t.status = 'ouverte' and public.topic_key(t.dedupe_key) is not null
   and exists (select 1 from public.tasks n where n.status = 'ouverte' and public.topic_key(n.dedupe_key) = public.topic_key(t.dedupe_key)
                and (n.created_at, n.id) > (t.created_at, t.id));

-- Le point du matin, en une notification (une fois par jour, à partir de 7 h)
create or replace function public.morning_point() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_body text; v_done date; v_due bigint; v_due_n int; v_box int; v_box_t text; v_exp int; v_buy int; v_wait int;
begin
  if (now() at time zone 'Africa/Dakar')::time < '07:00' then return null; end if;
  perform pg_advisory_xact_lock(hashtext('morning_point'));
  select nullif(value, '')::date into v_done from app_settings where key = 'point_sent_on';
  if v_done >= current_date then return null; end if;
  insert into app_settings (key, value, updated_at) values ('point_sent_on', current_date::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  select coalesce(sum(overdue_xof), 0), count(*) into v_due, v_due_n from v_client_balances where overdue_xof > 0;
  select count(*), min(title) into v_box, v_box_t from tasks where status = 'ouverte' and kind = 'conteneur';
  select count(*) into v_exp from tasks where status = 'ouverte' and kind = 'fefo';
  select count(*) into v_buy from tasks where status = 'ouverte' and kind in ('rupture', 'reappro');
  select count(*) into v_wait from tasks where status = 'ouverte' and (action is not null and kind = 'document' or kind = 'equipe');
  v_body := concat_ws(' · ',
    case when v_due_n > 0 then fr_num(v_due) || ' FCFA en retard chez ' || v_due_n || case when v_due_n > 1 then ' clients' else ' client' end end,
    case when v_box = 1 then v_box_t when v_box > 1 then v_box || ' conteneurs à suivre' end,
    case when v_exp > 0 then v_exp || case when v_exp > 1 then ' lots à écouler' else ' lot à écouler' end end,
    case when v_buy > 0 then v_buy || case when v_buy > 1 then ' produits à commander' else ' produit à commander' end end,
    case when v_wait > 0 then v_wait || ' à valider' end);
  if v_body = '' then return null; end if;
  return jsonb_build_object('title', 'Ce qui compte aujourd’hui', 'body', v_body);
end $$;
revoke execute on function public.morning_point() from public, anon, authenticated;
grant execute on function public.morning_point() to service_role;

-- ─── 5b. Sauvegarde ──────────────────────────────────────────────────────────

-- Toutes les tables, sauf les jetons de notification et le journal technique
create or replace function public.backup_snapshot() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r record; v_rows jsonb; v_out jsonb := '{}'::jsonb;
begin
  perform require_role('admin');
  if not is_backend() and not has_role('admin') then raise exception 'Super Admin requis'; end if;
  for r in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
            and c.relname not in ('push_subscriptions', 'telegram_links', 'oury_alarm_delivery', 'app_errors') order by c.relname loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]'') from public.%I t', r.relname) into v_rows;
    v_out := v_out || jsonb_build_object(r.relname, v_rows);
  end loop;
  return jsonb_build_object('app', 'depotek', 'version', 1, 'taken_at', now(), 'tables', v_out,
    'users', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'email', email)), '[]') from auth.users));
end $$;
revoke execute on function public.backup_snapshot() from public, anon;
grant execute on function public.backup_snapshot() to authenticated, service_role;

-- Restauration : à la main, par le propriétaire de la base, jamais depuis l'app
create or replace function public.restore_snapshot(p jsonb, p_replace boolean default false) returns jsonb
language plpgsql set search_path = public as $$
declare r record; v_cols text; v_n bigint; v_done jsonb := '{}'::jsonb;
begin
  if p->>'app' is distinct from 'depotek' then raise exception 'Fichier de sauvegarde non reconnu'; end if;
  if exists (select 1 from stock_movements) and not p_replace then raise exception 'La base contient déjà des opérations'; end if;
  if exists (select 1 from jsonb_to_recordset(p->'users') u(id uuid) where not exists (select 1 from auth.users a where a.id = u.id)) then
    raise exception 'Recréez d''abord les comptes utilisateurs de la sauvegarde'; end if;
  set local session_replication_role = replica;
  for r in select c.oid, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and p->'tables' ? c.relname loop
    execute format('delete from public.%I', r.relname);
    select string_agg(quote_ident(attname), ', ') into v_cols from pg_attribute
     where attrelid = r.oid and attnum > 0 and not attisdropped and attgenerated = '';
    execute format('insert into public.%I (%s) overriding system value select %s from jsonb_populate_recordset(null::public.%I, $1)', r.relname, v_cols, v_cols, r.relname)
      using p->'tables'->r.relname;
    get diagnostics v_n = row_count;
    v_done := v_done || jsonb_build_object(r.relname, v_n);
  end loop;
  set local session_replication_role = origin;
  for r in select c.relname, a.attname, pg_get_serial_sequence('public.' || quote_ident(c.relname), a.attname) as seq
             from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attidentity <> ''
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
    execute format('select setval(%L, coalesce((select max(%I) from public.%I), 0) + 1, false)', r.seq, r.attname, r.relname);
  end loop;
  return v_done;
end $$;
revoke execute on function public.restore_snapshot(jsonb, boolean) from public, anon, authenticated, service_role;

do $$ begin
  if to_regclass('storage.buckets') is null then return; end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('sauvegardes', 'sauvegardes', false, 52428800, array['application/gzip']) on conflict (id) do nothing;
end $$;

-- ─── Démo : un conteneur reçu dans un dépôt de démo part avec elle ───────────
do $$
declare v_src text := pg_get_functiondef('public.demo_purge()'::regprocedure);
begin
  if position('delete from containers' in v_src) = 0 then
    if position('delete from storage_units where depot_id' in v_src) = 0 then raise exception 'demo_purge : version inattendue'; end if;
    execute replace(v_src, 'delete from storage_units where depot_id',
      'update lots set container_id = null where container_id in (select id from containers where depot_id in (select id from depots where demo));
  delete from containers where depot_id in (select id from depots where demo);
  delete from storage_units where depot_id');
  end if;
end $$;

-- Produit choisi, quantité pas encore tapée : l'aperçu répond « Quantité à saisir », au lieu d'une erreur affichée comme une panne de réseau
do $$ declare v text := pg_get_functiondef('public.sale_quote_internal(text,jsonb,text)'::regprocedure); begin
  if position('w || ''Quantité à saisir'';' in v) = 0 then raise exception 'sale_quote : version inattendue'; end if;
  execute replace(v, 'w || ''Quantité à saisir'';', 'array_append(w, ''Quantité à saisir'');');
end $$;
