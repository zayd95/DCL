-- Browser PGlite only. A recurring buyer and a second customer with open invoices.
select receive_lot('POU',16,'REG01','FOIRE',current_date+5,p_cost_unit=>900);
select review_lot(lot_id,0,'ODS','ODS',quantity,1600,'Test fictif') from v_stock_lots where sku='POU';
select create_client('Client témoin','+221770000002','grossiste',1000000,15);
do $$
begin
  for i in 1..3 loop
    perform create_sale('Client témoin','[{"product":"POU","qty":2,"price":1200}]','FOIRE');
    perform record_payment(number,2400) from invoices where paid_xof=0 and client_id=(select id from clients where name='Client témoin');
  end loop;
end $$;
reset role;
with purchases as (select id,row_number() over(order by number) n from invoices where client_id=(select id from clients where name='Client témoin'))
update invoices i set issue_date=current_date-(25-7*n)::int from purchases p where p.id=i.id;
set role authenticated;
select create_client('Awa Test','+221770000003','grossiste',1000000,15);
select create_sale('Awa Test','[{"product":"TH","qty":3,"price":12000}]','ALM2');
select record_payment(number,10000) from invoices where total_xof=36000;
select create_sale('Awa Test','[{"product":"SO","qty":2,"price":15000}]','FOIRE');
select record_payment(number,15000,'especes') from invoices where total_xof=30000;
-- Distinguish the two test payments even though seeding uses one transaction.
reset role;
update payments p set paid_at = now() - interval '45 minutes'
from invoices i join clients c on c.id=i.client_id
where i.id=p.invoice_id and c.name='Awa Test' and p.amount_xof=10000;
set role authenticated;
