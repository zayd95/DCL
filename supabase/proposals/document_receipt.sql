-- Candidate only. Loaded by isolated PGlite, outside automatic migrations.
-- A physical delivery needs a unique reference and new lots, even on retry.
create table public.document_receipts(
  reference text primary key, payload jsonb not null, result jsonb,
  actor uuid not null references public.profiles(id), created_at timestamptz not null default now()
);
alter table public.document_receipts enable row level security;
revoke all on public.document_receipts from public,anon,authenticated;

create function public.confirm_document_receipt(p_reference text,p_depot text,p_lines jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  ref text := upper(trim(p_reference));
  prior public.document_receipts;
  payload_in jsonb := jsonb_build_object('depot',p_depot,'lines',p_lines);
  line record;
  prod public.products;
  total integer := 0;
  answer jsonb;
begin
  if public.direction_mode() is null or not public.has_role('manager') then raise exception 'Accès refusé'; end if;
  if ref is null or ref !~ '^[A-Z0-9][A-Z0-9/._-]{2,49}$' or
     not exists(select from public.depots where active and code=p_depot) or
     jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 40
    then raise exception 'Vérifie la référence, le dépôt et les lots.'; end if;
  insert into public.document_receipts(reference,payload,actor) values(ref,payload_in,auth.uid()) on conflict do nothing;
  if not found then
    select * into strict prior from public.document_receipts where reference=ref;
    if prior.payload<>payload_in then raise exception 'Référence déjà utilisée. Vérifie le journal.'; end if;
    return prior.result || '{"duplicate":true}'::jsonb;
  end if;
  for line in select * from jsonb_to_recordset(p_lines) as t(product text,lot text,expected int,received int,expiry date) order by product,lot loop
    select * into strict prod from public.products where active and sku=line.product and unit_type='carton';
    if coalesce(line.lot,'') !~ '^[A-Z0-9][A-Z0-9/._-]{0,63}$' or
       coalesce(line.received,0) not between 1 and 1000000 or
       coalesce(line.expected,0) not between 1 and 1000000 or line.expiry is null
      then raise exception 'Lot, quantité ou DLC invalide.'; end if;
    perform pg_advisory_xact_lock(hashtext(prod.id::text),hashtext(line.lot));
    if exists(select from public.lots where product_id=prod.id and upper(trim(lot_number))=line.lot)
      then raise exception 'Lot existant. Vérifie le journal avant toute autre réception.'; end if;
    perform public.receive_lot(p_product=>prod.sku,p_qty=>line.received,p_lot_number=>line.lot,
      p_depot=>p_depot,p_expiry_date=>line.expiry,p_invoice_ref=>ref);
    total:=total+line.received;
  end loop;
  answer:=jsonb_build_object('received',total,'duplicate',false);
  update public.document_receipts set result=answer where reference=ref;
  return answer;
end $$;
revoke all on function public.confirm_document_receipt(text,text,jsonb) from public,anon;
grant execute on function public.confirm_document_receipt(text,text,jsonb) to authenticated;
