-- Cumulative declarations on a lot, not payments or journal entries.
create table public.lot_reviews (
  revision bigint generated always as identity primary key,
  lot_id uuid not null references public.lots(id),
  owner_name text not null check (length(trim(owner_name)) between 1 and 60),
  payer text not null check (length(trim(payer)) between 1 and 60),
  expected numeric(14,3) not null check (expected > 0),
  fees bigint not null check (fees between 0 and 999999999999),
  evidence text not null check (length(trim(evidence)) between 1 and 180),
  author uuid not null references auth.users(id),
  recorded timestamptz not null default now()
);
create index lot_reviews_latest on public.lot_reviews(lot_id, revision desc);
alter table public.lot_reviews enable row level security;
revoke all on public.lot_reviews from public, anon, authenticated;

create function public.review_lot(p_id uuid,p_revision bigint,p_owner text,p_payer text,p_expected numeric,p_fees bigint,p_evidence text)
returns void language plpgsql security definer set search_path = public,pg_temp as $$
begin
  if auth.uid() is null or not public.has_role('cfo') then raise exception 'Accès finance requis'; end if;
  perform 1 from public.lots where id=p_id and owner_client_id is null for update;
  if not found then raise exception 'Lot indisponible'; end if;
  if p_revision is distinct from coalesce((select max(revision) from public.lot_reviews where lot_id=p_id),0)
    then raise exception 'Dossier modifié. Actualisez avant de reprendre.'; end if;
  insert into public.lot_reviews(lot_id,owner_name,payer,expected,fees,evidence,author)
  values(p_id,upper(trim(p_owner)),upper(trim(p_payer)),p_expected,p_fees,trim(p_evidence),auth.uid());
end $$;

create function public.pilot_snapshot() returns jsonb language plpgsql stable security definer
set search_path = public,pg_temp as $$
begin
  if auth.uid() is null or not public.has_role('cfo','manager') then raise exception 'Accès refusé'; end if;
  return (
    with receipts as (
      select invoice_id,sum(amount_xof) received,jsonb_agg(jsonb_build_object(
        'date',paid_at,'method',method,'ref',reference,'amount',amount_xof
      ) order by paid_at,id) entries from public.payments group by invoice_id
    ), items as (
      select i.id, i.number, i.total_xof, i.paid_xof, i.due_date, c.name,
             il.lot_id, sum(il.qty) qty, sum(il.line_total_xof) amount
      from public.invoices i join public.invoice_lines il on il.invoice_id=i.id
      join public.clients c on c.id=i.client_id
      where i.status in ('emise','partielle','payee') and i.kind='vente'
      group by i.id,c.name,il.lot_id
    ), parts as (
      select *,sum(amount) over(partition by id order by lot_id) cumulative,
             sum(amount) over(partition by id) check_total,
             count(*) over(partition by id)>1 shared from items
    ), sales as (
      select lot_id,jsonb_agg(jsonb_build_object('ref',number,'client',name,'due',due_date,
        'qty',qty,'amount',amount,'shared',shared,
        -- Difference of rounded cumulative shares conserves the exact invoice payment.
        'receipts',coalesce(entries,'[]'),
        'paid',case when coalesce(received,0)=paid_xof and check_total=total_xof and paid_xof<=total_xof then
          case when total_xof=0 then 0 else round(cumulative*paid_xof/total_xof)
            -round((cumulative-amount)*paid_xof/total_xof) end end
      ) order by due_date,number) lines from parts left join receipts on receipts.invoice_id=parts.id group by lot_id
    ), balances as (select lot_id,sum(quantity) qty from public.stock_balances group by lot_id),
    history as (
      select r.lot_id,jsonb_agg(jsonb_build_object('revision',r.revision,'owner',r.owner_name,
        'payer',r.payer,'fees',r.fees,'expected',r.expected,'evidence',r.evidence,
        'date',r.recorded,'by',p.full_name) order by r.revision desc) reviews
      from public.lot_reviews r join public.profiles p on p.id=r.author group by r.lot_id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',l.id,'lot',l.lot_number,'product',p.name,'unit',p.unit_type,'supplier',s.name,
      'container',l.container_no,'invoice',l.invoice_ref,'expiry',l.expiry_date,
      'received',l.original_qty,'cost',l.cost_unit_xof,'stock',coalesce(b.qty,0),
      'sales',coalesce(a.lines,'[]'),'reviews',coalesce(h.reviews,'[]')
    ) order by l.created_at desc),'[]')
    from public.lots l join public.products p on p.id=l.product_id
    left join public.suppliers s on s.id=l.supplier_id
    left join balances b on b.lot_id=l.id left join sales a on a.lot_id=l.id
    left join history h on h.lot_id=l.id where l.owner_client_id is null
  );
end $$;
revoke all on function public.pilot_snapshot(),public.review_lot(uuid,bigint,text,text,numeric,bigint,text) from public,anon;
grant execute on function public.pilot_snapshot(),public.review_lot(uuid,bigint,text,text,numeric,bigint,text) to authenticated;
