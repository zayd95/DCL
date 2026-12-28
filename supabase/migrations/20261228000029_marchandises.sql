-- Des sociétés séparées dans une seule application : la marchandise appartient à une société dès la réception,
-- la vente, la facture, la dette, le paiement et la caisse la suivent. Une même chambre peut servir à plusieurs.
-- Chacun ne voit que les sociétés où il travaille ; c'est la base qui le garantit, pas les écrans.

-- ─── 1. Qui voit quoi ────────────────────────────────────────────────────────

create table public.company_members (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  company_id uuid not null references public.companies(id),
  primary key (user_id, company_id)
);
alter table public.company_members enable row level security;
create policy company_members_read on public.company_members for select to authenticated using (user_id = auth.uid() or public.has_role('admin'));
revoke all on public.company_members from public, anon, authenticated;
grant select on public.company_members to authenticated;
grant all on public.company_members to service_role;
comment on table public.company_members is 'Sociétés de chaque personne. Un Super Admin les a toutes, sans ligne ici ; tant qu''il n''y a qu''une société, tout le monde y travaille.';

/* Le moteur travaille pour toutes les sociétés, même quand c'est une personne qui le réveille */
create or replace function public.is_backend() returns boolean language sql stable set search_path = public as $$
  select coalesce(current_setting('depotek.system', true), '') = 'on'
      or (auth.uid() is null and coalesce(auth.role(), '') not in ('authenticated', 'anon'))
$$;
/* Telegram agit au nom d'une personne avec la clé du serveur */
create function public.acting_user() returns uuid language sql stable set search_path = public as $$
  select case when coalesce(current_setting('depotek.system', true), '') = 'on' then null
              else coalesce(auth.uid(), nullif(current_setting('depotek.as_user', true), '')::uuid) end
$$;
create function public.user_companies(p_user uuid) returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(case when p.role = 'admin' or (select count(*) from companies) = 1 then (select array_agg(id) from companies)
                       else (select array_agg(m.company_id) from company_members m where m.user_id = p.id) end, '{}')
    from (select id, role from profiles where id = p_user and active) p
$$;
create function public.my_companies() returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(case when acting_user() is not null then user_companies(acting_user())
                       when is_backend() then (select array_agg(id) from companies) end, '{}')
$$;
create function public.all_access() returns boolean language sql stable security definer set search_path = public as $$
  select case when acting_user() is null then is_backend() else exists (select 1 from profiles where id = acting_user() and active and role = 'admin') end
$$;
/* Ce que la personne regarde : ses sociétés, ou une seule quand l'opération en cours ou l'écran ouvert en désigne une */
create function public.visible_companies() returns uuid[] language plpgsql stable security definer set search_path = public as $$
declare v uuid[] := my_companies(); s text := nullif(current_setting('depotek.view', true), ''); h text; c uuid;
begin
  if s is not null then return case when s::uuid = any(v) then array[s::uuid] else '{}'::uuid[] end; end if;
  h := nullif(current_setting('request.headers', true), '')::json->>'x-societe';
  if h is not null then
    select id into c from companies where code = upper(h) and id = any(v);
    if found then return array[c]; end if;
  end if;
  return v;
end $$;
create function public.sees(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p = any(visible_companies()), false)
$$;
grant execute on function public.visible_companies(), public.my_companies(), public.all_access(), public.sees(uuid), public.acting_user() to authenticated;
revoke all on function public.user_companies(uuid) from public, anon, authenticated;

create function public.set_member_companies(p_user uuid, p_codes text[]) returns text[] language plpgsql security definer set search_path = public as $$
declare v_codes text[];
begin
  perform require_role('admin');
  if not exists (select 1 from profiles where id = p_user) then raise exception 'Utilisateur introuvable'; end if;
  if exists (select 1 from unnest(p_codes) x where not exists (select 1 from companies where code = x)) then raise exception 'Société introuvable'; end if;
  delete from company_members where user_id = p_user;
  insert into company_members select p_user, id from companies where code = any(p_codes);
  select coalesce(array_agg(c.code order by c.code), '{}') into v_codes from company_members m join companies c on c.id = m.company_id where m.user_id = p_user;
  return v_codes;
end $$;

-- ─── 2. À quelle société appartient chaque chose ─────────────────────────────

alter table public.lots              add column company_id uuid references public.companies(id);
alter table public.containers        add column company_id uuid references public.companies(id);
alter table public.invoices          add column company_id uuid references public.companies(id), add column to_company_id uuid references public.companies(id);
alter table public.storage_contracts add column company_id uuid references public.companies(id);
alter table public.cash_closings     add column company_id uuid references public.companies(id);
alter table public.rep_accounts      add column company_id uuid references public.companies(id);
alter table public.tasks             add column company_id uuid references public.companies(id);
alter table public.alerts            add column company_id uuid references public.companies(id);
alter table public.documents         add column company_id uuid references public.companies(id);
alter table public.purchase_orders   add column company_id uuid references public.companies(id);
alter table public.collection_notes  add column company_id uuid references public.companies(id);
alter table public.clients  add column company_ids uuid[] not null default '{}', add column company_id uuid unique references public.companies(id), add column created_by uuid default auth.uid();
alter table public.products add column company_ids uuid[] not null default '{}', add column created_by uuid default auth.uid();
comment on column public.lots.company_id is 'Propriétaire de la marchandise, choisi à la réception. Jamais déduit du produit ni de l''entrepôt.';
comment on column public.invoices.to_company_id is 'Vente entre deux de nos sociétés : la société qui achète';
comment on column public.clients.company_id is 'Ce client est l''une de nos sociétés';
comment on column public.clients.company_ids is 'Sociétés qui connaissent ce client';

-- Tout ce qui existe déjà est à la société d'origine
do $$
declare d uuid := (select id from companies where is_default); t text;
begin
  foreach t in array array['lots', 'containers', 'invoices', 'storage_contracts', 'cash_closings', 'rep_accounts'] loop
    execute format('update public.%I set company_id = $1', t) using d;
    execute format('alter table public.%I alter column company_id set not null', t);
    execute format('create index on public.%I (company_id)', t);
  end loop;
  foreach t in array array['documents', 'purchase_orders', 'collection_notes'] loop execute format('update public.%I set company_id = $1', t) using d; end loop;
  update tasks  set company_id = d where kind not in ('chambre', 'technique', 'equipe');
  update alerts set company_id = d where kind <> 'briefing';
  update clients set company_ids = array[d]; update products set company_ids = array[d];
end $$;
alter table public.cash_closings drop constraint cash_closings_pkey, add primary key (company_id, day);

/* D'où vient un lot acheté à une autre de nos sociétés. Le coût d'origine sert au total du groupe et reste invisible de l'équipe. */
create table public.lot_origins (
  lot_id         uuid primary key references public.lots(id) on delete cascade,
  from_lot_id    uuid references public.lots(id) on delete set null,
  invoice_id     uuid not null references public.invoices(id) on delete cascade,
  company_id     uuid not null references public.companies(id),
  group_cost_xof numeric
);
alter table public.lot_origins enable row level security;
revoke all on public.lot_origins from public, anon, authenticated;
grant all on public.lot_origins to service_role;

grant select (company_id) on public.lots to authenticated;
grant select (company_id, company_ids) on public.clients to authenticated;

-- ─── 3. Tables filtrées, pour les fonctions qui passent au-dessus des droits de ligne ──

create view public.vu_lots              as select * from public.lots              where company_id = any ((select public.visible_companies())::uuid[]);
create view public.vu_containers        as select * from public.containers        where company_id = any ((select public.visible_companies())::uuid[]);
create view public.vu_invoices          as select * from public.invoices          where company_id = any ((select public.visible_companies())::uuid[]);
create view public.vu_storage_contracts as select * from public.storage_contracts where company_id = any ((select public.visible_companies())::uuid[]);
create view public.vu_cash_closings     as select * from public.cash_closings     where company_id = any ((select public.visible_companies())::uuid[]);
create view public.vu_rep_accounts      as select * from public.rep_accounts      where company_id = any ((select public.visible_companies())::uuid[]);
create view public.vu_rep_events        as select * from public.rep_events  e where exists (select 1 from public.vu_rep_accounts a where a.id = e.account);
create view public.vu_rep_entries       as select * from public.rep_entries e where exists (select 1 from public.vu_rep_accounts a where a.id = e.account);
create view public.vu_invoice_lines     as select * from public.invoice_lines   x where exists (select 1 from public.vu_invoices i where i.id = x.invoice_id);
create view public.vu_payments          as select * from public.payments        x where exists (select 1 from public.vu_invoices i where i.id = x.invoice_id);
create view public.vu_stock_balances    as select * from public.stock_balances  x where exists (select 1 from public.vu_lots l where l.id = x.lot_id);
create view public.vu_stock_movements   as select * from public.stock_movements x where exists (select 1 from public.vu_lots l where l.id = x.lot_id);
create view public.vu_alerts            as select * from public.alerts          where company_id = any ((select public.visible_companies())::uuid[]) or (company_id is null and (select public.all_access()));
create view public.vu_tasks             as select * from public.tasks           where company_id = any ((select public.visible_companies())::uuid[]) or (company_id is null and (select public.all_access()));
create view public.vu_collection_notes  as select * from public.collection_notes where company_id = any ((select public.visible_companies())::uuid[]) or (company_id is null and (select public.all_access()));
-- Un nom se cherche dans toutes les sociétés de la personne, même quand l'opération en concerne une seule
create view public.vu_clients  as select * from public.clients  where company_ids && (select public.my_companies())::uuid[] or (company_ids = '{}' and (created_by = (select public.acting_user()) or (select public.all_access())));
create view public.vu_products as select * from public.products where company_ids && (select public.my_companies())::uuid[] or company_ids = '{}';
do $$ declare r record; begin
  for r in select viewname from pg_views where schemaname = 'public' and viewname like 'vu\_%' loop execute format('revoke all on public.%I from public, anon, authenticated', r.viewname); end loop;
end $$;

do $$
declare f text; v text; w text;
begin
  foreach f in array array['adjust_stock(text,text,numeric,text,text,boolean)', 'cancel_payment(uuid,text)', 'cancel_sale(uuid,text)', 'cash_receipts(date)',
    'create_sale_internal(text,jsonb,text,integer,boolean,text)', 'daily_briefing(date)', 'direction_receipts(date,date)',
    'dispatch_fefo_internal(text,numeric,text,text,bigint,integer,boolean,boolean,text)', 'engine_findings()', 'engine_scan_data()', 'engine_scan_promises()',
    'morning_point()', 'move_lot(text,text,text,text)', 'operations_day(date,integer)', 'pilot_direct_snapshot()', 'pilot_snapshot()', 'receive_container(uuid,text,jsonb)',
    'record_client_payment(text,bigint,payment_method,text)', 'record_payment(text,bigint,payment_method,text)', 'rep_post(jsonb)', 'rep_snapshot()',
    'review_lot(uuid,bigint,text,text,numeric,bigint,text)', 'sale_quote_internal(text,jsonb,text)', 'sales_summary(date,date)', 'storage_pallets(text,integer,text)',
    'transfer_stock(text,numeric,text,text,text)', 'update_lot_info(text,text,date,numeric,currency_code,numeric)'] loop
    v := pg_get_functiondef(('public.' || f)::regprocedure);
    w := regexp_replace(v, '(?<!delete )\m(from|join)(\s+)(?:public\.)?(lots|containers|invoices|storage_contracts|cash_closings|rep_accounts|rep_events|rep_entries|invoice_lines|payments|stock_balances|stock_movements|alerts|tasks|collection_notes)\M', '\1\2vu_\3', 'gi');
    -- Une vue n'a pas de clé : le regroupement cite les colonnes lues
    w := replace(replace(w, 'group by i.id, c.name', 'group by i.id, i.number, i.created_at, i.created_by, i.total_xof, i.to_company_id, c.name'),
      'group by i.id,c.name,il.lot_id', 'group by i.id,i.number,i.total_xof,i.paid_xof,i.due_date,i.issue_date,i.client_id,c.name,il.lot_id');
    execute w;
  end loop;
  foreach f in array array['resolve_client(text)', 'resolve_product(text)'] loop
    v := pg_get_functiondef(('public.' || f)::regprocedure);
    execute regexp_replace(v, '\mfrom (clients|products)\M', 'from vu_\1', 'g');
  end loop;
end $$;

/* Retouche une fonction existante ; s'arrête si le texte attendu n'y est plus */
create function public.patch_fn(p_fn text, variadic p text[]) returns void language plpgsql set search_path = public as $$
declare v text := pg_get_functiondef(('public.' || p_fn)::regprocedure); i integer;
begin
  for i in 1 .. array_length(p, 1) by 2 loop
    if position(p[i] in v) = 0 then raise exception '% : version inattendue (%)', p_fn, left(p[i], 60); end if;
    v := replace(v, p[i], p[i + 1]);
  end loop;
  execute v;
end $$;
revoke all on function public.patch_fn(text, text[]) from public, anon, authenticated;

/* Le bois et le matériel n'ont pas de date limite : rien à saisir, aucune alerte */
create function public.never_expires(p_category text) returns boolean language sql immutable as $$ select coalesce(lower(p_category) in ('bois', 'matériel'), false) $$;
select patch_fn('engine_scan_data()', 'where l.expiry_date is null and', 'where l.expiry_date is null and not never_expires(p.category) and');

-- ─── 4. Règles tenues par la base ────────────────────────────────────────────

/* La société d'une réception, d'un conteneur, d'une location ou d'une caisse : dite par la personne. Une seule société : c'est elle. */
create function public.goods_company(p text, p_for text default 'cette marchandise') returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v uuid[] := my_companies(); c uuid;
begin
  if coalesce(trim(p), '') <> '' then
    select id into c from companies where active and id = any(v) and (code = upper(trim(p)) or lower(name) = lower(trim(p))) order by code = upper(trim(p)) desc limit 1;
    if not found then raise exception 'Société introuvable : « % »', trim(p); end if;
    return c;
  end if;
  if nullif(current_setting('depotek.view', true), '') is not null then return current_setting('depotek.view', true)::uuid; end if;
  if (select count(*) from companies where active and id = any(v)) = 1 then return (select id from companies where active and id = any(v)); end if;
  -- Un travail du serveur, sans personne derrière : la société d'origine
  if acting_user() is null then return (select id from companies where is_default); end if;
  raise exception 'À quelle société appartient % ? Choisissez-la avant d''enregistrer.', p_for;
end $$;
create function public.company_code(p uuid) returns text language sql stable security definer set search_path = public as $$ select code from companies where id = p $$;

create function public.tg_company_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare v uuid; w uuid;
begin
  if tg_op = 'INSERT' and tg_table_name in ('lots', 'containers', 'storage_contracts', 'cash_closings', 'rep_accounts') then
    if new.company_id is null then
      if tg_table_name = 'lots' and exists (select 1 from products where id = (to_jsonb(new)->>'product_id')::uuid and demo) then
        new.company_id := (select id from companies where is_default);
      else new.company_id := goods_company(null); end if;
    end if;
  end if;
  if tg_table_name in ('stock_movements', 'invoice_lines', 'payments') then
    v := case tg_table_name when 'stock_movements' then (select company_id from lots where id = (to_jsonb(coalesce(new, old))->>'lot_id')::uuid)
                            else (select company_id from invoices where id = (to_jsonb(coalesce(new, old))->>'invoice_id')::uuid) end;
    if tg_table_name = 'invoice_lines' and tg_op = 'INSERT' and to_jsonb(new)->>'lot_id' is not null then
      select company_id into w from lots where id = (to_jsonb(new)->>'lot_id')::uuid;
      if w is distinct from v then raise exception 'Une facture ne sort que la marchandise de sa société'; end if;
    end if;
  else v := (to_jsonb(coalesce(new, old))->>'company_id')::uuid; end if;
  if acting_user() is not null and not coalesce(v = any(my_companies()), false) then
    raise exception 'Vous n''avez pas accès à cette société' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
do $$ declare t text; begin
  foreach t in array array['lots', 'containers', 'storage_contracts', 'cash_closings', 'rep_accounts', 'stock_movements', 'invoice_lines'] loop
    execute format('create trigger a_company_guard before insert or update or delete on public.%I for each row execute function public.tg_company_guard()', t);
  end loop;
  create trigger a_company_guard before insert or delete on public.payments for each row execute function public.tg_company_guard();
end $$;

/* La facture prend la société de l'opération, son en-tête du jour et, entre deux de nos sociétés, celle qui achète */
create or replace function public.tg_invoice_company() returns trigger language plpgsql security definer set search_path = public as $$
declare c companies;
begin
  if tg_op = 'UPDATE' then
    if (new.company, new.company_version_id, new.company_id, new.to_company_id) is distinct from (old.company, old.company_version_id, old.company_id, old.to_company_id)
       and coalesce(current_setting('depotek.company_save', true), '') <> 'on' then
      raise exception 'La société d''une facture ne change pas';
    end if;
    return new;
  end if;
  if new.company_version_id is null or new.company_id is null then
    c := current_company();
    new.company := c.code; new.company_id := c.id; new.company_version_id := company_version(c.id);
    new.to_company_id := (select company_id from clients where id = new.client_id);
  end if;
  if acting_user() is not null and not coalesce(new.company_id = any(my_companies()), false) then
    raise exception 'Vous n''avez pas accès à cette société' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger invoices_company on public.invoices;
create trigger invoices_company before insert or update of company, company_version_id, company_id, to_company_id on public.invoices
  for each row execute function public.tg_invoice_company();

/* Un client ou un produit devient connu d'une société dès qu'elle s'en sert */
create function public.tg_link_company() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform set_config('depotek.link', 'on', true);
  if tg_table_name = 'containers' then
    update products set company_ids = company_ids || new.company_id
     where sku in (select l->>'sku' from jsonb_array_elements(new.lines) l) and not (new.company_id = any(company_ids));
  elsif tg_table_name = 'lots' then
    update products set company_ids = company_ids || new.company_id where id = new.product_id and not (new.company_id = any(company_ids));
  else
    update clients set company_ids = company_ids || new.company_id where id = new.client_id and not (new.company_id = any(company_ids));
  end if;
  perform set_config('depotek.link', '', true);
  return null;
end $$;
create trigger z_link_company after insert on public.lots for each row execute function public.tg_link_company();
create trigger z_link_company after insert or update of lines, company_id on public.containers for each row execute function public.tg_link_company();
create trigger z_link_company after insert on public.invoices for each row execute function public.tg_link_company();
create trigger z_link_company after insert on public.storage_contracts for each row execute function public.tg_link_company();

/* Nouveau client ou produit : connu de la société de la personne quand elle n'en a qu'une. Un nom déjà pris ailleurs dans le groupe ne se dévoile pas plus que ça. */
create function public.tg_new_name() returns trigger language plpgsql security definer set search_path = public as $$
declare v uuid[] := my_companies(); v_taken boolean;
begin
  if tg_op = 'UPDATE' then
    -- Seule la direction change qui connaît un client ou un produit ; une vente ou une réception fait le lien d'elle-même
    if not all_access() and coalesce(current_setting('depotek.link', true), '') <> 'on' then
      new.company_ids := old.company_ids;
      if tg_table_name = 'clients' then new := jsonb_populate_record(new, jsonb_build_object('company_id', to_jsonb(old)->'company_id')); end if;
    end if;
    return new;
  end if;
  if new.company_ids = '{}' and array_length(v, 1) = 1 then new.company_ids := v; end if;
  if not all_access() then
    new.company_ids := (select coalesce(array_agg(x), '{}') from unnest(new.company_ids) x where x = any(v));
    if tg_table_name = 'clients' then new := jsonb_populate_record(new, '{"company_id": null}'); end if;
    if tg_table_name = 'clients' then
      select exists (select 1 from clients c where lower(c.name) = lower(new.name) and not exists (select 1 from vu_clients m where m.id = c.id)) into v_taken;
    else
      select exists (select 1 from products c where (lower(c.sku) = lower(to_jsonb(new)->>'sku') or lower(c.name) = lower(new.name)) and not exists (select 1 from vu_products m where m.id = c.id)) into v_taken;
    end if;
    if v_taken then raise exception '« % » existe déjà dans le groupe. Demandez à la direction de l''ajouter à votre société.', new.name; end if;
  end if;
  return new;
end $$;
create trigger a_new_name before insert or update on public.clients for each row execute function public.tg_new_name();
create trigger a_new_name before insert or update on public.products for each row execute function public.tg_new_name();

create function public.tg_rep_company() returns trigger language plpgsql security definer set search_path = public as $$
declare v uuid := (select company_id from rep_accounts where id = new.account);
begin
  if acting_user() is not null and not coalesce(v = any(my_companies()), false) then raise exception 'Vous n''avez pas accès à cette société' using errcode = '42501'; end if;
  if new.lot is not null and (select company_id from lots where id = new.lot) is distinct from v then
    raise exception 'Ce commercial vend pour % : ce lot appartient à une autre société', company_code(v);
  end if;
  return new;
end $$;
create trigger a_rep_company before insert on public.rep_events for each row execute function public.tg_rep_company();

/* Une alerte appartient à la société dont elle parle */
create function public.tg_topic_company() returns trigger language plpgsql security definer set search_path = public as $$
declare k text := split_part(new.dedupe_key, ':', 1); x text := split_part(split_part(new.dedupe_key, ':', 2), '@', 1); s text := (regexp_match(new.dedupe_key, '@([A-Z0-9]+)'))[1]; v uuid; u uuid;
  c_uuid constant text := '^[0-9a-f]{8}-[0-9a-f-]{27}$';
begin
  if new.company_id is not null then return new; end if;
  if s is not null then new.company_id := (select id from companies where code = s); return new; end if;
  if x ~ c_uuid then
    v := x::uuid;
    if k in ('fefo', 'cout', 'dlc', 'sanschambre') then new.company_id := (select company_id from lots where id = v);
    elsif k in ('conteneur', 'frais') then new.company_id := (select company_id from containers where id = v);
    elsif k = 'derogation' then new.company_id := (select company_id from invoices where id = v);
    elsif k = 'location' then new.company_id := (select company_id from storage_contracts where id = v);
    elsif k = 'promesse' then new.company_id := (select company_id from collection_notes where id = v);
    elsif k = 'perte' then new.company_id := (select l.company_id from stock_movements m join lots l on l.id = m.lot_id where m.id = v);
    end if;
  end if;
  if k = 'perte' and new.company_id is null and x ~ '^\d+$' then
    execute 'select l.company_id from stock_movements m join lots l on l.id = m.lot_id where m.id::text = $1' into new.company_id using x;
  end if;
  if new.company_id is null and k in ('rupture', 'reappro', 'creance', 'credit', 'caisse', 'ecart') then
    new.company_id := coalesce(nullif(current_setting('depotek.view', true), '')::uuid, (select id from companies where is_default));
  end if;
  return new;
end $$;
create trigger a_topic_company before insert on public.tasks for each row execute function public.tg_topic_company();
create trigger a_topic_company before insert on public.alerts for each row execute function public.tg_topic_company();

/* Document, relance, bon de commande : la société de la personne quand elle n'en a qu'une, ou celle à qui le client doit */
create function public.tg_paper_company() returns trigger language plpgsql security definer set search_path = public as $$
declare u uuid := case when tg_table_name = 'documents' then (to_jsonb(new)->>'uploaded_by')::uuid end; v uuid[];
begin
  v := case when u is not null then user_companies(u) else my_companies() end;
  v := array(select id from companies where active and id = any(v));
  if new.company_id is null then
    if array_length(v, 1) = 1 then new.company_id := v[1];
    elsif nullif(current_setting('depotek.view', true), '') is not null then new.company_id := current_setting('depotek.view', true)::uuid;
    elsif tg_table_name = 'collection_notes' then
      select min(company_id::text)::uuid into new.company_id from vu_invoices where client_id = (to_jsonb(new)->>'client_id')::uuid and status in ('emise', 'partielle')
      having count(distinct company_id) = 1;
    end if;
  elsif acting_user() is not null and not new.company_id = any(v) then raise exception 'Vous n''avez pas accès à cette société' using errcode = '42501'; end if;
  return new;
end $$;
create trigger a_paper_company before insert on public.documents for each row execute function public.tg_paper_company();
create trigger a_paper_company before insert on public.collection_notes for each row execute function public.tg_paper_company();
create trigger a_paper_company before insert on public.purchase_orders for each row execute function public.tg_paper_company();

-- ─── 5. Droits de ligne ──────────────────────────────────────────────────────

do $$
declare r record; v_in constant text := 'company_id = any ((select public.visible_companies())::uuid[])';
  v_or constant text := '(company_id = any ((select public.visible_companies())::uuid[]) or (company_id is null and (select public.all_access())))';
  v_names constant text := '(company_ids && (select public.visible_companies())::uuid[] or (company_ids = ''{}'' and (created_by = auth.uid() or (select public.all_access()))))';
begin
  for r in select * from (values
    ('lots', 'lots_read', v_in), ('containers', 'containers_read', v_in), ('invoices', 'invoices_read', v_in), ('cash_closings', 'cash_closings_read', v_in),
    ('storage_contracts', 'contracts_read', v_in), ('storage_contracts', 'contracts_write', v_in),
    ('stock_balances', 'balances_read', 'exists (select 1 from public.lots l where l.id = lot_id)'), ('stock_movements', 'movements_read', 'exists (select 1 from public.lots l where l.id = lot_id)'),
    ('invoice_lines', 'invoice_lines_read', 'exists (select 1 from public.invoices i where i.id = invoice_id)'), ('payments', 'payments_read', 'exists (select 1 from public.invoices i where i.id = invoice_id)'),
    ('cancellations', 'cancellations_read', 'exists (select 1 from public.invoices i where i.id = invoice_id)'),
    ('storage_billing_runs', 'billing_runs_read', 'exists (select 1 from public.storage_contracts k where k.id = contract_id)'),
    ('storage_pallet_events', 'pallets_read', 'exists (select 1 from public.storage_contracts k where k.id = contract_id)'),
    ('alerts', 'alerts_read', v_or), ('alerts', 'alerts_mark_read', v_or), ('purchase_orders', 'po_read', v_or), ('purchase_orders', 'po_update', v_or), ('collection_notes', 'collection_rw', v_or),
    ('tasks', 'tasks_read', '(' || v_or || ' or (company_id is null and (kind = ''chambre'' or exists (select 1 from public.documents d where d.task_id = tasks.id and d.uploaded_by = auth.uid()))))'),
    ('clients', 'clients_read', v_names), ('clients', 'clients_write', v_names),
    ('products', 'products_read', '(company_ids = ''{}'' or ' || v_names || ')'), ('products', 'products_write', '(company_ids = ''{}'' or ' || v_names || ')'),
    ('suppliers', 'suppliers_read', '((select public.all_access()) or exists (select 1 from public.lots l where l.supplier_id = suppliers.id))')) x(t, p, q)
  loop
    execute format('alter policy %I on public.%I using ((%s) and %s)%s', r.p, r.t, (select qual from pg_policies where schemaname = 'public' and tablename = r.t and policyname = r.p), r.q,
      case when (select with_check from pg_policies where schemaname = 'public' and tablename = r.t and policyname = r.p) is null then ''
           -- Une ligne nouvelle : ses sociétés viennent d'être posées ou contrôlées par le déclencheur
           else format(' with check (%s)', (select with_check from pg_policies where schemaname = 'public' and tablename = r.t and policyname = r.p)) end);
  end loop;
  alter policy documents_read on public.documents using (uploaded_by = auth.uid() or (public.has_role('manager', 'cfo')
    and (company_id = any ((select public.visible_companies())::uuid[]) or (company_id is null and (select public.all_access())))));
  alter policy companies_read on public.companies using (public.is_member() and id = any ((select public.my_companies())::uuid[]));
  alter policy company_versions_read on public.company_versions using (public.is_member() and company_id = any ((select public.my_companies())::uuid[]));
  if to_regclass('storage.objects') is not null and exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'documents_read_own') then
    execute 'alter policy documents_read_own on storage.objects using (bucket_id = ''documents'' and exists (select 1 from public.documents d where d.storage_path = name))';
  end if;
end $$;

/* Une équipe : ceux qui partagent au moins une société, et la direction */
create function public.shares_company(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select all_access() or exists (select 1 from profiles where id = p_user and role = 'admin' and active) or user_companies(p_user) && my_companies()
$$;
revoke all on function public.shares_company(uuid) from public, anon;
grant execute on function public.shares_company(uuid) to authenticated;
alter policy profiles_self_read on public.profiles using (id = auth.uid() or (public.has_role('manager', 'cfo') and public.shares_company(id)));

-- Les fournisseurs d'une société sont à elle : on ne voit que ceux des lots qu'on voit
drop policy suppliers_read on public.suppliers;
drop policy suppliers_write on public.suppliers;
create policy suppliers_read on public.suppliers for select to authenticated using ((select public.all_access()) or exists (select 1 from public.lots l where l.supplier_id = suppliers.id));
create policy suppliers_add on public.suppliers for insert to authenticated with check (public.has_role('manager', 'cfo'));
create policy suppliers_write on public.suppliers for update to authenticated using (public.has_role('manager', 'cfo') and ((select public.all_access()) or exists (select 1 from public.lots l where l.supplier_id = suppliers.id)));

-- ─── 6. Recevoir ─────────────────────────────────────────────────────────────

do $$
declare v text := pg_get_functiondef('public.receive_lot(text,numeric,text,text,date,date,numeric,currency_code,numeric,text,text,text,text,text)'::regprocedure); i integer;
  p constant text[] := array[
    'p_owner_client text DEFAULT NULL::text)', 'p_owner_client text DEFAULT NULL::text, p_company text DEFAULT NULL::text)',
    E'  v_fx     numeric;\nbegin\n', E'  v_fx     numeric;\n  v_company uuid;\nbegin\n',
    E'  v_prod := resolve_product(p_product);\n', E'  v_prod := resolve_product(p_product);\n  v_company := case when v_prod.demo and nullif(trim(p_company), '''') is null then (select id from companies where is_default) else goods_company(p_company, ''ce lot'') end;\n',
    'insert into lots (product_id,', 'insert into lots (company_id, product_id,',
    'values (v_prod.id, trim(p_lot_number), v_supp', 'values (v_company, v_prod.id, trim(p_lot_number), v_supp',
    E'  else\n    update lots set original_qty', E'  else\n    if (select company_id from lots where id = v_lot) <> v_company then\n      raise exception ''Le lot % existe déjà pour % dans une autre société : ajoutez une lettre au numéro'', trim(p_lot_number), v_prod.name;\n    end if;\n    update lots set original_qty',
    '''depot'', v_depot.code,', '''company'', company_code(v_company), ''depot'', v_depot.code,'];
begin
  for i in 1 .. array_length(p, 1) by 2 loop
    if position(p[i] in v) = 0 then raise exception 'receive_lot : version inattendue (%)', p[i]; end if;
    v := replace(v, p[i], p[i + 1]);
  end loop;
  drop function public.receive_lot(text,numeric,text,text,date,date,numeric,currency_code,numeric,text,text,text,text,text);
  execute v;
  revoke all on function public.receive_lot(text,numeric,text,text,date,date,numeric,currency_code,numeric,text,text,text,text,text,text) from public, anon;
  grant execute on function public.receive_lot(text,numeric,text,text,date,date,numeric,currency_code,numeric,text,text,text,text,text,text) to authenticated, service_role;
end $$;

-- Un conteneur a une société avant d'arriver ; tout ce qui en sort est à elle
select patch_fn('receive_container(uuid,text,jsonb)', 'p_storage_unit => r->>''room'');', 'p_storage_unit => r->>''room'', p_company => company_code(c.company_id));');
select patch_fn('save_container(jsonb)',
  E'  v_prod products;\nbegin\n', E'  v_prod products;\n  v_company uuid;\nbegin\n',
  E'  if length(v_num) not between', E'  v_company := case when v_id is not null and nullif(p->>''company'', '''') is null then (select company_id from vu_containers where id = v_id) else goods_company(p->>''company'', ''ce conteneur'') end;\n  if length(v_num) not between',
  'insert into containers (number,', 'insert into containers (company_id, number,', 'values (v_num, nullif(trim(p->>''supplier'')', 'values (v_company, v_num, nullif(trim(p->>''supplier'')',
  'update containers set number = v_num,', 'update containers set company_id = v_company, number = v_num,', 'where id = v_id and status = ''en_route'';', 'where id = v_id and status = ''en_route'' and sees(company_id);');
select patch_fn('set_container_fees(uuid,jsonb)', 'where id = p_id and status <> ''annule'';', 'where id = p_id and status <> ''annule'' and sees(company_id);');
select patch_fn('end_rental(uuid,date)', 'where id = p_contract returning', 'where id = p_contract and sees(company_id) returning');

/* Corriger la société d'un lot reçu par erreur sous une autre : possible tant que rien n'en est sorti */
create function public.set_lot_company(p_lot uuid, p_company text) returns void language plpgsql security definer set search_path = public as $$
declare l lots; v uuid;
begin
  perform require_role('manager');
  select * into l from vu_lots where id = p_lot for update;
  if not found then raise exception 'Lot introuvable'; end if;
  v := goods_company(p_company, 'ce lot');
  if v = l.company_id then return; end if;
  if l.container_id is not null then raise exception 'Ce lot vient d''un conteneur de % : sa société est celle du conteneur', company_code(l.company_id); end if;
  if exists (select 1 from invoice_lines where lot_id = l.id) or exists (select 1 from lot_origins where lot_id = l.id) or exists (select 1 from rep_events where lot = l.id) then
    raise exception 'Ce lot a déjà été facturé : pour le passer à %, vendez-le-lui', company_code(v);
  end if;
  update lots set company_id = v where id = l.id;
  update products set company_ids = company_ids || v where id = l.product_id and not (v = any(company_ids));
  update tasks set company_id = v where dedupe_key in ('cout:' || l.id, 'dlc:' || l.id) or dedupe_key like 'fefo:' || l.id || ':%' or dedupe_key like 'sanschambre:' || l.id || ':%';
end $$;

-- Dossier d'un lot : son propriétaire est la société du lot ; celle qui a payé l'achat peut être une autre
select patch_fn('review_lot(uuid,bigint,text,text,numeric,bigint,text)', 'if p_revision is distinct from', 'if exists (select 1 from public.companies where code = upper(trim(p_owner)) and id <> (select company_id from public.lots where id = p_id)) then
    raise exception ''Ce lot est à %. Pour le passer à une autre société, vendez-le-lui.'', (select company_code(company_id) from public.lots where id = p_id); end if;
  if p_revision is distinct from');

-- Pilotage : un lot sans dossier montre déjà sa société
select patch_fn('pilot_snapshot()', 'jsonb_build_object(''held'',', 'jsonb_build_object(''company'',(select public.company_code(z.company_id) from public.lots z where z.id=(x->>''id'')::uuid),''held'',');

-- ─── 7. Vendre : la marchandise désigne la société ───────────────────────────

/* Qui a ce produit en stock, à vendre, parmi mes sociétés */
create function public.stock_holders(p_product uuid, p_depot uuid, p_except uuid default null) returns table (company_id uuid, code text, available numeric)
language sql stable security definer set search_path = public as $$
  select l.company_id, c.code, sum(b.quantity) from stock_balances b join lots l on l.id = b.lot_id join companies c on c.id = l.company_id
   where l.product_id = p_product and l.owner_client_id is null and b.quantity > 0 and (p_depot is null or b.depot_id = p_depot)
     and (l.expiry_date is null or l.expiry_date >= current_date) and l.company_id = any(visible_companies()) and l.company_id is distinct from p_except
   group by 1, 2 order by 2
$$;

/* Chaque ligne d'une commande et la société dont elle sort. Rien n'est deviné : deux sociétés possibles, la personne choisit. */
create function public.sale_split(p_client text, p_lines jsonb, p_depot text, p_company text)
returns table (n integer, line jsonb, product products, company uuid, choices jsonb, note text) language plpgsql stable security definer set search_path = public as $$
declare v_depot uuid; v_buyer uuid; v_wish companies; h jsonb; v_code text;
begin
  if nullif(trim(p_depot), '') is not null then v_depot := (resolve_depot(p_depot)).id; end if;
  if nullif(trim(p_client), '') is not null then begin v_buyer := (resolve_client(p_client)).company_id; exception when others then v_buyer := null; end; end if;
  for n, line in select ord::integer, x from jsonb_array_elements(coalesce(p_lines, '[]')) with ordinality q(x, ord) loop
    company := null; choices := null; note := null;
    begin product := resolve_product(line->>'product'); exception when others then continue; end;
    select coalesce(jsonb_agg(jsonb_build_object('company', s.code, 'available', s.available)), '[]') into h from stock_holders(product.id, v_depot, v_buyer) s;
    v_code := upper(nullif(trim(coalesce(line->>'company', p_company)), ''));
    if v_code is not null then
      select * into v_wish from companies c where c.id = any(my_companies()) and (c.code = v_code or upper(c.name) = v_code);
      if not found then raise exception 'Société introuvable : « % »', v_code; end if;
      if v_wish.id = v_buyer then note := v_wish.code || ' ne peut pas se vendre à elle-même';
      elsif h @> jsonb_build_array(jsonb_build_object('company', v_wish.code)) or jsonb_array_length(h) = 0 or line ? 'company' then company := v_wish.id;
      else note := product.name || ' n''est pas en stock chez ' || v_wish.code; end if;
    elsif jsonb_array_length(h) = 1 then company := (select id from companies c where c.code = h->0->>'company');
    elsif jsonb_array_length(h) = 0 and array_length(visible_companies(), 1) = 1 then company := (visible_companies())[1];
    end if;
    if company is null and jsonb_array_length(h) > 0 then choices := h; end if;
    return next;
  end loop;
end $$;

-- Le contrôle avant la vente, société par société : stock, prix de revient, crédit
create or replace function public.sale_quote_all(p_client text, p_lines jsonb, p_depot text, p_company text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_old text := coalesce(current_setting('depotek.view', true), ''); c companies; q jsonb; v_lines jsonb := '{}'; v_groups jsonb := '[]'; v_head jsonb; r record; i integer; v_ns integer[]; v_ok boolean := true; v_name text; v_terms integer;
  v_total bigint := 0; v_cost bigint := 0; v_balance bigint := 0; v_overdue bigint := 0; v_over boolean := false; v_split jsonb;
begin
  perform require_role('magasinier', 'manager', 'cfo');
  select coalesce(jsonb_agg(jsonb_build_object('n', s.n, 'line', s.line, 'company', s.company, 'choices', s.choices, 'note', s.note) order by s.n), '[]') into v_split
    from sale_split(p_client, p_lines, p_depot, p_company) s;
  for c in select x.* from companies x join (select (e->>'company')::uuid id, min((e->>'n')::int) f from jsonb_array_elements(v_split) e where e->>'company' is not null group by 1) g on g.id = x.id order by g.f loop
    select array_agg((e->>'n')::int order by (e->>'n')::int) into v_ns from jsonb_array_elements(v_split) e where (e->>'company')::uuid = c.id;
    perform set_config('depotek.view', c.id::text, true);
    q := sale_quote_internal(p_client, (select jsonb_agg(e->'line' order by (e->>'n')::int) from jsonb_array_elements(v_split) e where (e->>'company')::uuid = c.id), p_depot);
    perform set_config('depotek.view', v_old, true);
    v_head := coalesce(v_head, q);
    for i in 1 .. array_length(v_ns, 1) loop v_lines := v_lines || jsonb_build_object(v_ns[i]::text, (q->'lines'->(i - 1)) || jsonb_build_object('company', c.code)); end loop;
    v_groups := v_groups || jsonb_build_object('code', c.code, 'name', c.name, 'ready', c.is_default or c.ready, 'total', q->'total', 'cost', q->'cost', 'margin', q->'margin',
      'balance', q->'balance', 'overdue', q->'overdue', 'over_limit', q->'over_limit', 'ok', q->'ok');
    v_total := v_total + (q->>'total')::bigint; v_cost := v_cost + (q->>'cost')::bigint; v_balance := v_balance + (q->>'balance')::bigint; v_overdue := v_overdue + (q->>'overdue')::bigint;
    v_over := v_over or (q->>'over_limit')::boolean; v_ok := v_ok and (q->>'ok')::boolean and (c.is_default or c.ready);
  end loop;
  -- Lignes sans société : le prix et le total du stock sont lus, le reste attend le choix
  for r in select (e->>'n')::int n, e->'line' line, e->'choices' choices, e->>'note' note from jsonb_array_elements(v_split) e where e->>'company' is null loop
    q := sale_quote_internal(null, jsonb_build_array(r.line), p_depot); v_ok := false;
    v_lines := v_lines || jsonb_build_object(r.n::text, (q->'lines'->0) || jsonb_build_object('company', null, 'choices', r.choices)
      || case when r.note is not null then jsonb_build_object('note', r.note) else '{}' end);
    v_total := v_total + (q->>'total')::bigint; v_cost := v_cost + (q->>'cost')::bigint;
  end loop;
  if v_head is null then v_head := sale_quote_internal(p_client, '[]', p_depot); end if;
  return v_head || jsonb_build_object('lines', (select coalesce(jsonb_agg(value order by key::int), '[]') from jsonb_each(v_lines)), 'companies', v_groups,
    'total', v_total, 'cost', v_cost, 'margin', v_total - v_cost, 'margin_pct', case when v_total > 0 then round(100.0 * (v_total - v_cost) / v_total, 1) end,
    'balance', v_balance, 'overdue', v_overdue, 'over_limit', v_over, 'ok', v_ok,
    'to_company', case when nullif(trim(p_client), '') is not null then (select code from companies where id = (select company_id from clients where name = v_head->>'client')) end);
end $$;

drop function public.sale_quote(text, jsonb, text);
create function public.sale_quote(p_client text, p_lines jsonb, p_depot text default null, p_company text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q jsonb; v_lines jsonb;
begin
  q := sale_quote_all(p_client, p_lines, p_depot, p_company);
  if sees_costs() then return q; end if;
  select coalesce(jsonb_agg((l - 'cost' - 'margin' - 'unit_cost') || jsonb_build_object('warnings',
           (select coalesce(jsonb_agg(case when w like 'Sous le prix de revient%' then 'Prix à valider par la direction' else w end), '[]')
              from jsonb_array_elements_text(l->'warnings') w)) order by n), '[]')
    into v_lines from jsonb_array_elements(q->'lines') with ordinality x(l, n);
  return jsonb_build_object('client', q->'client', 'terms_days', q->'terms_days', 'total', q->'total', 'due_date', q->'due_date', 'to_company', q->'to_company',
    'over_limit', q->'over_limit', 'ok', q->'ok', 'lines', v_lines,
    'companies', (select coalesce(jsonb_agg(g - 'cost' - 'margin' - 'balance' - 'overdue'), '[]') from jsonb_array_elements(q->'companies') g));
end $$;

/* La marchandise vendue à une autre de nos sociétés entre chez elle, au prix de la facture, sans bouger de place */
create function public.receive_between(p_invoice uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare i invoices; r record; v_lot uuid; v_num text; v_supp uuid; v_out jsonb := '[]'; k integer; v_from companies; v_to companies;
begin
  select * into i from invoices where id = p_invoice;
  select * into v_from from companies where id = i.company_id; select * into v_to from companies where id = i.to_company_id;
  insert into suppliers (name) values (v_from.name) on conflict (name) do nothing;
  select id into v_supp from suppliers where name = v_from.name;
  for r in select m.depot_id, l.id as lot_id, l.product_id, l.lot_number, l.production_date, l.expiry_date, coalesce(b.storage_unit_id, l.storage_unit_id) as room, l.cost_unit_xof,
             -m.qty as qty, (select x.unit_price_xof from invoice_lines x where x.invoice_id = i.id and x.lot_id = l.id and x.qty = -m.qty limit 1) as price, m.id as mid,
             (select x.unit_price_xof from invoice_lines x where x.invoice_id = i.id and x.lot_id = l.id order by x.id limit 1) as any_price
             from stock_movements m join lots l on l.id = m.lot_id left join stock_balances b on b.lot_id = l.id and b.depot_id = m.depot_id
            where m.invoice_id = i.id and m.type = 'exit' order by m.id loop
    k := 1; v_num := r.lot_number || '-' || v_to.code;
    while exists (select 1 from lots where product_id = r.product_id and lot_number = v_num) loop k := k + 1; v_num := r.lot_number || '-' || v_to.code || k; end loop;
    insert into lots (company_id, product_id, lot_number, supplier_id, invoice_ref, production_date, expiry_date, original_qty, cost_unit, cost_currency, fx_rate_to_xof, storage_unit_id, created_by)
    values (v_to.id, r.product_id, v_num, v_supp, i.number, r.production_date, r.expiry_date, r.qty, coalesce(r.price, r.any_price), 'XOF', 1, r.room, auth.uid()) returning id into v_lot;
    insert into lot_origins (lot_id, from_lot_id, invoice_id, company_id, group_cost_xof)
    values (v_lot, r.lot_id, i.id, v_from.id, coalesce((select group_cost_xof from lot_origins where lot_id = r.lot_id), r.cost_unit_xof));
    insert into stock_movements (lot_id, depot_id, storage_unit_id, type, qty, reason, created_by)
    values (v_lot, r.depot_id, r.room, 'entry', r.qty, 'Achat à ' || v_from.code || ', facture ' || i.number, auth.uid());
    v_out := v_out || jsonb_build_object('lot_number', v_num, 'qty', r.qty);
  end loop;
  return v_out;
end $$;

drop function public.create_sale(text, jsonb, text, integer, boolean, text);
create function public.create_sale(
  p_client text, p_lines jsonb, p_depot text default null, p_due_days integer default null,
  p_force boolean default false, p_notes text default null, p_company text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_old text := coalesce(current_setting('depotek.view', true), ''); r record; c companies; s jsonb; v_out jsonb; v_all jsonb := '[]'; v_picks jsonb := '[]'; v_total bigint := 0; v_split jsonb; v_to uuid; v_moved jsonb := '[]';
begin
  perform require_role('magasinier', 'manager');
  if p_lines is null or jsonb_array_length(p_lines) = 0 then raise exception 'Ajoutez au moins un produit'; end if;
  for r in select x->>'product' p from jsonb_array_elements(p_lines) x loop perform resolve_product(r.p); end loop;
  select coalesce(jsonb_agg(jsonb_build_object('n', x.n, 'line', x.line, 'company', x.company, 'choices', x.choices, 'note', x.note, 'product', (x.product).name) order by x.n), '[]')
    into v_split from sale_split(p_client, p_lines, p_depot, p_company) x;
  for r in select e->>'product' product, e->'choices' choices, e->>'note' note from jsonb_array_elements(v_split) e where e->>'company' is null loop
    if r.note is not null then raise exception '%', r.note; end if;
    if r.choices is null then raise exception 'Stock insuffisant pour % : plus rien en stock', r.product; end if;
    raise exception '% est en stock chez % : dites de quelle société', r.product, (select string_agg(h->>'company', ' et ') from jsonb_array_elements(r.choices) h);
  end loop;
  for c in select x.* from companies x join (select (e->>'company')::uuid id, min((e->>'n')::int) f from jsonb_array_elements(v_split) e group by 1) g on g.id = x.id order by g.f loop
    if not c.is_default and not c.ready then
      raise exception 'Le profil de % est incomplet : ajoutez sa raison sociale, son adresse, son NINEA et son RCCM dans Réglages › Entreprise et factures.', c.code;
    end if;
    perform set_config('depotek.view', c.id::text, true);
    s := create_sale_internal(p_client, (select jsonb_agg((e->'line') - 'company' order by (e->>'n')::int) from jsonb_array_elements(v_split) e where (e->>'company')::uuid = c.id), p_depot, p_due_days, p_force, p_notes);
    select to_company_id into v_to from invoices where id = (s->>'invoice_id')::uuid;
    if v_to is not null then
      perform set_config('depotek.view', '', true);
      if not v_to = any(my_companies()) then raise exception 'Une vente entre deux sociétés demande l''accès aux deux'; end if;
      v_moved := v_moved || receive_between((s->>'invoice_id')::uuid);
    end if;
    perform set_config('depotek.view', v_old, true);
    v_out := coalesce(v_out, s); v_total := v_total + (s->>'total_xof')::bigint; v_picks := v_picks || (s->'picks');
    v_all := v_all || jsonb_build_object('invoice_id', s->'invoice_id', 'invoice_number', s->'invoice_number', 'company', c.code, 'total_xof', s->'total_xof');
  end loop;
  return v_out || jsonb_build_object('total_xof', v_total, 'picks', v_picks, 'company', v_all->0->'company', 'invoices', v_all)
    || case when v_to is not null then jsonb_build_object('to_company', company_code(v_to), 'moved', v_moved) else '{}' end;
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
declare v_old text := coalesce(current_setting('depotek.view', true), ''); r record; v jsonb;
begin
  -- Avec facture : le même chemin que toutes les ventes
  if p_create_invoice then
    v := create_sale(p_client, jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('product', p_product, 'qty', p_qty, 'price', p_unit_price_xof))), p_depot, p_due_days, p_force, p_notes, p_company);
    return v || jsonb_build_object('product', (resolve_product(p_product)).name, 'quantity', p_qty, 'unit_price_xof', coalesce(p_unit_price_xof, (resolve_product(p_product)).default_price_xof));
  end if;
  perform require_role('magasinier', 'manager');
  perform resolve_product(p_product);
  select * into r from sale_split(p_client, jsonb_build_array(jsonb_build_object('product', p_product)), p_depot, p_company) limit 1;
  if r.company is null then
    if r.choices is null then raise exception 'Stock insuffisant pour %', (r.product).name; end if;
    raise exception '% est en stock chez % : dites de quelle société', (r.product).name, (select string_agg(h->>'company', ' et ') from jsonb_array_elements(r.choices) h);
  end if;
  perform set_config('depotek.view', r.company::text, true);
  v := dispatch_fefo_internal(p_product, p_qty, p_client, p_depot, p_unit_price_xof, p_due_days, false, p_force, p_notes);
  perform set_config('depotek.view', v_old, true);
  return v;
exception when raise_exception then
  if sees_costs() or staff_sale_error(sqlerrm) = sqlerrm then raise; end if;
  raise exception '%', staff_sale_error(sqlerrm);
end $$;

-- Annuler une vente entre nos sociétés rend la marchandise, si celle qui l'a achetée n'y a pas touché
select patch_fn('cancel_sale(uuid,text)', E'  for r in select lot_id, depot_id, storage_unit_id, client_id, -sum(qty)', E'  if v_inv.to_company_id is not null then
    if not v_inv.to_company_id = any(my_companies()) then raise exception ''Une vente entre deux sociétés demande l''''accès aux deux''; end if;
    if exists (select 1 from lot_origins o join lots l on l.id = o.lot_id where o.invoice_id = v_inv.id
               and coalesce((select sum(b.quantity) from stock_balances b where b.lot_id = l.id), 0) <> l.original_qty) then
      raise exception ''% a déjà vendu une partie de cette marchandise : la facture ne s''''annule plus'', company_code(v_inv.to_company_id);
    end if;
    insert into stock_movements (lot_id, depot_id, storage_unit_id, type, qty, reason, created_by)
    select b.lot_id, b.depot_id, b.storage_unit_id, ''adjustment'', -b.quantity, ''Annulation '' || v_inv.number || '' : '' || trim(p_reason), auth.uid()
      from lot_origins o join stock_balances b on b.lot_id = o.lot_id where o.invoice_id = v_inv.id and b.quantity > 0;
  end if;
  for r in select lot_id, depot_id, storage_unit_id, client_id, -sum(qty)');

-- Un transfert d'entrepôt ne mélange pas non plus les marchandises
do $$
declare v text := pg_get_functiondef('public.transfer_stock(text,numeric,text,text,text)'::regprocedure); a text := E'  for r in\n    select b.lot_id, b.quantity'; h text := 'p_to_room text DEFAULT NULL::text)'; e text := E'  if v_left > 0 then\n';
begin
  if position(a in v) = 0 or position(h in v) = 0 or position(e in v) = 0 then raise exception 'transfer_stock : version inattendue'; end if;
  v := replace(replace(replace(v, h, 'p_to_room text DEFAULT NULL::text, p_company text DEFAULT NULL::text)'), a, E'  if nullif(trim(p_company), '''') is not null then v_company := goods_company(p_company);
  elsif (select count(distinct l.company_id) from vu_lots l join stock_balances b on b.lot_id = l.id where l.product_id = v_prod.id and b.depot_id = v_from.id and b.quantity > 0) > 1 then
    raise exception ''% est à plusieurs sociétés dans cet entrepôt : dites laquelle transférer'', v_prod.name;
  end if;
' || a), 'where l.product_id = v_prod.id and b.depot_id = v_from.id', 'where l.product_id = v_prod.id and (v_company is null or l.company_id = v_company) and b.depot_id = v_from.id');
  v := replace(v, E'  r       record;\nbegin', E'  r       record;\n  v_company uuid;\nbegin');
  drop function public.transfer_stock(text,numeric,text,text,text);
  execute v;
end $$;

-- ─── 8. Louer ────────────────────────────────────────────────────────────────

alter function public.rent_room(text, text, text, bigint, date, date, boolean, bigint, text, text) rename to rent_room_internal;
create function public.rent_room(
  p_client text, p_room text, p_billing text, p_price_xof bigint,
  p_start date default current_date, p_end date default null,
  p_electricity_by_tenant boolean default true, p_deposit_xof bigint default 0,
  p_depot text default null, p_notes text default null, p_company text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_old text := coalesce(current_setting('depotek.view', true), ''); v jsonb; v_company uuid;
begin
  v_company := case when nullif(trim(p_company), '') is null and coalesce((select demo from depots where id = (resolve_room(p_room, case when p_depot is not null then (resolve_depot(p_depot)).id end)).depot_id), false)
                    then (select id from companies where is_default) else goods_company(p_company, 'cette location') end;
  if not (select is_default or ready from companies where id = v_company) then raise exception 'Le profil de % est incomplet : complétez-le dans Réglages › Entreprise et factures.', company_code(v_company); end if;
  perform set_config('depotek.view', v_company::text, true);
  v := rent_room_internal(p_client, p_room, p_billing, p_price_xof, p_start, p_end, p_electricity_by_tenant, p_deposit_xof, p_depot, p_notes);
  perform set_config('depotek.view', v_old, true);
  return v;
end $$;
-- Le loyer de chaque mois part au nom de la société du contrat
select patch_fn('bill_storage(date)', 'if (select demo from clients where id = c.client_id) then v_number :=', E'perform set_config(''depotek.view'', c.company_id::text, true);\n    if (select demo from clients where id = c.client_id) then v_number :=',
  E'  return jsonb_build_object(''period''', E'  perform set_config(''depotek.view'', v_old, true);\n  return jsonb_build_object(''period''', E'  c        record;\nbegin', E'  c        record;\n  v_old    text := coalesce(current_setting(''depotek.view'', true), '''');\nbegin',
  'where sc.active and sc.price_xof is not null', 'where sc.active and sc.price_xof is not null and sc.company_id = any(visible_companies())');
-- « Louée à X » ne nomme pas le locataire d'une autre société
select patch_fn('check_room_entry(uuid,uuid,uuid)', '(select name from clients where id = c.client_id)', '(select case when sees(c.company_id) then name else ''un locataire d''''une autre société'' end from clients where id = c.client_id)');

-- ─── 9. Être payé ────────────────────────────────────────────────────────────

drop function public.record_client_payment(text, bigint, payment_method, text);
create function public.record_client_payment(p_client text, p_amount_xof bigint, p_method payment_method default 'especes', p_reference text default null, p_company text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_client clients; v_left bigint := p_amount_xof; v_take bigint; v_alloc jsonb := '[]'; v_company uuid; v_due jsonb; r record;
begin
  perform require_role('manager', 'cfo');
  if p_amount_xof is null or p_amount_xof <= 0 then raise exception 'Montant invalide'; end if;
  v_client := resolve_client(p_client);
  select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'id', c.id, 'due', x.due) order by c.code), '[]') into v_due
    from (select company_id, sum(total_xof - paid_xof) due from vu_invoices where client_id = v_client.id and status in ('emise', 'partielle') group by 1) x join companies c on c.id = x.company_id;
  if nullif(trim(p_company), '') is not null then v_company := goods_company(p_company);
  elsif jsonb_array_length(v_due) > 1 then
    -- L'argent reçu pour une société ne solde jamais la facture d'une autre
    raise exception '% doit à % : dites quelle société a reçu cet argent', v_client.name,
      (select string_agg((d->>'code') || ' (' || fr_num((d->>'due')::numeric) || ' FCFA)', ' et ') from jsonb_array_elements(v_due) d);
  else v_company := (v_due->0->>'id')::uuid; end if;
  for r in select id, number, total_xof - paid_xof as balance from invoices
            where client_id = v_client.id and company_id = v_company and status in ('emise', 'partielle') order by due_date, issue_date, number for update loop
    exit when v_left <= 0;
    v_take := least(r.balance, v_left);
    insert into payments (invoice_id, amount_xof, method, reference, created_by) values (r.id, v_take, p_method, p_reference, auth.uid());
    v_alloc := v_alloc || jsonb_build_object('invoice_number', r.number, 'amount_xof', v_take);
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then raise exception 'Le montant dépasse l''encours de % de % FCFA', v_client.name || coalesce(' chez ' || company_code(v_company), ''), v_left; end if;
  return jsonb_build_object('client', v_client.name, 'amount_xof', p_amount_xof, 'allocations', v_alloc, 'company', company_code(v_company),
    'remaining_balance_xof', (select coalesce(sum(total_xof - paid_xof), 0) from invoices where client_id = v_client.id and company_id = v_company and status in ('emise', 'partielle')));
end $$;

-- ─── 10. La caisse de chaque société ─────────────────────────────────────────

-- Un paiement entre nos sociétés entre dans une caisse et sort de l'autre ; vues ensemble, elles ne bougent pas
create or replace function public.cash_receipts(p_day date) returns table (method text, amount_xof bigint, n bigint, demo boolean)
language sql stable security definer set search_path = public as $$
  select x.method, sum(x.amount)::bigint, count(*), x.demo from (
    select p.method::text, p.amount_xof as amount, c.demo from payments p join vu_invoices i on i.id = p.invoice_id join clients c on c.id = i.client_id
     where p.paid_at >= p_day::timestamp at time zone 'Africa/Dakar' and p.paid_at < (p_day + 1)::timestamp at time zone 'Africa/Dakar'
    union all
    select p.method::text, -p.amount_xof, false from payments p join invoices i on i.id = p.invoice_id
     where i.to_company_id = any(visible_companies()) and p.paid_at >= p_day::timestamp at time zone 'Africa/Dakar' and p.paid_at < (p_day + 1)::timestamp at time zone 'Africa/Dakar'
    union all
    select e.method::text, -e.amount, false from vu_rep_events e
     where e.kind = 'cash' and e.stamp >= p_day::timestamp at time zone 'Africa/Dakar' and e.stamp < (p_day + 1)::timestamp at time zone 'Africa/Dakar'
  ) x group by x.method, x.demo
$$;

drop function public.cash_day(date);
create function public.cash_day(p_day date default current_date, p_company text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_old text := coalesce(current_setting('depotek.view', true), ''); v_prev cash_closings; v_row cash_closings; v uuid; r jsonb; c record; v_all jsonb := '[]';
begin
  perform require_role('manager', 'cfo');
  if p_day is null or p_day > current_date then raise exception 'Date invalide'; end if;
  -- Plusieurs caisses et aucune désignée : chacune, puis leur somme
  if nullif(trim(p_company), '') is null and array_length(visible_companies(), 1) > 1 then
    for c in select code from companies where active and id = any(visible_companies()) order by is_default desc, code loop v_all := v_all || cash_day(p_day, c.code); end loop;
    return jsonb_build_object('day', p_day, 'companies', v_all, 'cash_in', (select coalesce(sum((x->>'cash_in')::bigint), 0) from jsonb_array_elements(v_all) x), 'closing', null);
  end if;
  v := case when nullif(trim(p_company), '') is null and array_length(visible_companies(), 1) = 1 then (visible_companies())[1] else goods_company(p_company, 'cette caisse') end;
  perform set_config('depotek.view', v::text, true);
  select * into v_prev from cash_closings where company_id = v and day < p_day order by day desc limit 1;
  select * into v_row from cash_closings where company_id = v and day = p_day;
  r := jsonb_build_object('day', p_day, 'company', company_code(v),
    'opening', coalesce(v_row.opening_xof, v_prev.counted_xof, 0), 'previous_day', v_prev.day,
    'cash_in', (select coalesce(sum(amount_xof), 0) from cash_receipts(p_day) where method = 'especes' and not demo),
    'by_method', (select coalesce(jsonb_object_agg(method, amount_xof), '{}') from cash_receipts(p_day) where not demo),
    'receipts', (select coalesce(sum(n), 0) from cash_receipts(p_day) where not demo),
    'demo_receipts', (select coalesce(sum(n), 0) from cash_receipts(p_day) where demo),
    'closing', case when v_row.day is not null then to_jsonb(v_row) - 'closed_by' - 'history' - 'company_id'
                 || jsonb_build_object('by', (select full_name from profiles where id = v_row.closed_by)) end);
  perform set_config('depotek.view', v_old, true);
  return r;
end $$;

drop function public.close_cash(date, bigint, bigint, bigint, text, text);
create function public.close_cash(p_day date, p_counted_xof bigint, p_opening_xof bigint default null, p_cash_out_xof bigint default 0, p_out_note text default null, p_note text default null, p_company text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_old_view text := coalesce(current_setting('depotek.view', true), ''); v_old cash_closings; v cash_closings; v_in bigint; v_open bigint; c companies; v_tag text;
begin
  perform require_role('manager', 'cfo');
  select * into c from companies where id = goods_company(p_company, 'cette caisse');
  v_tag := case when c.is_default then '' else '@' || c.code end;
  if p_day is null or p_day > current_date or p_day < current_date - 31 then raise exception 'Date invalide'; end if;
  if p_counted_xof is null or p_counted_xof < 0 then raise exception 'Indiquez les espèces comptées'; end if;
  if coalesce(p_cash_out_xof, 0) < 0 or coalesce(p_opening_xof, 0) < 0 then raise exception 'Montant invalide'; end if;
  if coalesce(p_cash_out_xof, 0) > 0 and nullif(trim(p_out_note), '') is null then raise exception 'Précisez à quoi a servi l''argent sorti'; end if;
  perform pg_advisory_xact_lock(hashtext('cash_closings'));
  if exists (select 1 from cash_closings where company_id = c.id and day > p_day) then raise exception 'Une journée plus récente est déjà clôturée'; end if;
  select * into v_old from cash_closings where company_id = c.id and day = p_day;
  perform set_config('depotek.view', c.id::text, true);
  select coalesce(sum(amount_xof), 0) into v_in from cash_receipts(p_day) where method = 'especes' and not demo;
  perform set_config('depotek.view', v_old_view, true);
  v_open := coalesce(p_opening_xof, (select counted_xof from cash_closings where company_id = c.id and day < p_day order by day desc limit 1), 0);
  insert into cash_closings (company_id, day, opening_xof, cash_in_xof, cash_out_xof, out_note, counted_xof, note, closed_by)
  values (c.id, p_day, v_open, v_in, coalesce(p_cash_out_xof, 0), nullif(trim(p_out_note), ''), p_counted_xof, nullif(trim(p_note), ''), auth.uid())
  on conflict (company_id, day) do update set opening_xof = excluded.opening_xof, cash_in_xof = excluded.cash_in_xof, cash_out_xof = excluded.cash_out_xof,
    out_note = excluded.out_note, counted_xof = excluded.counted_xof, note = excluded.note, closed_by = excluded.closed_by, closed_at = now(),
    history = cash_closings.history || (to_jsonb(v_old) - 'history')
  returning * into v;
  if v.difference_xof <> 0 then
    insert into tasks (kind, severity, title, body, audience, dedupe_key)
    values ('caisse', 'warning', 'Écart de caisse du ' || to_char(p_day, 'DD/MM') || ' : ' || case when v.difference_xof > 0 then '+' else '−' end || fr_num(abs(v.difference_xof)) || ' FCFA',
      'Attendu ' || fr_num(v.opening_xof + v.cash_in_xof - v.cash_out_xof) || ' FCFA, compté ' || fr_num(v.counted_xof) || ' FCFA.' || coalesce(' Motif : ' || v.note, ' Aucun motif indiqué.'),
      '{manager,cfo,admin}', 'ecart:' || p_day || v_tag)
    on conflict (dedupe_key) do update set title = excluded.title, body = excluded.body, status = 'ouverte', decided_at = null, decided_by = null;
  else
    update tasks set status = 'resolue', decided_at = now() where dedupe_key = 'ecart:' || p_day || v_tag and status = 'ouverte';
  end if;
  update tasks set status = 'resolue', decided_at = now() where topic_key(dedupe_key) = 'caisse:' || p_day || v_tag and status = 'ouverte';
  return to_jsonb(v) - 'history' - 'closed_by' - 'company_id';
end $$;
select patch_fn('cancel_payment(uuid,text)', 'from vu_cash_closings where day >= v_day', 'from cash_closings where company_id = (select company_id from invoices where id = v_pay.invoice_id) and day >= v_day');

-- ─── 11. Ce que les écrans lisent ────────────────────────────────────────────

do $$
declare v text; w text; r record;
begin
  -- Le même filtre dans les vues, pour les fonctions qui les lisent au-dessus des droits de ligne ; les nouvelles colonnes viennent à la fin
  for r in select * from (values
    ('v_receivables', array['AS aging_bucket', 'AS aging_bucket, i.company, i.to_company_id', 'invoices i', 'vu_invoices i']),
    ('v_stock_lots', array['''INCONNU''::text', 'case when public.never_expires(p.category) then ''OK''::text else ''INCONNU''::text end', 'l.cost_currency', 'l.cost_currency, (select code from public.companies k where k.id = l.company_id) as company', 'JOIN lots l', 'JOIN lots l', 'b.quantity > (0)::numeric', 'b.quantity > (0)::numeric AND l.company_id = any ((select public.visible_companies())::uuid[])']),
    ('v_containers', array['AS fees_xof', 'AS fees_xof, (select code from public.companies k where k.id = c.company_id) as company', 'AS sees_stock)', 'AS sees_stock) AND c.company_id = any ((select public.visible_companies())::uuid[])']),
    ('v_clients', array['AS notes', 'AS notes, c.company_id is not null as is_company, (select coalesce(array_agg(k.code order by k.code), ''{}'') from public.companies k where k.id = any(c.company_ids) and k.id = any ((select public.my_companies())::uuid[])) as companies',
      'AS sees_stock)', 'AS sees_stock) AND (c.company_ids && (select public.visible_companies())::uuid[] or (c.company_ids = ''{}'' and (c.created_by = auth.uid() or (select public.all_access()))))']),
    ('v_stock_products', array['AS needs_reorder', 'AS needs_reorder, o.companies', 'count(DISTINCT l.id) AS lots', 'count(DISTINCT l.id) AS lots, array_agg(DISTINCT (select code from public.companies k where k.id = l.company_id)) as companies',
       'l.owner_client_id IS NULL', 'l.owner_client_id IS NULL AND l.company_id = any ((select public.visible_companies())::uuid[])', 'p.active AND', 'p.active AND (p.company_ids = ''{}'' or p.company_ids && (select public.visible_companies())::uuid[]) AND'])) x(name, p) loop
    v := pg_get_viewdef(('public.' || r.name)::regclass);
    for i in 1 .. array_length(r.p, 1) by 2 loop
      if position(r.p[i] in v) = 0 then raise exception '% : version inattendue (%)', r.name, r.p[i]; end if;
      if r.p[i] ~ '^AS ' then v := overlay(v placing r.p[i + 1] from length(v) - position(reverse(r.p[i]) in reverse(v)) - length(r.p[i]) + 2 for length(r.p[i]));
      else v := replace(v, r.p[i], r.p[i + 1]); end if;
    end loop;
    v := replace(v, 'vu_invoices i', 'invoices i');
    if r.name = 'v_receivables' then v := regexp_replace(v, ';\s*$', ' AND i.company_id = any ((select public.visible_companies())::uuid[])'); end if;
    execute format('create or replace view public.%I with (%s) as %s', r.name, case when r.name = 'v_receivables' then 'security_invoker=true' else 'security_invoker=false,security_barrier=true' end, v);
  end loop;
end $$;

/* Ce que chaque client doit à chaque société */
create view public.v_client_company_balances with (security_invoker = false, security_barrier = true) as
  select i.client_id, i.company_id, i.company, sum(i.total_xof - i.paid_xof)::bigint as balance_xof,
         coalesce(sum(i.total_xof - i.paid_xof) filter (where i.due_date < current_date), 0)::bigint as overdue_xof, count(*) as open_invoices
    from public.invoices i where i.status in ('emise', 'partielle') and i.company_id = any ((select public.visible_companies())::uuid[]) and (select public.sees_costs())
   group by 1, 2, 3;
grant select on public.v_client_company_balances to authenticated, service_role;

-- La limite de crédit vaut pour chaque société : elles ne prêtent pas ensemble
create or replace view public.v_client_balances with (security_invoker = false, security_barrier = true) as
  select c.id as client_id, c.name as client_name, c.phone, c.type, c.credit_limit_xof,
    coalesce(sum(i.total_xof - i.paid_xof), 0)::bigint as balance_xof,
    coalesce(sum(i.total_xof - i.paid_xof) filter (where i.due_date < current_date), 0)::bigint as overdue_xof,
    max(greatest(current_date - i.due_date, 0)) as max_days_overdue, count(i.id) as open_invoices,
    c.credit_limit_xof > 0 and exists (select 1 from public.v_client_company_balances b where b.client_id = c.id and b.balance_xof > c.credit_limit_xof) as over_limit,
    c.company_id is not null as is_company,
    (select jsonb_agg(jsonb_build_object('code', b.company, 'balance_xof', b.balance_xof, 'overdue_xof', b.overdue_xof) order by b.company) from public.v_client_company_balances b where b.client_id = c.id) as companies
  from public.clients c left join public.invoices i on i.client_id = c.id and i.status in ('emise', 'partielle') and i.company_id = any ((select public.visible_companies())::uuid[])
  where c.active and (select public.sees_costs()) and (c.company_ids && (select public.visible_companies())::uuid[] or (select public.all_access()))
  group by c.id;

/* Une chambre partagée : chacun voit sa marchandise, et la place vraiment prise */
create function public.room_load() returns table (storage_unit_id uuid, kg numeric, cartons numeric, busy boolean, other_tenant boolean) language sql stable security definer set search_path = public as $$
  select u.id, coalesce(sum(b.quantity * coalesce(p.unit_weight_kg, case p.unit_type when 'kg' then 1 when 'tonne' then 1000 end, 0)), 0), coalesce(sum(b.quantity) filter (where p.unit_type = 'carton'), 0),
         count(l.id) > 0, exists (select 1 from storage_contracts k where k.storage_unit_id = u.id and k.active and k.start_date <= current_date and (k.end_date is null or k.end_date >= current_date) and not sees(k.company_id))
    from storage_units u left join stock_balances b on b.storage_unit_id = u.id and b.quantity > 0 left join lots l on l.id = b.lot_id left join products p on p.id = l.product_id
   where sees_stock() group by u.id
$$;
do $$
declare v text := pg_get_viewdef('public.v_storage_rooms'::regclass); i integer;
  p constant text[] := array['COALESCE(s.kg, (0)::numeric)', 'COALESCE(x.kg, (0)::numeric)', 'COALESCE(s.cartons, (0)::numeric)', 'COALESCE(x.cartons, (0)::numeric)',
    'WHEN (c.id IS NOT NULL) THEN ''louee''', 'WHEN (c.id IS NOT NULL OR x.other_tenant) THEN ''louee''', 'WHEN (COALESCE(s.lots, (0)::bigint) > 0)', 'WHEN x.busy',
    'LEFT JOIN stock s ON ((s.storage_unit_id = u.id)))', 'LEFT JOIN stock s ON ((s.storage_unit_id = u.id)) LEFT JOIN public.room_load() x ON ((x.storage_unit_id = u.id)))',
    'JOIN lots l ON ((l.id = b.lot_id))', 'JOIN lots l ON ((l.id = b.lot_id AND l.company_id = any ((select public.visible_companies())::uuid[])))',
    'WHERE ((k.storage_unit_id = u.id)', 'WHERE ((k.storage_unit_id = u.id) AND k.company_id = any ((select public.visible_companies())::uuid[])'];
begin
  for i in 1 .. array_length(p, 1) by 2 loop
    if position(p[i] in v) = 0 then raise exception 'v_storage_rooms : version inattendue (%)', p[i]; end if;
    v := replace(v, p[i], p[i + 1]);
  end loop;
  execute 'create or replace view public.v_storage_rooms with (security_invoker = false, security_barrier = true) as ' || v;
end $$;

-- ─── 12. Le moteur, société par société ──────────────────────────────────────

-- La relance est au nom de la société à qui le client doit ; nos propres sociétés ne se relancent pas
select patch_fn('engine_findings()', '(select value from app_settings where key = ''company_name'')', '(select name from current_company())',
  'from v_client_balances b where b.overdue_xof > 0;', 'from v_client_balances b where b.overdue_xof > 0 and not b.is_company;',
  'from v_client_balances b where b.over_limit;', 'from v_client_balances b where b.over_limit and not b.is_company;');
select patch_fn('morning_point()', 'from v_client_balances where overdue_xof > 0', 'from v_client_balances where overdue_xof > 0 and not is_company');
select patch_fn('engine_scan_promises()', 'where i.client_id = n.client_id and', 'where i.client_id = n.client_id and i.company_id = coalesce(n.company_id, i.company_id) and',
  'left join v_client_balances b on b.client_id = c.id', 'left join v_client_company_balances b on b.client_id = c.id and b.company_id = n.company_id');

create function public.engine_findings_all() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_old text := coalesce(current_setting('depotek.view', true), ''); c companies; v jsonb; v_out jsonb := '[]';
begin
  for c in select * from companies order by is_default desc, code loop
    perform set_config('depotek.view', c.id::text, true);
    select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object('company_id', c.id, 'topic', f.topic ||
             case when not c.is_default and f.kind in ('rupture', 'reappro', 'creance', 'credit', 'caisse') then '@' || c.code else '' end)), '[]')
      into v from engine_findings() f where f.kind not in ('chambre', 'technique');
    v_out := v_out || v;
  end loop;
  perform set_config('depotek.view', '', true);
  select coalesce(jsonb_agg(to_jsonb(f)), '[]') into v from engine_findings() f where f.kind in ('chambre', 'technique');
  perform set_config('depotek.view', v_old, true);
  return v_out || v;
end $$;
select patch_fn('engine_scan()', E'  perform pg_advisory_xact_lock(hashtext(''engine_scan''));\n', E'  perform pg_advisory_xact_lock(hashtext(''engine_scan''));\n  perform set_config(''depotek.system'', ''on'', true);\n',
  'select coalesce(jsonb_agg(to_jsonb(f)), ''[]'') into v_f from engine_findings() f;', 'v_f := engine_findings_all();',
  'insert into tasks (kind, severity, title, body, action, link, audience, dedupe_key)', 'insert into tasks (company_id, kind, severity, title, body, action, link, audience, dedupe_key)',
  'select f.kind, f.severity, f.title, f.body, f.action, f.link, f.audience, f.topic', 'select f.company_id, f.kind, f.severity, f.title, f.body, f.action, f.link, f.audience, f.topic',
  'f(kind text, severity alert_level,', 'f(company_id uuid, kind text, severity alert_level,',
  E'  return v_n;\n', E'  perform set_config(''depotek.system'', '''', true);\n  return v_n;\n');

alter function public.generate_alerts() rename to generate_alerts_one;
create function public.tg_alert_key() returns trigger language plpgsql security definer set search_path = public as $$
declare c companies;
begin
  if nullif(current_setting('depotek.view', true), '') is not null then
    c := current_company();
    new.company_id := coalesce(new.company_id, c.id);
    if not c.is_default then new.dedupe_key := new.dedupe_key || '@' || c.code; end if;
  end if;
  return new;
end $$;
create trigger a_alert_key before insert on public.alerts for each row execute function public.tg_alert_key();
create function public.generate_alerts() returns integer language plpgsql security definer set search_path = public as $$
declare c uuid; n integer := 0;
begin
  for c in select id from companies loop
    perform set_config('depotek.view', c::text, true); n := n + generate_alerts_one();
  end loop;
  perform set_config('depotek.view', '', true);
  return n;
end $$;

/* Point du matin et briefing : chacun reçoit celui de ses sociétés */
do $$
declare v text := pg_get_functiondef('public.morning_point()'::regprocedure); a integer; b integer;
begin
  a := position('  if (now() at time zone' in v); b := position('  select coalesce(sum(overdue_xof), 0), count(*) into v_due' in v);
  if a = 0 or b = 0 then raise exception 'morning_point : version inattendue'; end if;
  execute replace(left(v, a - 1) || substr(v, b), 'public.morning_point()', 'public.morning_body()');
end $$;
create or replace function public.morning_point() returns jsonb language plpgsql security definer set search_path = public as $$
begin return morning_body(); end $$;
create function public.morning_points() returns jsonb language plpgsql security definer set search_path = public as $$
declare v_done date; p record; v jsonb; v_out jsonb := '[]';
begin
  if (now() at time zone 'Africa/Dakar')::time < '07:00' then return v_out; end if;
  perform pg_advisory_xact_lock(hashtext('morning_point'));
  select nullif(value, '')::date into v_done from app_settings where key = 'point_sent_on';
  if v_done >= current_date then return v_out; end if;
  insert into app_settings (key, value, updated_at) values ('point_sent_on', current_date::text, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  for p in select id from profiles where active and role in ('admin', 'manager', 'cfo') loop
    perform set_config('depotek.as_user', p.id::text, true); v := morning_body();
    if v is not null then v_out := v_out || (v || jsonb_build_object('user_id', p.id)); end if;
  end loop;
  perform set_config('depotek.as_user', '', true);
  return v_out;
end $$;
create function public.daily_briefing_for(p_user uuid, p_date date default current_date) returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not is_backend() then raise exception 'Non autorisé' using errcode = '42501'; end if;
  perform set_config('depotek.as_user', p_user::text, true); v := daily_briefing(p_date); perform set_config('depotek.as_user', '', true);
  return v;
end $$;
/* Qui prévenir d'une alerte : son rôle et sa société */
create function public.task_people(p_tasks uuid[]) returns table (task_id uuid, user_id uuid) language sql stable security definer set search_path = public as $$
  select t.id, p.id from tasks t join profiles p on p.active and (p.role = 'admin' or (p.role = any(t.audience)
      and (t.company_id = any(user_companies(p.id)) or (t.company_id is null and (t.kind = 'chambre' or exists (select 1 from documents d where d.task_id = t.id and d.uploaded_by = p.id))))))
   where t.id = any(p_tasks)
$$;

select patch_fn('decide_task(uuid,text,uuid,jsonb)', E'    v_uid := p_as_user;\n', E'    v_uid := p_as_user;\n    perform set_config(''depotek.as_user'', p_as_user::text, true);\n',
  E'  if not found then raise exception ''Tâche introuvable''; end if;\n', E'  if not found or not exists (select 1 from task_people(array[p_task]) x where x.user_id = v_uid) then raise exception ''Tâche introuvable''; end if;\n',
  'v_res := create_purchase_order(a->>''produit''', E'perform set_config(''depotek.view'', coalesce(t.company_id::text, ''''), true);\n      v_res := create_purchase_order(a->>''produit''',
  'a->>''fournisseur'', a->>''conteneur'', a->>''reference'');', 'a->>''fournisseur'', a->>''conteneur'', a->>''reference'', null, null, coalesce(nullif(a->>''societe'', ''''), company_code(t.company_id)));',
  'coalesce(nullif(a->>''mode'', ''''), ''autre'')::payment_method, a->>''reference'');', 'coalesce(nullif(a->>''mode'', ''''), ''autre'')::payment_method, a->>''reference'', coalesce(nullif(a->>''societe'', ''''), company_code(t.company_id)));');

-- Document validé sans société alors qu'il en faut une : la tâche reste ouverte, avec la question
select patch_fn('decide_task(uuid,text,uuid,jsonb)', 'a := coalesce(p_args, t.action->''args'', ''{}''::jsonb);', 'a := coalesce(t.action->''args'', ''{}''::jsonb) || coalesce(p_args, ''{}''::jsonb);',
  E'  begin\n    if v_tool is null then', E'  if t.company_id is null and coalesce(a->>''societe'', '''') = '''' then
    if v_tool = ''reception'' and array_length(my_companies(), 1) > 1 then raise exception ''À quelle société appartient cette marchandise ?''; end if;
    if v_tool = ''encaissement'' and (select count(*) from v_client_company_balances b join clients c on c.id = b.client_id where lower(c.name) = lower(a->>''client'') and b.balance_xof > 0) > 1 then raise exception ''Quelle société a reçu ce paiement ?''; end if;
  end if;
  begin\n    if v_tool is null then');

-- Une vente entre nos sociétés qu'on annule n'est pas une perte, ni un inventaire
select patch_fn('engine_scan()', 'where m.type in (''loss'', ''adjustment'') and m.qty < 0', 'where m.type in (''loss'', ''adjustment'') and m.qty < 0 and not (coalesce(m.reason, '''') like ''Annulation %'' and exists (select 1 from lot_origins o where o.lot_id = m.lot_id))');
select patch_fn('operations_day(date,integer)', 'then ''Vente annulée, remise en stock — ''', 'then case when qty < 0 then ''Achat annulé, retour à la société — '' else ''Vente annulée, remise en stock — '' end');

-- ─── 13. Totaux : une vente entre nos sociétés ne compte pas deux fois ───────

/* Vendeur et acheteur sont tous deux dans ce qu'on regarde : pour le total, il ne s'est rien vendu */
create function public.is_internal(p_to uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_to = any(visible_companies()), false)
$$;
/* Coût d'un lot pour le total : celui d'origine quand la société qui l'a importé est aussi dans ce qu'on regarde */
create function public.group_cost(p_lot uuid, p_cost numeric) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select o.group_cost_xof from lot_origins o where o.lot_id = p_lot and o.company_id = any(visible_companies())), p_cost)
$$;
select patch_fn('sales_summary(date,date)', 'il.line_total_xof as revenue, coalesce(il.cost_xof, 0) as cost', 'il.line_total_xof as revenue, round(coalesce(group_cost(il.lot_id, il.cost_xof / nullif(il.qty, 0)) * il.qty, 0)) as cost',
  'where i.kind = ''vente'' and i.status <> ''annulee''', 'where i.kind = ''vente'' and i.status <> ''annulee'' and not is_internal(i.to_company_id)',
  'where paid_at::date between p_from and p_to)', 'where paid_at::date between p_from and p_to and not exists (select 1 from invoices z where z.id = invoice_id and is_internal(z.to_company_id)))');
select patch_fn('operations_day(date,integer)', 'i.total_xof, i.created_by,', 'i.total_xof, i.created_by, is_internal(i.to_company_id) as interne,',
  '(select count(*) from sales)', '(select count(*) from sales where not interne)', 'sum(total_xof), 0) from sales)', 'sum(total_xof), 0) from sales where not interne)',
  'sum(il.line_total_xof - coalesce(il.cost_xof, 0))', 'sum(il.line_total_xof - round(coalesce(group_cost(il.lot_id, il.cost_xof / nullif(il.qty, 0)) * il.qty, 0)))',
  'in (select id from sales)', 'in (select id from sales where not interne)', '(select coalesce(sum(qty), 0) from sales)', '(select coalesce(sum(qty), 0) from sales where not interne)',
  'm.created_by, m.transfer_ref,', 'm.created_by, m.transfer_ref, exists (select 1 from lot_origins o where o.lot_id = m.lot_id and o.company_id = any(visible_companies())) as interne,',
  '(select count(*) from moves where type = ''entry'')', '(select count(*) from moves where type = ''entry'' and not interne)', '(select coalesce(sum(qty), 0) from moves where type = ''entry'')', '(select coalesce(sum(qty), 0) from moves where type = ''entry'' and not interne)',
  'c.name as client, i.number', 'c.name as client, i.number, is_internal(i.to_company_id) as interne', '(select coalesce(sum(amount_xof), 0) from pays)', '(select coalesce(sum(amount_xof), 0) from pays where not interne)');
select patch_fn('daily_briefing(date)', '(select coalesce(sum(balance_xof), 0) from v_client_balances)', '(select coalesce(sum(balance_xof), 0) from v_receivables where not is_internal(to_company_id))',
  '(select coalesce(sum(overdue_xof), 0) from v_client_balances)', '(select coalesce(sum(balance_xof), 0) from v_receivables where days_overdue > 0 and not is_internal(to_company_id))',
  'from v_client_balances where balance_xof > 0', 'from v_client_balances where balance_xof > 0 and not is_company');

/* Vue groupe, pour la direction : chaque société, puis le total sans ce qu'elles se vendent et se doivent entre elles */
create function public.group_view() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_old text := coalesce(current_setting('depotek.view', true), ''); c companies; r jsonb; v_out jsonb := '[]'; v_month date := date_trunc('month', current_date)::date; v_last cash_closings;
begin
  perform require_role('admin');
  if not all_access() then raise exception 'Réservé à la direction' using errcode = '42501'; end if;
  for c in select * from companies where active order by is_default desc, code loop
    perform set_config('depotek.view', c.id::text, true);
    select * into v_last from cash_closings where company_id = c.id order by day desc limit 1;
    r := jsonb_build_object('code', c.code, 'name', c.name, 'ready', c.is_default or c.ready,
      'stock_xof', (select coalesce(sum(b.quantity * coalesce(l.cost_unit_xof, 0)), 0)::bigint from vu_stock_balances b join lots l on l.id = b.lot_id where l.owner_client_id is null),
      'stock_group_xof', (select coalesce(sum(b.quantity * coalesce(o.group_cost_xof, l.cost_unit_xof, 0)), 0)::bigint from vu_stock_balances b join lots l on l.id = b.lot_id left join lot_origins o on o.lot_id = l.id where l.owner_client_id is null),
      'sales_xof', (select coalesce(sum(total_xof), 0)::bigint from vu_invoices where status <> 'annulee' and issue_date >= v_month),
      'sales_internal_xof', (select coalesce(sum(total_xof), 0)::bigint from vu_invoices where status <> 'annulee' and issue_date >= v_month and to_company_id is not null),
      'due_xof', (select coalesce(sum(total_xof - paid_xof), 0)::bigint from vu_invoices where status in ('emise', 'partielle')),
      'due_internal_xof', (select coalesce(sum(total_xof - paid_xof), 0)::bigint from vu_invoices where status in ('emise', 'partielle') and to_company_id is not null),
      'overdue_xof', (select coalesce(sum(total_xof - paid_xof), 0)::bigint from vu_invoices where status in ('emise', 'partielle') and due_date < current_date and to_company_id is null),
      -- Espèces : la dernière caisse comptée, plus ce qui est entré depuis
      'cash_xof', coalesce(v_last.counted_xof, 0) + (select coalesce(sum(x.amount_xof), 0)::bigint from generate_series(coalesce(v_last.day + 1, current_date - 30), current_date, interval '1 day') g(d) cross join lateral cash_receipts(g.d::date) x where x.method = 'especes' and not x.demo),
      'cash_day', v_last.day);
    v_out := v_out || r;
  end loop;
  perform set_config('depotek.view', v_old, true);
  return jsonb_build_object('month', v_month, 'companies', v_out,
    'total', (select jsonb_build_object('stock_xof', sum((x->>'stock_group_xof')::bigint), 'sales_xof', sum((x->>'sales_xof')::bigint - (x->>'sales_internal_xof')::bigint),
       'due_xof', sum((x->>'due_xof')::bigint - (x->>'due_internal_xof')::bigint), 'overdue_xof', sum((x->>'overdue_xof')::bigint), 'cash_xof', sum((x->>'cash_xof')::bigint)) from jsonb_array_elements(v_out) x),
    'between', (select coalesce(jsonb_agg(jsonb_build_object('from', company_code(z.to_company_id), 'to', company_code(z.company_id), 'balance_xof', z.b, 'invoices', z.n) order by z.b desc), '[]')
       from (select company_id, to_company_id, sum(total_xof - paid_xof)::bigint b, count(*) n from invoices where status in ('emise', 'partielle') and to_company_id is not null group by 1, 2) z));
end $$;

-- ─── 14. Nos sociétés sont aussi clientes l'une de l'autre ───────────────────

create function public.sync_company_clients() returns void language plpgsql security definer set search_path = public as $$
declare c companies;
begin
  if (select count(*) from companies where active) < 2 then return; end if;
  perform set_config('depotek.link', 'on', true);
  for c in select * from companies where active and name <> '' loop
    if exists (select 1 from clients where company_id = c.id) then
      update clients set name = c.name where company_id = c.id and name <> c.name and not exists (select 1 from clients x where lower(x.name) = lower(c.name) and x.company_id is distinct from c.id);
    elsif exists (select 1 from clients where lower(name) = lower(c.name)) then update clients set company_id = c.id where lower(name) = lower(c.name);
    else insert into clients (name, company_id, credit_limit_xof, payment_terms_days) values (c.name, c.id, 0, 30); end if;
  end loop;
  perform set_config('depotek.link', '', true);
end $$;
select patch_fn('save_company(uuid,text,jsonb,boolean)', E'  perform set_config(''depotek.company_save'', '''', true);\n', E'  perform set_config(''depotek.company_save'', '''', true);\n  perform sync_company_clients();\n',
  -- Une deuxième société arrive : l'équipe reste où elle travaillait, la direction ouvre la nouvelle à qui elle veut
  E'  if p_id is null then\n    insert into companies', E'  if p_id is null then\n    if (select count(*) from companies) = 1 then insert into company_members select p.id, y.id from profiles p cross join companies y where p.active and p.role <> ''admin'' on conflict do nothing; end if;\n    insert into companies');

/* Un client déjà connu d'une autre société : il devient aussi celui de la mienne, sans doublon */
create or replace function public.create_client(p_name text, p_phone text default null, p_type client_type default 'grossiste', p_credit_limit_xof bigint default 0, p_payment_terms_days integer default 0, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; v uuid[] := my_companies();
begin
  perform require_role('manager', 'cfo');
  select id into v_id from clients c where lower(c.name) = lower(trim(p_name)) and not exists (select 1 from vu_clients m where m.id = c.id);
  if v_id is not null then
    perform set_config('depotek.link', 'on', true);
    update clients set company_ids = (select array_agg(distinct x) from unnest(company_ids || v) x), active = true where id = v_id;
    perform set_config('depotek.link', '', true);
    return jsonb_build_object('client_id', v_id, 'name', trim(p_name));
  end if;
  insert into clients (name, phone, type, credit_limit_xof, payment_terms_days, notes, created_by)
  values (trim(p_name), p_phone, p_type, p_credit_limit_xof, p_payment_terms_days, p_notes, acting_user()) returning id into v_id;
  return jsonb_build_object('client_id', v_id, 'name', trim(p_name));
end $$;

-- L'équipe : les sociétés de chacun, vues par la direction
drop function public.team();
create function public.team() returns table (id uuid, full_name text, role user_role, active boolean, avatar_url text, depot text, email text, last_sign_in_at timestamptz, last_seen_at timestamptz, created_at timestamptz, provider text, companies text[])
language plpgsql stable security definer set search_path = public as $$
declare v_admin boolean := public.has_role('admin');
begin
  if not public.is_member() then raise exception 'Compte en attente de validation'; end if;
  return query
    select p.id, p.full_name, p.role, p.active, p.avatar_url, d.name,
           case when v_admin or p.id = auth.uid() then p.email end,
           case when v_admin or p.id = auth.uid() then u.last_sign_in_at end,
           case when v_admin or p.id = auth.uid() then p.last_seen_at end,
           p.created_at,
           case when v_admin or p.id = auth.uid() then u.raw_app_meta_data->>'provider' end,
           case when v_admin or p.id = auth.uid() then (select coalesce(array_agg(c.code order by c.is_default desc, c.code), '{}') from public.companies c where c.active and c.id = any(user_companies(p.id))) end
      from profiles p join auth.users u on u.id = p.id left join depots d on d.id = p.depot_id
     where (p.active or v_admin) and shares_company(p.id)
     order by p.active desc, (p.role = 'admin') desc, (p.role = 'manager') desc, p.full_name;
end $$;

select patch_fn('rep_post(jsonb)', 'insert into rep_accounts(name,ceiling,author) values(trim(p->>''name'')', 'insert into rep_accounts(company_id,name,ceiling,author) values(goods_company(p->>''company'',''ce commercial''),trim(p->>''name'')');
select patch_fn('rep_snapshot()', 'jsonb_build_object(''id'',id,''name'',name,''ceiling'',ceiling)', 'jsonb_build_object(''id'',id,''name'',name,''ceiling'',ceiling,''company'',company_code(company_id))',
  'jsonb_build_object(''lot'',lo.id,', 'jsonb_build_object(''company'',company_code(lo.company_id),''lot'',lo.id,');

-- La démo reste à la société d'origine
select patch_fn('demo_seed()', E'\nbegin\n', E'\nbegin\n  perform set_config(''depotek.view'', (select id from companies where is_default)::text, true);\n');

-- ─── 15. Qui peut appeler quoi ───────────────────────────────────────────────

do $$
declare r record;
begin
  for r in select p.oid::regprocedure::text as f, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
      'goods_company', 'company_code', 'tg_company_guard', 'tg_link_company', 'tg_new_name', 'tg_rep_company', 'tg_topic_company', 'tg_paper_company', 'tg_alert_key', 'tg_invoice_company', 'stock_holders', 'sale_split', 'sale_quote_all',
      'receive_between', 'rent_room_internal', 'engine_findings_all', 'engine_findings', 'generate_alerts', 'generate_alerts_one', 'morning_body', 'morning_point', 'morning_points', 'daily_briefing_for', 'task_people', 'is_internal', 'group_cost', 'sync_company_clients', 'cash_receipts') loop
    execute format('revoke all on function %s from public, anon, authenticated', r.f);
    execute format('grant execute on function %s to service_role', r.f);
  end loop;
  for r in select p.oid::regprocedure::text as f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
      'set_member_companies', 'set_lot_company', 'sale_quote', 'create_sale', 'dispatch_fefo', 'transfer_stock', 'rent_room', 'record_client_payment', 'cash_day', 'close_cash', 'group_view', 'team', 'create_client', 'room_load',
      'visible_companies', 'my_companies', 'all_access', 'sees', 'acting_user') loop
    execute format('revoke all on function %s from public, anon', r.f);
    execute format('grant execute on function %s to authenticated, service_role', r.f);
  end loop;
end $$;
select sync_company_clients();
