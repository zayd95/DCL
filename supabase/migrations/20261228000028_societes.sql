-- Plusieurs sociétés facturent dans la même application : chacune a son logo, ses coordonnées et sa série de numéros.
-- Une facture garde pour toujours la société qui l'a émise, avec le logo et les coordonnées de ce jour-là.

create function public.company_ready(p jsonb) returns boolean language sql immutable set search_path = public as $$
  select coalesce(trim(p->>'company_name'), '') <> '' and coalesce(trim(p->>'company_address'), '') <> ''
     and coalesce(trim(p->>'company_ninea'), '') <> '' and coalesce(trim(p->>'company_rccm'), '') <> ''
$$;

create table public.companies (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[A-Z][A-Z0-9]{1,9}$' and code not in ('FAC', 'STO', 'DEMO')),
  profile    jsonb not null default '{}',   -- mêmes clés que les réglages : company_name, company_logo, invoice_color…
  name       text generated always as (trim(coalesce(profile->>'company_name', ''))) stored,
  ready      boolean generated always as (public.company_ready(profile)) stored,   -- assez pour une facture complète
  is_default boolean not null default false,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (active or not is_default)
);
create unique index companies_one_default on public.companies (is_default) where is_default;
comment on table public.companies is 'Sociétés qui facturent. Celle par défaut garde les séries FAC- et STO- ; les autres ont leur nom court : BOXUS-2026-00001.';

-- Le papier à en-tête tel qu'il était : jamais modifié, partagé par les factures émises entre deux changements
create table public.company_versions (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  profile    jsonb not null,
  created_at timestamptz not null default now()
);
create unique index company_versions_same on public.company_versions (company_id, md5(profile::text));

create table public.company_counters (
  company_id uuid not null references public.companies(id),
  year       integer not null,
  last       integer not null,
  primary key (company_id, year)
);

alter table public.companies enable row level security;
alter table public.company_versions enable row level security;
alter table public.company_counters enable row level security;
create policy companies_read on public.companies for select to authenticated using (public.is_member());
create policy company_versions_read on public.company_versions for select to authenticated using (public.is_member());
revoke all on public.companies, public.company_versions, public.company_counters from public, anon, authenticated;
grant select on public.companies, public.company_versions to authenticated;
grant all on public.companies, public.company_versions, public.company_counters to service_role;

alter table public.invoices add column company text, add column company_version_id uuid references public.company_versions(id);
alter table public.storage_contracts add column company_id uuid references public.companies(id);
comment on column public.invoices.company is 'Nom court de la société qui a émis la facture';

-- ─── Règles ──────────────────────────────────────────────────────────────────

/* La société demandée par son nom court ou sa raison sociale ; rien : celle par défaut */
create function public.resolve_company(p text) returns public.companies
language plpgsql stable security definer set search_path = public as $$
declare c companies;
begin
  if coalesce(trim(p), '') = '' then
    select * into c from companies where is_default;
    return c;
  end if;
  select * into c from companies where active and (code = upper(trim(p)) or lower(name) = lower(trim(p))) order by code = upper(trim(p)) desc limit 1;
  if not found then raise exception 'Société introuvable : « % »', trim(p); end if;
  if not c.is_default and not c.ready then
    raise exception 'Le profil de % est incomplet : ajoutez sa raison sociale, son adresse, son NINEA et son RCCM dans Réglages › Entreprise et factures.', c.code;
  end if;
  return c;
end $$;

/* Société de l'opération en cours : posée par la vente, la sortie ou la location, valable jusqu'à la fin de la transaction */
create function public.use_company(p text) returns void language sql security definer set search_path = public as $$
  select set_config('depotek.company', coalesce((resolve_company(p)).id::text, ''), true)
$$;
create function public.current_company() returns public.companies language sql stable security definer set search_path = public as $$
  select c.* from companies c
   where c.id = coalesce(nullif(current_setting('depotek.company', true), '')::uuid, (select id from companies where is_default))
$$;
create function public.company_version(p_company uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; v_profile jsonb;
begin
  select profile into v_profile from companies where id = p_company;
  if not found then return null; end if;
  insert into company_versions (company_id, profile) values (p_company, v_profile) on conflict do nothing;
  select id into v from company_versions where company_id = p_company and md5(profile::text) = md5(v_profile::text);
  return v;
end $$;

create or replace function public.next_invoice_number(p_kind public.invoice_kind default 'vente')
returns text language plpgsql security definer set search_path = public as $$
declare
  v_year integer := extract(year from current_date)::integer;
  v_n    integer;
  c      companies := current_company();
begin
  if c.id is not null and not c.is_default then
    insert into company_counters (company_id, year, last) values (c.id, v_year, 1)
    on conflict (company_id, year) do update set last = company_counters.last + 1 returning last into v_n;
    return c.code || '-' || v_year || '-' || lpad(v_n::text, 5, '0');
  end if;
  insert into invoice_counters (year, kind, last) values (v_year, p_kind, 1)
  on conflict (year, kind) do update set last = invoice_counters.last + 1
  returning last into v_n;
  return case p_kind when 'stockage' then 'STO-' else 'FAC-' end || v_year || '-' || lpad(v_n::text, 5, '0');
end $$;

create function public.tg_invoice_company() returns trigger language plpgsql security definer set search_path = public as $$
declare c companies;
begin
  if tg_op = 'UPDATE' then
    -- Seul l'enregistrement d'un profil complété peut toucher à l'en-tête d'une facture
    if (new.company, new.company_version_id) is distinct from (old.company, old.company_version_id)
       and coalesce(current_setting('depotek.company_save', true), '') <> 'on' then
      raise exception 'La société d''une facture ne change pas';
    end if;
    return new;
  end if;
  -- Une facture remise depuis une sauvegarde arrive avec sa société
  if new.company_version_id is not null then return new; end if;
  c := current_company();
  new.company := c.code; new.company_version_id := company_version(c.id);
  return new;
end $$;
create trigger invoices_company before insert or update of company, company_version_id on public.invoices
  for each row execute function public.tg_invoice_company();

create function public.tg_contract_company() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.company_id := coalesce(new.company_id, (current_company()).id);
  return new;
end $$;
create trigger storage_contracts_company before insert on public.storage_contracts for each row execute function public.tg_contract_company();

-- ─── Enregistrer un profil ───────────────────────────────────────────────────

create function public.check_company_setting(p_key text, v text) returns void language plpgsql immutable set search_path = public as $$
begin
  if p_key not in ('company_name', 'company_address', 'company_phone', 'company_email', 'company_ninea', 'company_rccm', 'company_capital',
                   'company_payment', 'company_logo', 'invoice_footer', 'invoice_template', 'invoice_color') then
    raise exception 'Réglage non modifiable : %', p_key;
  end if;
  if p_key = 'company_logo' and v <> '' and (length(v) > 200000 or v !~ '^[0-9]{1,4}\|[0-9]{1,4}\|data:image/jpeg;base64,[A-Za-z0-9+/]+=*$') then
    raise exception 'Logo refusé : image trop lourde ou illisible';
  end if;
  if p_key = 'invoice_template' and v not in ('', 'classique', 'moderne', 'sobre', 'ticket') then raise exception 'Modèle de facture inconnu'; end if;
  if p_key = 'invoice_color' and v !~ '^(#[0-9a-fA-F]{6}(,#[0-9a-fA-F]{6})?)?$' then raise exception 'Couleur inconnue'; end if;
  if p_key <> 'company_logo' and length(v) > 400 then raise exception 'Texte trop long (400 caractères au plus)'; end if;
end $$;

/* Crée ou modifie une société. Seules les clés envoyées changent. Les factures déjà faites gardent leur en-tête ;
   seul ce qui leur manquait (logo, adresse, téléphone, NINEA, RCCM) s'y ajoute le jour où on le remplit. */
create function public.save_company(p_id uuid, p_code text, p_profile jsonb, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare c companies; v_code text := upper(trim(coalesce(p_code, ''))); v_profile jsonb := '{}'; k text; v text; x record; v_new jsonb; v_version uuid;
begin
  perform require_role('admin');
  for k, v in select key, trim(coalesce(value, '')) from jsonb_each_text(coalesce(p_profile, '{}')) loop
    perform check_company_setting(k, v);
    v_profile := v_profile || jsonb_build_object(k, v);
  end loop;
  if p_id is not null then
    select * into c from companies where id = p_id for update;
    if not found then raise exception 'Société introuvable'; end if;
    if v_code = '' then v_code := c.code; end if;
  end if;
  if v_code !~ '^[A-Z][A-Z0-9]{1,9}$' or v_code in ('FAC', 'STO', 'DEMO') then
    raise exception 'Nom court : 2 à 10 lettres ou chiffres, sans espace, par exemple BOXUS';
  end if;
  if exists (select 1 from companies where code = v_code and id is distinct from p_id) then raise exception '% existe déjà', v_code; end if;
  if p_id is not null and v_code <> c.code and not c.is_default and exists (select 1 from company_counters where company_id = c.id) then
    raise exception 'Le nom court % est déjà sur des factures : il ne change plus', c.code;
  end if;
  if coalesce(trim((coalesce(c.profile, '{}') || v_profile)->>'company_name'), '') = '' then raise exception 'Raison sociale requise'; end if;
  if c.is_default and not p_active then raise exception 'La société par défaut ne se retire pas'; end if;

  if p_id is null then
    insert into companies (code, profile, is_default) values (v_code, v_profile, not exists (select 1 from companies where is_default)) returning * into c;
  else
    update companies set code = v_code, profile = profile || v_profile, active = p_active, updated_at = now() where id = p_id returning * into c;
  end if;

  -- Le reste de l'application (conversation, moteur, relances) lit la société par défaut dans les réglages
  if c.is_default then
    insert into app_settings (key, value, updated_at) select key, value, now() from jsonb_each_text(v_profile)
    on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;

  perform set_config('depotek.company_save', 'on', true);
  for x in select id, profile from company_versions where company_id = c.id loop
    select x.profile || coalesce(jsonb_object_agg(n, c.profile->n), '{}') into v_new
      from unnest(array['company_logo', 'invoice_color', 'company_address', 'company_phone', 'company_ninea', 'company_rccm']) n
     where coalesce(x.profile->>n, '') = '' and coalesce(c.profile->>n, '') <> '';
    continue when v_new = x.profile;
    insert into company_versions (company_id, profile) values (c.id, v_new) on conflict do nothing;
    select id into v_version from company_versions where company_id = c.id and md5(profile::text) = md5(v_new::text);
    update invoices set company_version_id = v_version where company_version_id = x.id;
  end loop;
  update invoices i set company = c.code from company_versions w where w.id = i.company_version_id and w.company_id = c.id and i.company is distinct from c.code;
  perform set_config('depotek.company_save', '', true);
  return c.id;
end $$;

-- L'application déjà ouverte sur un téléphone enregistre encore réglage par réglage
create or replace function public.set_setting(p_key text, p_value text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_role('admin');
  perform check_company_setting(p_key, trim(coalesce(p_value, '')));
  perform save_company((select id from companies where is_default), null, jsonb_build_object(p_key, p_value));
end $$;

-- ─── Vendre, sortir, louer au nom d'une société ──────────────────────────────

drop function public.create_sale(text, jsonb, text, integer, boolean, text);
create function public.create_sale(
  p_client text, p_lines jsonb, p_depot text default null, p_due_days integer default null,
  p_force boolean default false, p_notes text default null, p_company text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform use_company(p_company);
  return create_sale_internal(p_client, p_lines, p_depot, p_due_days, p_force, p_notes);
exception when raise_exception then
  if sees_costs() or staff_sale_error(sqlerrm) = sqlerrm then raise; end if;
  raise exception '%', staff_sale_error(sqlerrm);
end $$;

drop function public.dispatch_fefo(text, numeric, text, text, bigint, integer, boolean, boolean, text);
create function public.dispatch_fefo(
  p_product text, p_qty numeric, p_client text, p_depot text default null,
  p_unit_price_xof bigint default null, p_due_days integer default null,
  p_create_invoice boolean default true, p_force boolean default false, p_notes text default null, p_company text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform use_company(p_company);
  return dispatch_fefo_internal(p_product, p_qty, p_client, p_depot, p_unit_price_xof, p_due_days, p_create_invoice, p_force, p_notes);
exception when raise_exception then
  if sees_costs() or staff_sale_error(sqlerrm) = sqlerrm then raise; end if;
  raise exception '%', staff_sale_error(sqlerrm);
end $$;

alter function public.rent_room(text, text, text, bigint, date, date, boolean, bigint, text, text) rename to rent_room_internal;
create function public.rent_room(
  p_client text, p_room text, p_billing text, p_price_xof bigint,
  p_start date default current_date, p_end date default null,
  p_electricity_by_tenant boolean default true, p_deposit_xof bigint default 0,
  p_depot text default null, p_notes text default null, p_company text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform use_company(p_company);
  return rent_room_internal(p_client, p_room, p_billing, p_price_xof, p_start, p_end, p_electricity_by_tenant, p_deposit_xof, p_depot, p_notes);
end $$;

-- Le loyer de chaque mois part au nom de la société du contrat
do $$
declare v text := pg_get_functiondef('public.bill_storage(date)'::regprocedure); a text := 'if (select demo from clients where id = c.client_id) then v_number :=';
begin
  if position(a in v) = 0 then raise exception 'bill_storage : version inattendue'; end if;
  execute replace(v, a, 'perform set_config(''depotek.company'', coalesce(c.company_id::text, ''''), true);
    ' || a);
end $$;

-- ─── Relances : au nom de la société à qui le client doit ────────────────────

create function public.client_firms(p_client uuid) returns text language sql stable security invoker set search_path = public as $$
  select string_agg(nom, ' et ' order by nom) from (
    select distinct nullif(trim(v.profile->>'company_name'), '') nom from invoices i join company_versions v on v.id = i.company_version_id
     where i.client_id = p_client and i.status in ('emise', 'partielle') and i.total_xof > i.paid_xof) x
$$;
do $$
declare v text := pg_get_functiondef('public.engine_findings()'::regprocedure); a text := '|| v_firm ||';
begin
  if position(a in v) = 0 then raise exception 'engine_findings : version inattendue'; end if;
  execute replace(v, a, '|| coalesce(client_firms(b.client_id), v_firm) ||');
end $$;

-- ─── Reprise : la société d'aujourd'hui, et toutes les factures déjà faites ──

insert into public.companies (code, profile, is_default)
select coalesce(case when n ~* '^oury diallo' then 'ODS' end, nullif(substring(upper(regexp_replace(split_part(n, ' ', 1), '[^A-Za-z0-9]', '', 'g')) from '^[A-Z][A-Z0-9]{1,9}'), ''), 'SOCIETE'), p, true
  from (select coalesce((select value from app_settings where key = 'company_name'), '') n,
               coalesce((select jsonb_object_agg(key, trim(value)) from app_settings where key ~ '^(company|invoice)_'), '{}') p) x;

select set_config('depotek.company_save', 'on', false);
update public.invoices set company = (select code from public.companies where is_default),
       company_version_id = public.company_version((select id from public.companies where is_default));
select set_config('depotek.company_save', '', false);
update public.storage_contracts set company_id = (select id from public.companies where is_default);

revoke all on function public.company_ready(jsonb), public.resolve_company(text), public.use_company(text), public.current_company(), public.company_version(uuid),
  public.tg_invoice_company(), public.tg_contract_company(), public.check_company_setting(text, text),
  public.rent_room_internal(text, text, text, bigint, date, date, boolean, bigint, text, text) from public, anon, authenticated;
revoke all on function public.save_company(uuid, text, jsonb, boolean), public.client_firms(uuid),
  public.create_sale(text, jsonb, text, integer, boolean, text, text),
  public.dispatch_fefo(text, numeric, text, text, bigint, integer, boolean, boolean, text, text),
  public.rent_room(text, text, text, bigint, date, date, boolean, bigint, text, text, text) from public, anon;
grant execute on function public.save_company(uuid, text, jsonb, boolean), public.client_firms(uuid),
  public.create_sale(text, jsonb, text, integer, boolean, text, text),
  public.dispatch_fefo(text, numeric, text, text, bigint, integer, boolean, boolean, text, text),
  public.rent_room(text, text, text, bigint, date, date, boolean, bigint, text, text, text) to authenticated;
