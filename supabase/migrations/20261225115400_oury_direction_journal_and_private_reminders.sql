set local lock_timeout = '3s';
create table public.oury_journals (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 revision integer not null,
 journal jsonb not null
);
create table public.oury_alarm_delivery (
 subscription uuid references public.push_subscriptions(id) on delete cascade,
 memo integer not null,
 due timestamptz not null,
 lease uuid unique not null,
 retry_at timestamptz not null,
 sent boolean not null default false,
 primary key(subscription,memo,due)
);
alter table public.oury_journals enable row level security;
alter table public.oury_alarm_delivery enable row level security;
revoke all on public.oury_journals,public.oury_alarm_delivery from public,anon,authenticated,service_role;

create function public.oury_journal_read(p_owner uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or auth.uid() is distinct from p_owner or public.direction_mode() is null then
   raise exception 'Accès refusé';
 end if;
 return coalesce((select jsonb_build_object('revision',revision,'journal',journal)
 from public.oury_journals where owner_id=auth.uid()),'{"revision":0,"journal":{"next":1,"items":[]}}'::jsonb);
end $$;

create function public.oury_journal_save(p_owner uuid,p_revision int,p_journal jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare item jsonb; ids int[]:='{}'; n int;
begin
 perform public.oury_journal_read(p_owner);
 if p_journal is null or jsonb_typeof(p_journal->'items') is distinct from 'array'
    or jsonb_array_length(p_journal->'items')>50 or octet_length(p_journal::text)>80000
    or jsonb_typeof(p_journal->'next') is distinct from 'number' or (p_journal->>'next')!~'^[1-9][0-9]{0,8}$'
    or p_journal-'next'-'items'<>'{}'::jsonb then raise exception 'Journal invalide'; end if;
 for item in select value from jsonb_array_elements(p_journal->'items') loop
   n:=(item->>'id')::int;
   if jsonb_typeof(item->'id') is distinct from 'number' or n<=0 or n>=(p_journal->>'next')::int or n=any(ids)
     or item-'id'-'text'-'due'-'done'<>'{}'::jsonb
     or jsonb_typeof(item->'text') is distinct from 'string' or length(trim(item->>'text')) not between 1 and 300
     or (item ? 'done' and (not item ? 'due' or jsonb_typeof(item->'done')<>'boolean'))
     or (item ? 'due' and (jsonb_typeof(item->'due')<>'string'
       or item->>'due' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T([01][0-9]|2[0-3]):[0-5][0-9])?$'))
     then raise exception 'Note invalide'; end if;
   if item ? 'due' then perform (item->>'due')::timestamp; end if;
   ids:=array_append(ids,n);
 end loop;
 if p_revision=0 then
   insert into public.oury_journals values(auth.uid(),1,p_journal) on conflict do nothing;
 else
   update public.oury_journals set revision=revision+1,journal=p_journal
   where owner_id=auth.uid() and revision=p_revision and (journal->>'next')::int<=(p_journal->>'next')::int;
 end if;
 return found;
end $$;

-- Claim due reminders per subscription. No journal text in the worker response.
create function public.oury_alarm_claim() returns table(token uuid, device uuid, tag text)
language sql security definer set search_path='' as $$
 with reminders as (
   select s.id as device,(i->>'id')::int as memo,
     ((i->>'due')||case when length(i->>'due')=10 then 'T08:00' else '' end)::timestamp at time zone 'Africa/Dakar' as due
   from public.oury_journals j
   join public.profiles p on p.id=j.owner_id and p.active
   join public.direction_pair d on (p.id=d.owner_id and p.role='admin') or (p.id=d.ceo_id and p.role='manager')
   join public.push_subscriptions s on s.user_id=j.owner_id
   cross join lateral jsonb_array_elements(j.journal->'items') i
   where i ? 'due' and not coalesce((i->>'done')::boolean,false)
 ), claimed as (
   insert into public.oury_alarm_delivery as a(subscription,memo,due,lease,retry_at)
   select r.device,r.memo,r.due,gen_random_uuid(),now()+interval '10 minutes'
   from reminders r left join public.oury_alarm_delivery old
    on (old.subscription,old.memo,old.due)=(r.device,r.memo,r.due)
   where r.due<=now() and r.due>now()-interval '24 hours'
    and (old.lease is null or (not old.sent and old.retry_at<=now()))
   order by r.due,r.device,r.memo limit 50
   on conflict(subscription,memo,due) do update set lease=excluded.lease,retry_at=excluded.retry_at
   where not a.sent and a.retry_at<=now()
   returning subscription,memo,due,lease
 )
 select lease,subscription,'oury-'||memo||'-'||extract(epoch from due)::bigint from claimed
$$;

create function public.oury_alarm_ack(p_token uuid) returns void
language sql security definer set search_path='' as $$
 update public.oury_alarm_delivery set sent=true where lease=p_token
$$;
revoke all on function public.oury_journal_read(uuid),public.oury_journal_save(uuid,int,jsonb),
 public.oury_alarm_claim(),public.oury_alarm_ack(uuid) from public,anon,authenticated,service_role;
grant execute on function public.oury_journal_read(uuid),public.oury_journal_save(uuid,int,jsonb) to authenticated;
grant execute on function public.oury_alarm_claim(),public.oury_alarm_ack(uuid) to service_role;

do $verify$
begin
 if has_table_privilege('authenticated','public.oury_journals','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('anon','public.oury_journals','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('authenticated','public.oury_alarm_delivery','SELECT,INSERT,UPDATE,DELETE')
 or has_function_privilege('anon','public.oury_journal_read(uuid)','execute')
 or has_function_privilege('anon','public.oury_journal_save(uuid,int,jsonb)','execute')
 or has_function_privilege('authenticated','public.oury_alarm_claim()','execute')
 or has_function_privilege('authenticated','public.oury_alarm_ack(uuid)','execute')
 or not has_function_privilege('authenticated','public.oury_journal_read(uuid)','execute')
 or not has_function_privilege('service_role','public.oury_alarm_claim()','execute')
 then raise exception 'Unexpected journal permissions'; end if;
end $verify$;
