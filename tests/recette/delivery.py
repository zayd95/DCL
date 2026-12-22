from ui import boot, query, b, p
for width in [390,1366]:
    page=boot(width)
    def button(name):
        return page.get_by_role('button',name=name,exact=True)
    def ledger():
        return query(page,"select lot_number,quantity::int as n,depot_code from v_stock_lots where sku='POU' order by lot_number")
    def attach(name,data,question=''):
        page.locator('input[multiple]').first.set_input_files(dict(name=name,mimeType='text/plain',buffer=data.encode()))
        page.get_by_label('Retirer '+name).wait_for()
        page.locator('textarea').fill(question)
        button('Envoyer').click()
    bon='Bon de livraison\nBL : REC-123\nDépôt : Foire\nProduit : Poulet témoin\nLot : ABC45\nDLC : 2099-12-31\nCartons : 100'
    attach('Livraison.txt',bon)
    button('Préparer la réception').wait_for()
    assert not ledger()
    assert 'ABC45' not in page.evaluate('JSON.stringify([localStorage,sessionStorage])')
    page.screenshot(path='/tmp/bon-'+str(width)+'.png')
    page.locator('textarea').fill('Ajoute ça au stock')
    button('Envoyer').click()
    dialog=page.get_by_role('dialog')
    def field(label):
        return dialog.locator('label').filter(has=page.get_by_text(label,exact=True)).locator('select,input').last
    field('Cartons comptés').wait_for()
    print('form',dialog.locator('select,input').evaluate_all('(els)=>els.map(e=>e.value)'),flush=True)
    assert field('Cartons prévus').input_value()=='100' and field('Cartons comptés').input_value()==''
    assert field('Produit').input_value()=='POU'
    field('Cartons comptés').fill('97')
    button('Vérifier la réception').click()
    button('Corriger').click()
    field('Cartons comptés').fill('98')
    button('Vérifier la réception').click()
    assert 'Écart -2' in dialog.inner_text() and not ledger()
    page.screenshot(path='/tmp/revue-'+str(width)+'.png')
    button('Valider l’entrée en stock').evaluate('(e)=>{e.click();e.click()}')
    page.get_by_text('Entrée validée.',exact=False).wait_for()
    assert ledger()==[dict(lot_number='ABC45',n=98,depot_code='FOIRE')]
    attach('Livraison.txt',bon,'Mets ça en stock')
    field('Cartons comptés').fill('98')
    button('Vérifier la réception').click()
    button('Valider l’entrée en stock').click()
    page.get_by_text('Déjà enregistré, aucun doublon.',exact=False).wait_for()
    assert len(ledger())==1 and ledger()[0]['n']==98
    attach('Bon.csv','BL,Produit,Lot,Dépôt,Quantité,DLC\nREC-456,POU,LM1,Foire,6,2099-12-31\nREC-456,POU,LM2,Foire,4,2099-12-31','Prépare la réception')
    counts=dialog.locator('label').filter(has=page.get_by_text('Cartons comptés',exact=True)).locator('input')
    counts.first.fill('6')
    counts.last.fill('4')
    button('Vérifier la réception').click()
    button('Valider l’entrée en stock').click()
    page.get_by_text('10 cartons reçus',exact=False).wait_for()
    print(width,ledger(),flush=True)
    assert [r['n'] for r in ledger()]==[98,6,4]
    # Failure on the second line must roll back the first and the reservation of the reference.
    try:
        query(page, """select confirm_document_receipt('BAD-123','FOIRE',
            '[{"product":"POU","lot":"AAAA","expected":1,"received":1,"expiry":"2099-12-31"},
              {"product":"POU","lot":"LM2","expected":2,"received":2,"expiry":"2099-12-31"}]')""")
        raise AssertionError('Existing lot accepted')
    except Exception as err:
        assert 'Lot existant' in str(err), str(err)
    assert len(ledger())==3
    assert query(page, "select count(*)::int n from stock_movements where type='entry'")[0]['n']==5
    page.close()
page=boot(390,'?depot')
attach('Livraison.txt',bon,'Mets ça en stock')
page.get_by_text('Ton rôle ne permet pas cette réception.',exact=False).wait_for()
assert not button('Préparer la réception').count()
try:
    query(page, "select confirm_document_receipt('DEP-123','ALM2','[]')")
    raise AssertionError('Access not checked')
except Exception as err:
    assert 'Accès refusé' in str(err), str(err)
print('depot blocked')
b.close()
p.stop()
