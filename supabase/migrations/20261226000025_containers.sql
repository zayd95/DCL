-- ═════════════════════════════════════════════════════════════════════════════
-- DEPOTEK — Conteneurs : préparer avant l'arrivée, compter au déchargement,
-- répartir fret / douane / transit pour obtenir le vrai prix de revient.
--   save_container         : fiche « en route » (direction, finance)
--   receive_container      : déchargement, tout ou rien (dépôt)
--   set_container_fees     : frais, avant ou après l'arrivée ; recalculables
-- ═════════════════════════════════════════════════════════════════════════════

create table public.containers (
  id             uuid primary key default gen_random_uuid(),
  number         text not null,
  supplier       text,
  invoice_ref    text not null default '',
  currency       public.currency_code not null default 'USD',
  fx_rate_to_xof numeric(14,6) check (fx_rate_to_xof > 0),
  eta            date,
  status         text not null default 'en_route' check (status in ('en_route', 'recu', 'annule')),
  lines          jsonb not null default '[]'::jsonb,  -- [{sku, product, expected, cost_unit, lot, expiry, received, damaged, rooms}]
  fees           jsonb not null default '{}'::jsonb,  -- {fret: 0, douane: 0, …} en FCFA
  fees_xof       bigint not null default 0 check (fees_xof >= 0),
  depot_id       uuid references public.depots(id),
  received_at    timestamptz,
  received_by    uuid references auth.users(id),
  created_by     uuid references auth.users(id),
  created_at     timestamptz not null default now()
);
create unique index containers_unique on public.containers (number, invoice_ref) where status <> 'annule';
alter table public.containers enable row level security;
create policy containers_read on public.containers for select to authenticated using (public.is_member());
revoke insert, update, delete on public.containers from authenticated, anon;

alter table public.lots add column container_id uuid references public.containers(id);
alter table public.lots add column fees_unit_xof numeric(14,2) not null default 0 check (fees_unit_xof >= 0);
-- Le prix de revient comprend désormais les frais d'approche (0 pour les lots existants : rien ne change)
alter table public.lots alter column cost_unit_xof set expression as (cost_unit * fx_rate_to_xof + fees_unit_xof);
-- Pilotage ajoute lui-même les frais déclarés : on lui donne le prix d'achat seul, sinon ils compteraient deux fois
do $do$
declare d text;
begin
  if to_regprocedure('public.pilot_direct_snapshot()') is null then return; end if;
  d := pg_get_functiondef('public.pilot_direct_snapshot()'::regprocedure);
  if position('''cost'',l.cost_unit_xof' in d) = 0 then raise exception 'pilot_direct_snapshot : version inattendue'; end if;
  execute replace(d, '''cost'',l.cost_unit_xof', '''cost'',l.cost_unit_xof-l.fees_unit_xof');
end $do$;

create or replace function public.save_container(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  v_num text := upper(regexp_replace(coalesce(p->>'number', ''), '[^A-Za-z0-9]', '', 'g'));
  v_cur currency_code := coalesce(nullif(p->>'currency', ''), 'USD')::currency_code;
  v_fx numeric := nullif(p->>'fx', '')::numeric;
  v_lines jsonb := '[]'::jsonb;
  l jsonb;
  v_prod products;
begin
  perform require_role('manager', 'cfo');
  if length(v_num) not between 4 and 20 then raise exception 'Numéro de conteneur invalide'; end if;
  v_fx := case v_cur when 'XOF' then 1 when 'EUR' then 655.957 else v_fx end;
  if v_fx is null then raise exception 'Indiquez le taux USD → FCFA'; end if;
  if jsonb_typeof(p->'lines') is distinct from 'array' or jsonb_array_length(p->'lines') not between 1 and 60 then raise exception 'Ajoutez au moins un produit'; end if;
  for l in select * from jsonb_array_elements(p->'lines') loop
    v_prod := resolve_product(l->>'sku');
    if coalesce((l->>'expected')::numeric, 0) <= 0 then raise exception 'Quantité prévue invalide pour %', v_prod.name; end if;
    if (l->>'cost_unit')::numeric < 0 then raise exception 'Prix invalide pour %', v_prod.name; end if;
    v_lines := v_lines || jsonb_build_object('sku', v_prod.sku, 'product', v_prod.name, 'unit', v_prod.unit_type,
      'expected', (l->>'expected')::numeric, 'cost_unit', nullif(l->>'cost_unit', '')::numeric,
      'lot', nullif(trim(l->>'lot'), ''), 'expiry', nullif(l->>'expiry', ''));
  end loop;
  if v_id is null then
    insert into containers (number, supplier, invoice_ref, currency, fx_rate_to_xof, eta, lines, created_by)
    values (v_num, nullif(trim(p->>'supplier'), ''), coalesce(trim(p->>'invoice_ref'), ''), v_cur, v_fx, nullif(p->>'eta', '')::date, v_lines, auth.uid())
    returning id into v_id;
  else
    update containers set number = v_num, supplier = nullif(trim(p->>'supplier'), ''), invoice_ref = coalesce(trim(p->>'invoice_ref'), ''),
      currency = v_cur, fx_rate_to_xof = v_fx, eta = nullif(p->>'eta', '')::date, lines = v_lines
     where id = v_id and status = 'en_route';
    if not found then raise exception 'Ce conteneur est déjà reçu'; end if;
  end if;
  return v_id;
exception when unique_violation then raise exception 'Le conteneur % existe déjà pour cette facture', v_num;
end $$;

-- Répartition au poids ; à défaut de poids, à la valeur ; à défaut, à la quantité. Recalcule tout à chaque appel.
create or replace function public.allocate_container_fees(p_id uuid) returns void
language sql security definer set search_path = public as $$
  with base as (
    select l.id, l.original_qty q, l.original_qty * p.unit_weight_kg w, l.original_qty * l.cost_unit * l.fx_rate_to_xof v
      from lots l join products p on p.id = l.product_id where l.container_id = p_id
  ), keyed as (
    select id, q, case when bool_and(w > 0) over () then w when bool_and(v > 0) over () then v else q end k from base
  )
  update lots set fees_unit_xof = round(c.fees_xof * k.k / nullif((select sum(k) from keyed), 0) / k.q, 2)
    from keyed k, containers c where lots.id = k.id and c.id = p_id;
$$;

create or replace function public.set_container_fees(p_id uuid, p_fees jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_total bigint;
begin
  perform require_role('manager', 'cfo');
  if exists (select 1 from jsonb_each_text(p_fees) where value !~ '^\d{1,11}$') then raise exception 'Montant de frais invalide'; end if;
  select coalesce(sum(value::bigint), 0) into v_total from jsonb_each_text(p_fees);
  update containers set fees = p_fees, fees_xof = v_total where id = p_id and status <> 'annule';
  if not found then raise exception 'Conteneur introuvable'; end if;
  perform allocate_container_fees(p_id);
  return v_total;
end $$;

create or replace function public.receive_container(p_id uuid, p_depot text, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c containers;
  v_depot depots;
  l jsonb; r jsonb; plan jsonb;
  v_out jsonb := '[]'::jsonb;
  v_prod products;
  v_rec numeric; v_dam numeric; v_good numeric; v_placed numeric;
  v_lot text; v_sub text; n integer;
begin
  perform require_role('magasinier', 'manager');
  select * into c from containers where id = p_id for update;
  if not found then raise exception 'Conteneur introuvable'; end if;
  if c.status <> 'en_route' then raise exception 'Le conteneur % est déjà reçu', c.number; end if;
  v_depot := resolve_depot(p_depot);
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) <> jsonb_array_length(c.lines) then
    raise exception 'La fiche a changé. Rouvrez le conteneur.';
  end if;
  for i in 0 .. jsonb_array_length(c.lines) - 1 loop
    plan := c.lines->i; l := p_lines->i;
    if l->>'sku' is distinct from plan->>'sku' then raise exception 'La fiche a changé. Rouvrez le conteneur.'; end if;
    v_prod := resolve_product(plan->>'sku');
    v_rec := coalesce((l->>'received')::numeric, -1); v_dam := coalesce((l->>'damaged')::numeric, 0);
    if v_rec < 0 or v_dam < 0 or v_dam > v_rec then raise exception 'Comptage invalide pour %', v_prod.name; end if;
    v_good := v_rec - v_dam;
    v_lot := coalesce(nullif(trim(l->>'lot'), ''), c.number || '-' || (i + 1));
    if v_good > 0 then
      select coalesce(sum((x->>'qty')::numeric), 0) into v_placed from jsonb_array_elements(coalesce(l->'rooms', '[]')) x;
      if v_placed <> v_good then raise exception '% : % cartons à ranger, % placés en chambre', v_prod.name, v_good, v_placed; end if;
      -- Le stock suit une chambre par lot : chaque chambre supplémentaire reçoit son sous-lot (B1, B1/2…)
      n := 0;
      for r in select * from jsonb_array_elements(l->'rooms') loop
        n := n + 1;
        v_sub := v_lot || case when n > 1 then '/' || n else '' end;
        if exists (select 1 from lots where product_id = v_prod.id and lot_number = v_sub) then
          raise exception 'Le lot % existe déjà pour %', v_sub, v_prod.name;
        end if;
        perform receive_lot(p_product => v_prod.sku, p_qty => (r->>'qty')::numeric, p_lot_number => v_sub, p_depot => v_depot.code,
          p_expiry_date => nullif(l->>'expiry', '')::date, p_cost_unit => (plan->>'cost_unit')::numeric, p_cost_currency => c.currency,
          p_fx_rate_to_xof => c.fx_rate_to_xof, p_supplier => c.supplier, p_container_no => c.number,
          p_invoice_ref => nullif(c.invoice_ref, ''), p_storage_unit => r->>'room');
        update lots set container_id = c.id where product_id = v_prod.id and lot_number = v_sub;
      end loop;
    end if;
    v_out := v_out || (plan || jsonb_build_object('lot', v_lot, 'expiry', nullif(l->>'expiry', ''), 'received', v_rec, 'damaged', v_dam, 'rooms', coalesce(l->'rooms', '[]')));
  end loop;
  update containers set status = 'recu', lines = v_out, depot_id = v_depot.id, received_at = now(), received_by = auth.uid() where id = c.id;
  perform allocate_container_fees(c.id);
  return jsonb_build_object('number', c.number, 'lines', v_out);
end $$;

revoke execute on function public.allocate_container_fees(uuid) from public, anon, authenticated;
revoke execute on function public.save_container(jsonb), public.set_container_fees(uuid, jsonb), public.receive_container(uuid, text, jsonb) from public, anon;
grant execute on function public.save_container(jsonb), public.set_container_fees(uuid, jsonb), public.receive_container(uuid, text, jsonb) to authenticated;
