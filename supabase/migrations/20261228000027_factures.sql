-- Factures : logo, coordonnées et modèle de l'entreprise ; les factures de démonstration ont leur propre numérotation.

create or replace function public.set_setting(p_key text, p_value text) returns void
language plpgsql security definer set search_path = public as $$
declare v text := trim(coalesce(p_value, ''));
begin
  perform require_role('admin');
  if p_key not in ('company_name', 'company_address', 'company_phone', 'company_email', 'company_ninea', 'company_rccm', 'company_capital',
                   'company_payment', 'company_logo', 'invoice_footer', 'invoice_template', 'invoice_color') then
    raise exception 'Réglage non modifiable : %', p_key;
  end if;
  if p_key = 'company_logo' and v <> '' and (length(v) > 200000 or v !~ '^[0-9]{1,4}\|[0-9]{1,4}\|data:image/jpeg;base64,[A-Za-z0-9+/]+=*$') then
    raise exception 'Logo refusé : image trop lourde ou illisible';
  end if;
  if p_key = 'invoice_template' and v not in ('', 'classique', 'moderne', 'sobre', 'ticket') then raise exception 'Modèle de facture inconnu'; end if;
  if p_key = 'invoice_color' and v !~ '^(#[0-9a-fA-F]{6}(,#[0-9a-fA-F]{6})?)?$' then raise exception 'Couleur inconnue'; end if;
  if p_key <> 'company_logo' and length(v) > 400 then raise exception 'Texte trop long (400 caractères au plus)'; end if;
  insert into app_settings (key, value, updated_at) values (p_key, v, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- Un client de démonstration ne consomme jamais un vrai numéro de facture
create function public.demo_invoice_number() returns text
language sql volatile security definer set search_path = public as $$
  select 'DEMO-' || to_char(current_date, 'YYYY') || '-' || lpad((coalesce(max(substring(number from '(\d+)$')::integer), 0) + 1)::text, 5, '0')
    from invoices where number like 'DEMO-' || to_char(current_date, 'YYYY') || '-%'
$$;
revoke all on function public.demo_invoice_number() from public, anon, authenticated;

do $$
declare r text[]; v text;
begin
  foreach r slice 1 in array array[
    ['create_sale_internal(text,jsonb,text,integer,boolean,text)', 'next_invoice_number(''vente'')', 'v_client.id'],
    ['dispatch_fefo_internal(text,numeric,text,text,bigint,integer,boolean,boolean,text)', 'next_invoice_number(''vente'')', 'v_client.id'],
    ['bill_storage(date)', 'next_invoice_number(''stockage'')', 'c.client_id']] loop
    v := pg_get_functiondef(('public.' || r[1])::regprocedure);
    if position('v_number := ' || r[2] || ';' in v) = 0 then raise exception '% : version inattendue', r[1]; end if;
    execute replace(v, 'v_number := ' || r[2] || ';',
      format('if (select demo from clients where id = %s) then v_number := demo_invoice_number(); else v_number := %s; end if;', r[3], r[2]));
  end loop;
end $$;

-- Les factures de démonstration déjà créées rendent leurs numéros
do $$
declare i record; v_new text;
begin
  for i in select inv.id, inv.number from invoices inv join clients c on c.id = inv.client_id where c.demo and inv.number !~ '^DEMO-' order by inv.created_at, inv.number loop
    v_new := demo_invoice_number();
    update invoices set number = v_new where id = i.id;
    update tasks  set title = replace(title, i.number, v_new), body = replace(body, i.number, v_new) where position(i.number in title || body) > 0;
    update alerts set title = replace(title, i.number, v_new), body = replace(body, i.number, v_new) where position(i.number in title || body) > 0;
  end loop;
  update invoice_counters ic set last = coalesce((select max(substring(f.number from '(\d+)$')::integer) from invoices f
    where f.kind = ic.kind and f.number like (case ic.kind when 'stockage' then 'STO-' else 'FAC-' end) || ic.year || '-%'), 0);
end $$;

-- Supprimer la démo : une vraie facture qui portait un produit de démonstration garde son texte et son montant
do $$
declare v text := pg_get_functiondef('public.demo_purge()'::regprocedure);
begin
  if position('delete from lots where product_id in (select id from products where demo);' in v) = 0 then raise exception 'demo_purge : version inattendue'; end if;
  execute replace(v, 'delete from lots where product_id in (select id from products where demo);',
    'update invoice_lines set product_id = null, lot_id = null where product_id in (select id from products where demo) or lot_id in (select id from lots where product_id in (select id from products where demo));
  delete from lots where product_id in (select id from products where demo);');
end $$;
