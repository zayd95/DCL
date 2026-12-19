-- One final warehouse count per container. Legacy and partial receipts must be reconciled separately.
create table public.container_receipts (
  container_no text primary key,
  bill_of_lading text not null,
  depot_id uuid not null references public.depots(id),
  payload jsonb not null,
  result jsonb,
  created_at timestamptz not null default now(),
  created_by uuid not null references public.profiles(id)
);
alter table public.container_receipts enable row level security;
revoke all on public.container_receipts from public, anon, authenticated;

create function public.confirm_container_receipt(p_container text, p_bl text, p_depot text, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  c text:=upper(regexp_replace(trim(p_container),'[[:space:]]','','g'));
  bl text:=upper(trim(p_bl));
  depot public.depots;
  item record;
  prod_row public.products;
  r public.container_receipts;
  normalized jsonb;
  rows_out jsonb:='[]'::jsonb;
  result_out jsonb;
  actual jsonb;
  total_expected bigint:=0;
  total_received bigint:=0;
begin
  if auth.uid() is null or not public.has_role('magasinier','manager') then raise exception 'Accès réception requis'; end if;
  if c is null or c !~ '^[A-Z]{4}[0-9]{7}$' then raise exception 'N° conteneur invalide'; end if;
  if bl is null or bl !~ '^[A-Z0-9][A-Z0-9/._-]{2,49}$' then raise exception 'B/L invalide'; end if;
  if nullif(trim(p_depot),'') is null then raise exception 'Dépôt obligatoire'; end if;
  depot:=public.resolve_depot(p_depot);
  if not public.has_role('manager') and not exists(
    select 1 from public.profiles where id=auth.uid() and depot_id=depot.id
  ) then raise exception 'Dépôt non attribué à ce compte'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Lignes de comptage requises'; end if;
  if jsonb_array_length(p_lines) not between 1 and 40 then raise exception 'Indiquez 1 à 40 lignes'; end if;
  for item in select * from jsonb_to_recordset(p_lines) as x(product text,lot text,expected integer,received integer,expiry date) loop
    if nullif(trim(item.product),'') is null or trim(coalesce(item.lot,'')) !~ '^[A-Za-z0-9][A-Za-z0-9/._-]{0,63}$'
      or item.expected is null or item.received is null
      or item.expected not between 0 and 1000000 or item.received not between 0 and 1000000
      or (item.expected=0 and item.received=0)
    then raise exception 'Produit, lot ou comptage invalide'; end if;
    if item.received>0 and item.expiry is null then raise exception 'DLC requise pour un lot reçu'; end if;
  end loop;

  select jsonb_agg(jsonb_build_object('product',upper(trim(product)),'lot',upper(trim(lot)),
    'expected',expected,'received',received,'expiry',expiry) order by upper(trim(product)),upper(trim(lot)))
    into normalized from jsonb_to_recordset(p_lines) as x(product text,lot text,expected integer,received integer,expiry date);
  if exists(select 1 from jsonb_to_recordset(normalized) as x(product text,lot text) group by product,lot having count(*)>1)
    then raise exception 'Lot saisi deux fois pour ce produit'; end if;

  insert into public.container_receipts(container_no,bill_of_lading,depot_id,payload,created_by)
    values(c,bl,depot.id,normalized,auth.uid()) on conflict(container_no) do nothing;
  if not found then
    select * into r from public.container_receipts where container_no=c for update;
    if r.bill_of_lading is distinct from bl or r.depot_id is distinct from depot.id or r.payload is distinct from normalized
      then raise exception 'Conteneur déjà réceptionné avec une fiche différente. Aucun stock modifié.'; end if;
    return r.result || jsonb_build_object('duplicate',true);
  end if;
  if exists(select 1 from public.lots where upper(regexp_replace(trim(container_no),'[[:space:]]','','g'))=c)
    then raise exception 'Ce conteneur a déjà des lots dans le stock. Rapprochement manuel requis.'; end if;
  for item in select * from jsonb_to_recordset(normalized) as x(product text,lot text,expected integer,received integer,expiry date)
      order by product,lot loop
    select * into prod_row from public.products pp where upper(pp.sku)=item.product;
    if prod_row.id is null or prod_row.unit_type::text <> 'carton' then raise exception 'SKU carton introuvable : %',item.product; end if;
    perform pg_advisory_xact_lock(hashtext(prod_row.id::text),hashtext(item.lot));
    if exists(select 1 from public.lots where product_id=prod_row.id and upper(trim(lot_number))=item.lot)
      then raise exception 'Ce code lot existe déjà pour ce produit. Rapprochement manuel requis.'; end if;
    actual:=null;
    if item.received>0 then
      actual:=public.receive_lot(p_product=>prod_row.sku,p_qty=>item.received,p_lot_number=>item.lot,
        p_depot=>depot.code,p_expiry_date=>item.expiry,p_container_no=>c);
    end if;
    rows_out:=rows_out||jsonb_build_array(jsonb_build_object('product',prod_row.sku,'lot',item.lot,'lot_id',actual->'lot_id',
      'expected',item.expected,'received',item.received,'difference',item.received-item.expected));
    total_expected:=total_expected+item.expected;
    total_received:=total_received+item.received;
  end loop;
  result_out:=jsonb_build_object('container',c,'bl',bl,'depot',depot.code,'expected',total_expected,
    'received',total_received,'difference',total_received-total_expected,'lines',rows_out,'duplicate',false);
  update public.container_receipts set result=result_out where container_no=c;
  return result_out;
end $$;
revoke all on function public.confirm_container_receipt(text,text,text,jsonb) from public, anon;
grant execute on function public.confirm_container_receipt(text,text,text,jsonb) to authenticated;
