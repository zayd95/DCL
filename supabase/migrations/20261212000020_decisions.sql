-- Extend the restricted lot snapshot without exposing client records.
create or replace function public.pilot_snapshot() returns jsonb language plpgsql stable security definer
set search_path = public,pg_temp as $$
begin
  if auth.uid() is null or not public.has_role('cfo','manager') then raise exception 'Accès refusé'; end if;
  return (
    with receipts as (
      select invoice_id,bool_or(paid_at>now()) future_payment,sum(amount_xof) received,jsonb_agg(jsonb_build_object(
        'date',paid_at,'method',method,'ref',reference,'amount',amount_xof
      ) order by paid_at,id) entries from public.payments group by invoice_id
    ), totals as (
      select invoice_id,sum(line_total_xof) as billed from public.invoice_lines group by invoice_id
    ), risk as (
      select i.client_id, bool_or(
        i.paid_xof <> coalesce(r.received,0) or i.paid_xof > i.total_xof
        or (i.paid_xof < i.total_xof and i.due_date < (now() at time zone 'Africa/Dakar')::date)
        or i.issue_date > (now() at time zone 'Africa/Dakar')::date
        or coalesce(r.future_payment,false) or coalesce(t.billed,0) <> i.total_xof
      ) as blocked
      from invoices i left join receipts r on r.invoice_id=i.id left join totals t on t.invoice_id=i.id
      where i.status in ('emise','partielle','payee') group by i.client_id
    ), identities as (
      select id, active and count(*) over(partition by lower(trim(name)))=1 as identifiable
      from clients
    ), items as (
      select i.id, i.number, i.total_xof, i.paid_xof, i.due_date, i.issue_date,i.client_id,c.name,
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
        'clientId',parts.client_id,'issued',issue_date,'uniqueClient',identifiable,
        'settled',paid_xof=total_xof,
        'eligible',identifiable and not coalesce(blocked,true),
        'qty',qty,'amount',amount,'shared',shared,
        -- Difference of rounded cumulative shares conserves the exact invoice payment.
        'receipts',coalesce(entries,'[]'),
        'paid',case when not coalesce(future_payment,false) and issue_date <= (now() at time zone 'Africa/Dakar')::date and coalesce(received,0)=paid_xof and check_total=total_xof and paid_xof<=total_xof then
          case when total_xof=0 then 0 else round(cumulative*paid_xof/total_xof)
            -round((cumulative-amount)*paid_xof/total_xof) end end
      ) order by due_date,number) lines from parts join identities on identities.id=parts.client_id join risk on risk.client_id=parts.client_id left join receipts on receipts.invoice_id=parts.id group by lot_id
    ), balances as (select lot_id,sum(quantity) qty from public.stock_balances group by lot_id),
    history as (
      select r.lot_id,jsonb_agg(jsonb_build_object('revision',r.revision,'owner',r.owner_name,
        'payer',r.payer,'fees',r.fees,'expected',r.expected,'evidence',r.evidence,
        'date',r.recorded,'by',p.full_name) order by r.revision desc) reviews
      from public.lot_reviews r join public.profiles p on p.id=r.author group by r.lot_id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',l.id,'lot',l.lot_number,'product',p.name,'productId',p.id,'unit',p.unit_type,'supplier',s.name,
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
