-- Pending approval. Each submission key belongs to one user and one immutable payload.
create table public.confirmed_operations(
  actor uuid not null references public.profiles(id),
  request_id uuid not null,
  operation text not null,
  payload jsonb not null,
  result jsonb,
  primary key(actor,request_id)
);
alter table public.confirmed_operations enable row level security;
revoke all on public.confirmed_operations from public,anon,authenticated;

create function public.confirm_operation_once(p_id uuid,p_kind text,p_values jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  prior public.confirmed_operations;
  v jsonb := p_values;
  answer jsonb;
begin
  if p_kind='payment' then perform public.require_role('manager','cfo');
  elsif p_kind in ('sale','transfer') then perform public.require_role('manager','magasinier');
  else raise exception 'Action inconnue'; end if;
  if auth.uid() is null or jsonb_typeof(v) is distinct from 'object' then raise exception 'Confirmation invalide'; end if;
  insert into public.confirmed_operations(actor,request_id,operation,payload)
    values(auth.uid(),p_id,p_kind,v) on conflict do nothing;
  if not found then
    select * into strict prior from public.confirmed_operations where actor=auth.uid() and request_id=p_id;
    if prior.operation<>p_kind or prior.payload<>v then raise exception 'Demande déjà traitée avec un contenu différent. Vérifie le journal.'; end if;
    return prior.result;
  end if;
  if p_kind='sale' then
    answer:=public.create_sale(v->>'client',v->'lines',v->>'depot',(v->>'days')::integer,coalesce((v->>'force')::boolean,false),v->>'notes');
  elsif p_kind='transfer' then
    answer:=public.transfer_stock(v->>'product',(v->>'qty')::numeric,v->>'from',v->>'to',v->>'room');
  else
    answer:=public.record_client_payment(v->>'client',(v->>'amount')::bigint,(v->>'method')::public.payment_method,v->>'ref');
  end if;
  update public.confirmed_operations set result=answer where actor=auth.uid() and request_id=p_id;
  return answer;
end $$;
revoke all on function public.confirm_operation_once(uuid,text,jsonb) from public,anon;
grant execute on function public.confirm_operation_once(uuid,text,jsonb) to authenticated;

-- Legal identity must be confirmed per invoice. No backfill or default entity.
create table public.invoice_print_identity(
 invoice_id uuid primary key references public.invoices(id),
 issuer text not null check(length(trim(issuer)) between 1 and 80),
 customer text not null check(length(trim(customer)) between 1 and 120),
 logo_png text not null check(length(logo_png) between 32 and 500000 and logo_png like 'data:image/png;base64,%')
);
alter table public.invoice_print_identity enable row level security;
revoke all on public.invoice_print_identity from public,anon,authenticated;
create policy invoice_identity_read on public.invoice_print_identity for select to authenticated
 using(public.has_role('manager','cfo'));
grant select on public.invoice_print_identity to authenticated;
