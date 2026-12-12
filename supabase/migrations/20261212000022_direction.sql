-- Optional two-person mode. No account is assigned by applying the migration.
create table public.direction_pair(
 singleton boolean primary key default true check(singleton),
 owner_id uuid unique not null references public.profiles(id),
 ceo_id uuid unique references public.profiles(id),
 check(owner_id<>ceo_id)
);
alter table public.direction_pair enable row level security;
revoke all on public.direction_pair from public,anon,authenticated;

create function public.direction_setup_check() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 lock table public.profiles in share row exclusive mode;
 if not exists(select from profiles where id=new.owner_id and active and role='admin')
 or (new.ceo_id is not null and not exists(select from profiles where id=new.ceo_id and active and role='manager'))
 or exists(select from profiles where active and id<>new.owner_id and id is distinct from new.ceo_id)
 then raise exception 'Profils actifs incompatibles avec la direction'; end if;
 return new;
end $$;
create trigger direction_setup before insert or update on public.direction_pair
for each row execute function public.direction_setup_check();

create function public.direction_guard() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare pair public.direction_pair;
begin
 select * into pair from direction_pair;
 if not found then return new; end if;
 if tg_op='UPDATE' then
   if new.id<>old.id then raise exception 'Identité protégée'; end if;
   if (new.active,new.role,new.depot_id) is distinct from (old.active,old.role,old.depot_id)
      and auth.uid() is distinct from pair.owner_id then raise exception 'Super Admin requis'; end if;
 end if;
 if (new.id=pair.owner_id and (not new.active or new.role<>'admin'))
 or (new.id=pair.ceo_id and new.role<>'manager')
 or (new.id<>pair.owner_id and new.id is distinct from pair.ceo_id and new.active)
 then raise exception 'Accès réservé au binôme de direction'; end if;
 return new;
end $$;
create trigger protect_direction before insert or update on public.profiles
for each row execute function public.direction_guard();

create function public.direction_mode() returns text language sql stable security definer set search_path=public,pg_temp as $$
 select case when p.id=d.owner_id and p.role='admin' then 'Super Admin'
             when p.id=d.ceo_id and p.role='manager' then 'CEO' end
 from profiles p cross join direction_pair d where p.id=auth.uid() and p.active
$$;

-- One row per payment, never per invoice line or stock lot.
create function public.direction_receipts(p_start date,p_end date) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if direction_mode() is null then raise exception 'Accès refusé'; end if;
 if p_start is null or p_end is null or p_end<p_start or p_end-p_start>92 then raise exception 'Période invalide (93 jours maximum)'; end if;
 with entries as (
 select 'Client · '||c.name as source,i.number as document,p.reference as ref,p.amount_xof as amount,p.method::text as method,p.paid_at as t
 from payments p join invoices i on i.id=p.invoice_id join clients c on c.id=i.client_id
 union all
 select 'Commercial · '||a.name,'Mouvement '||e.id,e.ref,-e.amount,e.method::text,e.stamp
 from rep_events e join rep_accounts a on a.id=e.account where e.kind='cash'
 )
 select coalesce(jsonb_agg(jsonb_build_object('source',source,'document',document,'ref',ref,'amount',amount,
 'method',method,'day',(t at time zone 'Africa/Dakar')::date) order by t),'[]') into result
 from entries where t>=p_start::timestamp at time zone 'Africa/Dakar' and t<(p_end+1)::timestamp at time zone 'Africa/Dakar';
 return result;
end $$;
revoke all on function public.direction_setup_check(),public.direction_guard(),public.direction_mode(),public.direction_receipts(date,date) from public,anon;
grant execute on function public.direction_mode(),public.direction_receipts(date,date) to authenticated;
