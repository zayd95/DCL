from ui import *
import re
for width in [390,1366]:
 page=boot(width)
 def txt(label):return page.get_by_text(label,exact=True).first
 def field(label):return page.get_by_role('dialog').locator('label').filter(has=page.get_by_text(label,exact=True)).locator('select,input').last
 def click(label):txt(label).click()
 def fill(label,v):field(label).fill(str(v))
 def select(label,v):field(label).select_option(v)
 def ledger():
  return query(page,"select (select sum(quantity)::int from v_stock_lots where sku='POU' and depot_code='ALM2') a,(select sum(quantity)::int from v_stock_lots where sku='POU' and depot_code='FOIRE') f,(select count(*)::int from invoices) inv,(select coalesce(sum(amount_xof),0)::int from payments) paid,(select coalesce(sum(balance_xof),0)::int from v_receivables) due")[0]
 def validate():
  fieldbutton=page.get_by_role('button',name='Valider',exact=True)
  assert fieldbutton.is_enabled()
  fieldbutton.evaluate('(b)=>{b.click();b.click()}')
  page.wait_for_timeout(450)
  print(ledger(),flush=True)
  if fieldbutton.count():raise Exception(page.locator('body').inner_text()[-420:])
 try:
  page.locator('textarea').wait_for()
  click('Opérations')
  for idx in [1,1,2]:
   before=ledger()
   click('Réception')
   select('Produit','POU')
   fill('Quantité',98)
   fill('N° de lot','LOT-'+str(idx))
   fill('Date d’expiration','2099-01-01')
   select('Dépôt','ALM2' if idx==1 else 'FOIRE')
   fill('N° conteneur','QAAB123456'+str(idx))
   fill('B/L','BILL-'+str(idx))
   fill('Cartons prévus','100')
   assert before==ledger()
   validate()
   assert ledger()['a']==98 and (ledger()['f'] or 0)==(98 if idx==2 else 0)
  click('Transfert')
  select('Produit','POU')
  fill('Quantité',25)
  select('De','ALM2');select('Vers','FOIRE')
  validate()
  assert ledger()['a']==73 and ledger()['f']==123
  click('OURY')
  fields=dict(person='Awa Test',product='Poulet témoin',qty='10',price='12 000',depot='Foire')
  page.route('**/api/interpret',lambda r:r.fulfill(json={'meaning':{'action':'vente','fields':[dict(key=k,quote=v,value='literal') for k,v in fields.items()]}}))
  page.locator('textarea').fill('Facture pour Awa Test 10 cartons de Poulet témoin à 12 000 à Foire')
  page.get_by_label('Envoyer',exact=True).click()
  click('Vérifier dans Opérations')
  click('Créer le client Awa Test')
  btn=page.get_by_role('button',name=re.compile('Créer la facture ·'))
  btn.wait_for()
  assert ledger()['inv']==0 and btn.count()==1
  btn.evaluate('(b)=>{b.click();b.click()}')
  page.wait_for_timeout(550)
  print('sale',ledger(),flush=True)
  assert ledger()['inv']==1 and ledger()['f']==113 and ledger()['due']==120000
  click('Encaisser')
  select('Client','Awa Test')
  fill('Montant (FCFA)',50000)
  validate()
  assert ledger()['paid']==50000 and ledger()['due']==70000
  print(query(page,"select sku,lot_number,quantity,depot_code from v_stock_lots where sku='POU'"),flush=True)
  page.screenshot(path=f'flow-{width}.png')
  saved=ledger()
  number=query(page,"select number from invoices")[0]['number']
  click('OURY')
  for ix in range(2):
   if ix:
    page.locator('textarea').fill('Peux-tu retrouver le PDF '+number+' ?')
    page.get_by_label('Envoyer',exact=True).click()
   with page.expect_download() as download:
    page.get_by_text('Télécharger '+number+'.pdf',exact=True).last.click()
   download.value.save_as(f'facture-{width}-{ix}.pdf')
   assert ledger()==saved
   print('PDF',width,ix,number,flush=True)
 except Exception:
  print(page.locator('body').inner_text()[-650:])
  raise
 finally:page.close()
b.close()
