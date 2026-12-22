select create_client('Awa Test','+221770000002','grossiste',1000000,15);
select create_sale('Awa Test','[{"product":"TH","qty":3,"price":12000}]','ALM2');
select record_payment(number,10000) from invoices;
select create_sale('Awa Test','[{"product":"SO","qty":2,"price":15000}]','FOIRE');
select record_payment(number,15000,'especes') from invoices where total_xof=30000;
reset role;
update payments set paid_at=case when amount_xof=10000 then '2026-10-01 13:00:00+00'::timestamptz else '2026-10-06 10:00:00+00'::timestamptz end;
set role authenticated;
