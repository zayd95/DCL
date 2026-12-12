-- Sous-journal ODS distinct du circuit des factures clients.
create table public.rep_accounts (
 id uuid primary key default gen_random_uuid(),
 name text not null check(length(trim(name)) between 1 and 100),
 ceiling bigint not null default 0 check(ceiling>=0),
 author uuid not null references auth.users
);
create unique index rep_name on public.rep_accounts(lower(trim(name)));
create table public.rep_events (
 id bigint generated always as identity primary key,
 account uuid not null references public.rep_accounts,
 kind text not null check(kind in ('credit','deposit','sold','return','cash','opening','advance')),
 ref text not null check(length(trim(ref)) between 1 and 100),
 parent bigint references public.rep_events,
 lot uuid references public.lots, depot uuid references public.depots,
 qty integer not null default 0, price bigint not null default 0,
 amount bigint not null default 0, due date, method public.payment_method,
 author uuid not null references auth.users, stamp timestamptz not null default clock_timestamp()
);
create unique index rep_receipt on public.rep_events(account,lower(trim(ref)));
create index rep_parent on public.rep_events(parent);
alter table public.rep_accounts enable row level security;
alter table public.rep_events enable row level security;
revoke all on public.rep_accounts,public.rep_events from public,anon,authenticated;

-- FIFO by posting order, so later debits never absorb already assigned receipts.
create view public.rep_entries with (security_invoker=true) as
with ledger as (
 select e.*,sum(amount) over(partition by account order by id) balance,
 -sum(least(0,amount)) over(partition by account) funds,
 coalesce(sum(greatest(amount,0)) over(partition by account order by id rows between unbounded preceding and 1 preceding),0) prior
 from public.rep_events e
)
select ledger.*,greatest(0,amount-greatest(0,funds-prior)) outstanding,
 case when kind='deposit' then qty-coalesce((select sum(x.qty) from public.rep_events x where x.parent=ledger.id),0) else 0 end held
from ledger;
revoke all on public.rep_entries from public,anon,authenticated;

create function public.rep_post(p jsonb) returns uuid language plpgsql security definer
set search_path=public,pg_temp as $$
declare
 a rep_accounts; src rep_events; k text:=p->>'kind'; n int; price bigint; value bigint:=0;
 d uuid; l uuid; deadline date; method payment_method; available numeric; used numeric;
 ticket text:=trim(p->>'ref'); today date:=(now() at time zone 'Africa/Dakar')::date;
begin
 if auth.uid() is null or not public.has_role('manager','cfo') then raise exception 'Accès refusé'; end if;
 if k='create' then
   insert into rep_accounts(name,ceiling,author) values(trim(p->>'name'),coalesce((p->>'ceiling')::bigint,0),auth.uid()) returning * into a;
   return a.id;
 end if;
 select * into strict a from rep_accounts where id=(p->>'account')::uuid for update;
 if coalesce(ticket,'')='' then raise exception 'Référence obligatoire'; end if;
 if exists(select from rep_events where account=a.id and lower(ref)=lower(ticket)) then raise exception 'Référence déjà enregistrée'; end if;
 if k in ('opening','advance','cash') then
   if k<>'cash' and exists(select from rep_events where account=a.id) then raise exception 'Ouverture réservée à un compte vierge'; end if;
   value:=(p->>'amount')::bigint;
   if value is null or value<=0 then raise exception 'Montant invalide'; end if;
   if k='cash' then
     method:=(p->>'method')::payment_method;
     if method is null then raise exception 'Mode requis'; end if;
   end if;
   if k<>'opening' then value:=-value; end if;
 elsif k in ('credit','deposit','sold','return') then
   n:=(p->>'qty')::int;
   if n is null or n<=0 then raise exception 'Quantité invalide'; end if;
   if k in ('sold','return') then
     select * into strict src from rep_events where account=a.id and id=(p->>'parent')::bigint and kind='deposit';
     if n>src.qty-(select coalesce(sum(qty),0) from rep_events where parent=src.id) then raise exception 'Solde confié insuffisant'; end if;
     price:=src.price; d:=src.depot; l:=src.lot;
   else
     price:=(p->>'price')::bigint;
     if price is null or price<=0 then raise exception 'Prix requis'; end if;
     d:=(p->>'depot')::uuid; l:=(p->>'lot')::uuid;
     select b.quantity into available from stock_balances b join lots lo on lo.id=b.lot_id
       join products pr on pr.id=lo.product_id join depots dp on dp.id=b.depot_id
       where b.depot_id=d and b.lot_id=l and lo.owner_client_id is null and pr.unit_type='carton'
       and dp.active and pr.active and (lo.expiry_date is null or lo.expiry_date>today) for update of b;
     if available is null or n>available then raise exception 'Lot indisponible ou stock insuffisant'; end if;
     select coalesce(sum(e.amount+e.held*e.price),0) into used from public.rep_entries e where e.account=a.id;
     if a.ceiling>0 and used+n::numeric*price>a.ceiling then raise exception 'Plafond dépassé, cartons confiés inclus'; end if;
   end if;
   if k in ('credit','sold') then value:=n*price; end if;
   if k<>'sold' then
     insert into stock_movements(lot_id,depot_id,type,qty,reason,created_by)
       values(l,d,case when k='return' then 'entry'::movement_type else 'exit'::movement_type end,
       case when k='return' then n else -n end,'Commercial · '||a.name||' · '||ticket,auth.uid());
   end if;
 else raise exception 'Opération inconnue';
 end if;
 if k in ('deposit','credit','sold','opening') then
   deadline:=(p->>'due')::date;
   if deadline is null or (k<>'opening' and deadline<today) then raise exception 'Échéance invalide'; end if;
 end if;
 insert into rep_events(account,kind,ref,parent,lot,depot,qty,price,amount,due,method,author)
 values(a.id,k,ticket,src.id,l,d,coalesce(n,0),coalesce(price,0),value,deadline,method,auth.uid());
 return a.id;
end $$;

create function public.rep_snapshot() returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or not public.has_role('manager','cfo') then raise exception 'Accès refusé'; end if;
 return jsonb_build_object(
 'accounts',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'ceiling',ceiling) order by name) from rep_accounts),'[]'),
 'events',coalesce((select jsonb_agg(jsonb_build_object('account',e.account,'kind',e.kind,'ref',e.ref,'parent',s.ref,
 'id',e.id,'qty',e.qty,'price',e.price,'amount',e.amount,'balance',e.balance,'due',e.due,'held',e.held,'outstanding',e.outstanding,
 'method',e.method,'stamp',e.stamp,'by',u.full_name,'product',pr.name,'lot',lo.lot_number,'container',lo.container_no,'expiry',lo.expiry_date,'depot',d.code) order by e.id desc)
 from rep_entries e left join rep_events s on e.parent=s.id left join lots lo on lo.id=e.lot left join products pr on pr.id=lo.product_id
 left join depots d on d.id=e.depot left join profiles u on u.id=e.author),'[]'),
 'stock',coalesce((select jsonb_agg(jsonb_build_object('lot',lo.id,'depot',d.id,'label',pr.name||' · '||lo.lot_number||' · '||coalesce(lo.container_no,'')||' · '||d.code,'qty',b.quantity) order by lo.expiry_date,lo.created_at)
 from stock_balances b join lots lo on lo.id=b.lot_id join products pr on pr.id=lo.product_id join depots d on d.id=b.depot_id
 where lo.owner_client_id is null and pr.unit_type='carton' and pr.active and d.active and b.quantity>=1 and (lo.expiry_date is null or lo.expiry_date>(now() at time zone 'Africa/Dakar')::date)),'[]'));
end $$;
revoke all on function public.rep_post(jsonb), public.rep_snapshot() from public,anon;
grant execute on function public.rep_post(jsonb), public.rep_snapshot() to authenticated;

alter function public.pilot_snapshot() rename to pilot_direct_snapshot;
revoke all on function public.pilot_direct_snapshot() from public,anon,authenticated;
create function public.pilot_snapshot() returns jsonb language sql stable security definer set search_path=public,pg_temp as $$
 with reps as (
 select e.lot,sum(e.held) held,jsonb_agg(jsonb_build_object(
 'client','Commercial · '||a.name,'clientId','rep:'||a.id,'ref',e.ref,'qty',e.qty,'amount',e.amount,
 'due',e.due,'paid',e.amount-e.outstanding,'commercial',true) order by e.id) filter(where e.kind in ('sold','credit')) sales
 from rep_entries e join rep_accounts a on a.id=e.account where e.lot is not null group by e.lot)
 select coalesce(jsonb_agg(x||jsonb_build_object('held',coalesce(r.held,0),'sales',(x->'sales')||coalesce(r.sales,'[]')) order by pos),'[]')
 from jsonb_array_elements(public.pilot_direct_snapshot()) with ordinality as t(x,pos)
 left join reps r on r.lot=(x->>'id')::uuid
$$;
revoke all on function public.pilot_snapshot() from public,anon;
grant execute on function public.pilot_snapshot() to authenticated;
