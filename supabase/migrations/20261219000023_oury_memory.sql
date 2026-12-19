create table public.oury_memory (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  slot text not null check (slot in ('rep','work','offer','scenario')),
  revision uuid not null,
  payload jsonb check (pg_column_size(payload) <= 24000),
  primary key(owner_id,slot)
);
alter table public.oury_memory enable row level security;
revoke all on public.oury_memory from public, anon, authenticated;
create policy oury_self on public.oury_memory for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.direction_mode()) is not null)
  with check (owner_id = (select auth.uid()) and (select public.direction_mode()) is not null);
grant select, insert, update (revision,payload) on public.oury_memory to authenticated;
