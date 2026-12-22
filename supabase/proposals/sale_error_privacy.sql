-- Proposal only. Apply as one transaction after review, alongside quote privacy.
-- Keep the existing business checks, including the manager-only override.
alter function public.create_sale(text,jsonb,text,integer,boolean,text)
  rename to create_sale_internal;
revoke all on function public.create_sale_internal(text,jsonb,text,integer,boolean,text)
  from public,anon,authenticated;

create function public.create_sale(
  p_client text, p_lines jsonb, p_depot text default null, p_due_days integer default null,
  p_force boolean default false, p_notes text default null
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
  perform public.require_role('magasinier','manager');
  return public.create_sale_internal(p_client,p_lines,p_depot,p_due_days,p_force,p_notes);
exception when raise_exception then
  -- Business exceptions can include credit exposure, limits or landed costs.
  -- Never forward their original message, hint or detail to a warehouse user.
  if public.app_role()='magasinier' then
    raise exception 'Vente refusée. Vérifie les produits et quantités ou contacte la direction.';
  end if;
  raise;
end $$;
revoke all on function public.create_sale(text,jsonb,text,integer,boolean,text) from public,anon;
grant execute on function public.create_sale(text,jsonb,text,integer,boolean,text) to authenticated;
