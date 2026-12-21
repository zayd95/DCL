-- Pending approval. Return operational quantities and selling prices to warehouse staff.
alter function public.sale_quote(text,jsonb,text) rename to sale_quote_internal;
revoke all on function public.sale_quote_internal(text,jsonb,text) from public,anon,authenticated;
create function public.sale_quote(p_client text,p_lines jsonb,p_depot text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  q jsonb;
  safe_lines jsonb;
begin
  perform public.require_role('manager','cfo','magasinier');
  q := public.sale_quote_internal(p_client,p_lines,p_depot);
  if public.has_role('manager','cfo') then return q; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'product',item->'product','sku',item->'sku','unit',item->'unit',
    'qty',item->'qty','price',item->'price','available',item->'available',
    'line_total',item->'line_total','warnings','[]'::jsonb
  ) order by pos),'[]'::jsonb) into safe_lines
  from jsonb_array_elements(q->'lines') with ordinality as items(item,pos);
  return jsonb_build_object('client',q->'client','total',q->'total','due_date',q->'due_date',
    'ok',q->'ok','lines',safe_lines);
end $$;
revoke all on function public.sale_quote(text,jsonb,text) from public,anon;
grant execute on function public.sale_quote(text,jsonb,text) to authenticated;
