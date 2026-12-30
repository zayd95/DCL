-- Vue groupe : montre à part ce qui est de démonstration et ce qui est vendu sans facture.
-- Les montants existants ne changent pas ; aucune donnée n'est touchée.
create or replace function public.group_view() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_old text := coalesce(current_setting('depotek.view', true), ''); c companies; r jsonb; v_out jsonb := '[]'; v_month date := date_trunc('month', current_date)::date; v_last cash_closings;
begin
  perform require_role('admin');
  if not all_access() then raise exception 'Réservé à la direction' using errcode = '42501'; end if;
  for c in select * from companies where active order by is_default desc, code loop
    perform set_config('depotek.view', c.id::text, true);
    select * into v_last from cash_closings where company_id = c.id order by day desc limit 1;
    r := jsonb_build_object('code', c.code, 'name', c.name, 'ready', c.is_default or c.ready,
      'stock_xof', (select coalesce(sum(b.quantity * coalesce(l.cost_unit_xof, 0)), 0)::bigint from vu_stock_balances b join lots l on l.id = b.lot_id where l.owner_client_id is null),
      'stock_group_xof', (select coalesce(sum(b.quantity * coalesce(o.group_cost_xof, l.cost_unit_xof, 0)), 0)::bigint from vu_stock_balances b join lots l on l.id = b.lot_id left join lot_origins o on o.lot_id = l.id where l.owner_client_id is null),
      'sales_xof', (select coalesce(sum(total_xof), 0)::bigint from vu_invoices where status <> 'annulee' and issue_date >= v_month),
      'sales_internal_xof', (select coalesce(sum(total_xof), 0)::bigint from vu_invoices where status <> 'annulee' and issue_date >= v_month and to_company_id is not null),
      'due_xof', (select coalesce(sum(total_xof - paid_xof), 0)::bigint from vu_invoices where status in ('emise', 'partielle')),
      'due_internal_xof', (select coalesce(sum(total_xof - paid_xof), 0)::bigint from vu_invoices where status in ('emise', 'partielle') and to_company_id is not null),
      'overdue_xof', (select coalesce(sum(total_xof - paid_xof), 0)::bigint from vu_invoices where status in ('emise', 'partielle') and due_date < current_date and to_company_id is null),
      -- Espèces : la dernière caisse comptée, plus ce qui est entré depuis
      'cash_xof', coalesce(v_last.counted_xof, 0) + (select coalesce(sum(x.amount_xof), 0)::bigint from generate_series(coalesce(v_last.day + 1, current_date - 30), current_date, interval '1 day') g(d) cross join lateral cash_receipts(g.d::date) x where x.method = 'especes' and not x.demo),
      'cash_day', v_last.day,
      -- La part de démonstration, comprise dans les montants ci-dessus
      'demo', jsonb_build_object(
        'stock_xof', (select coalesce(sum(b.quantity * coalesce(l.cost_unit_xof, 0)), 0)::bigint from vu_stock_balances b join lots l on l.id = b.lot_id join products p on p.id = l.product_id where l.owner_client_id is null and p.demo),
        'sales_xof', (select coalesce(sum(i.total_xof), 0)::bigint from vu_invoices i join clients k on k.id = i.client_id where i.status <> 'annulee' and i.issue_date >= v_month and k.demo),
        'due_xof', (select coalesce(sum(i.total_xof - i.paid_xof), 0)::bigint from vu_invoices i join clients k on k.id = i.client_id where i.status in ('emise', 'partielle') and k.demo),
        'overdue_xof', (select coalesce(sum(i.total_xof - i.paid_xof), 0)::bigint from vu_invoices i join clients k on k.id = i.client_id where i.status in ('emise', 'partielle') and i.due_date < current_date and i.to_company_id is null and k.demo)),
      -- Vendu sans facture : le montant n'existe que dans la note du mouvement, la date de vente n'est pas connue
      'unbilled', (select jsonb_build_object('qty', coalesce(-sum(m.qty), 0), 'xof', coalesce(sum(nullif(regexp_replace(substring(m.reason from '= ([0-9 ]+) F\.'), ' ', '', 'g'), '')::bigint), 0))
        from vu_stock_movements m where m.type = 'adjustment' and m.qty < 0 and m.reason like 'Vente sans facture : %'));
    v_out := v_out || r;
  end loop;
  perform set_config('depotek.view', v_old, true);
  return jsonb_build_object('month', v_month, 'companies', v_out,
    'total', (select jsonb_build_object('stock_xof', sum((x->>'stock_group_xof')::bigint), 'sales_xof', sum((x->>'sales_xof')::bigint - (x->>'sales_internal_xof')::bigint),
       'due_xof', sum((x->>'due_xof')::bigint - (x->>'due_internal_xof')::bigint), 'overdue_xof', sum((x->>'overdue_xof')::bigint), 'cash_xof', sum((x->>'cash_xof')::bigint)) from jsonb_array_elements(v_out) x),
    'between', (select coalesce(jsonb_agg(jsonb_build_object('from', company_code(z.to_company_id), 'to', company_code(z.company_id), 'balance_xof', z.b, 'invoices', z.n) order by z.b desc), '[]')
       from (select company_id, to_company_id, sum(total_xof - paid_xof)::bigint b, count(*) n from invoices where status in ('emise', 'partielle') and to_company_id is not null group by 1, 2) z));
end $$;
