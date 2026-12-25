"""Run against a local recette build. All network except the local bundle is blocked."""
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright
import re

url='http://127.0.0.1:4382/'
calls=[]
def launch(folder,width):
    ctx=p.chromium.launch_persistent_context(folder,executable_path='/usr/bin/chromium',
      args=['--no-sandbox'],viewport={'width':width,'height':844},is_mobile=width==390,
      has_touch=width==390,service_workers='block')
    def route(r):
        if r.request.url.endswith('/api/interpret'):
            calls.append(r.request.post_data_json)
            r.fulfill(json={'meaning':dict(action='client_read',fields=[dict(key='person',quote='Awa Test',value='literal')])})
        elif r.request.url.startswith(url): r.continue_()
        else: r.abort()
    ctx.route('**/*',route)
    return ctx

def open_page(ctx,mode='?simulation'):
    tab=ctx.new_page()
    tab.set_default_timeout(35000)
    tab.goto(url+mode)
    tab.get_by_label('Message à OURY',exact=True).wait_for()
    return tab

def ask(tab,q):
    bubbles=tab.locator('.hub-assistant .items-start > .rounded-bl-md')
    n=bubbles.count()
    tab.get_by_label('Message à OURY',exact=True).fill(q)
    tab.get_by_label('Envoyer',exact=True).click()
    return bubbles.nth(n).inner_text()

def ledger(tab):
    return tab.evaluate("""async()=> (await (await window.testLedger).query(
        'select (select sum(balance_xof)::int from v_receivables) due,(select sum(amount_xof)::int from payments) paid,(select count(*)::int from stock_movements) movements')).rows""")

with sync_playwright() as p, TemporaryDirectory() as folder:
    ctx=launch(folder,390)
    tab=open_page(ctx)
    initial=ledger(tab)
    assert initial[0]['due']==41000
    assert 'Note 1' in ask(tab,'Retiens que Awa Test préfère RelanceBleue')
    assert 'Déjà' in ask(tab,'Retiens que Awa Test préfère RelanceBleue')
    assert 'Rappel 2' in ask(tab,'Rappelle-moi demain à 09h30 de vérifier le lot REG01')
    tab.get_by_role('button',name='Ajouter à mon agenda · 09:30 Dakar').wait_for()
    assert '09:30' in ask(tab,'Mes notes')
    tab.get_by_text('Gérer ma mémoire',exact=True).click()
    with tab.expect_download() as download:
        tab.get_by_role('button',name='Agenda · 09:30 Dakar').click()
    event=download.value.path().read_text()
    assert 'T093000Z' in event and 'BEGIN:VALARM' in event and 'REG01' not in event
    print('PASS private mobile calendar export',flush=True)
    assert 'Modification' in ask(tab,"Corrige le rappel 2 : aujourd’hui vérifier le lot REG01")
    assert not calls and ledger(tab)==initial
    ctx.close()
    print('PASS mobile save, deduplication, correction, no API or ledger writes',flush=True)
    ctx=launch(folder,1366)
    tab=open_page(ctx)
    tab.get_by_role('button',name=re.compile('1 à traiter.*REG01')).wait_for()
    assert 'RelanceBleue' in ask(tab,'Mes notes sur Awa Test')
    reply=ask(tab,'Dossier Awa Test')
    assert '41000' in ''.join(reply.split()) and 'RelanceBleue' in reply,reply
    assert len(calls)==1 and 'RelanceBleue' not in str(calls) and 'REG01' not in str(calls)
    assert 'RelanceBleue' not in tab.evaluate('JSON.stringify([localStorage,sessionStorage])')
    assert not tab.evaluate('document.documentElement.scrollWidth>innerWidth')
    print('PASS browser restart, due reminder, live fictional balance, local note isolated from model',flush=True)
    assert 'Awa Test' in ask(tab,'Rappelle-moi de la relancer demain')
    other=open_page(ctx)
    assert 'relancer Awa Test' in ask(other,'Mes rappels')
    assert 'supprimé' in ask(other,'Oublie le rappel 3')
    assert 'Modification' in ask(tab,'Corrige la note 1 : Awa Test préfère RelanceVerte')
    assert 'RelanceVerte' in ask(other,'Mes notes')
    assert 'Aucun versement' in ask(other,'Termine le rappel 2')
    assert 'Aucun élément' in ask(tab,'Mes rappels')
    assert 'supprimé' in ask(tab,'Oublie la note 1')
    other.reload()
    other.get_by_label('Message à OURY',exact=True).wait_for()
    assert 'Relance' not in ask(other,'Mes notes')
    assert ledger(tab)==initial
    print('PASS two tabs, completion, deletion and reload',flush=True)
    other.close()
    assert 'Note 4' in ask(tab,'Note pour moi ConfidentielTest')
    for mode in ['?depot','']:
        tab.goto(url+mode)
        tab.get_by_label('Message à OURY',exact=True).wait_for()
        answer=ask(tab,'Mes notes')
        assert 'ConfidentielTest' not in answer and 'REG01' not in answer,answer
        if mode: assert 'rôle' in answer
    assert len(calls)==1
    print('PASS warehouse and separate fixture isolation',flush=True)
    ctx.close()
