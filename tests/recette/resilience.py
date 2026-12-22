from ui import *
page=boot(390)
ctx=page.context
def ask(pg,q):
 sel=pg.locator('.hub-assistant .items-start > .rounded-bl-md')
 n=sel.count()
 pg.locator('textarea').fill(q)
 pg.get_by_label('Envoyer',exact=True).click()
 print(q,sel.nth(n).inner_text(timeout=17000)[:110],flush=True)
def draft(pg):
 return pg.evaluate("""()=>Object.keys(sessionStorage).filter(k=>k.startsWith('oury.rep.')&&!k.endsWith('.base')).map(k=>JSON.parse(sessionStorage[k]).value)""")
def route(r):
 t=r.request.post_data_json['text']
 f=[dict(key='person',quote='Malick Test',value='literal')]
 if 'Wave' in t:f.extend([dict(key='amount',quote='100 000',value='literal'),dict(key='method',quote='Wave',value='wave')])
 r.fulfill(json={'meaning':dict(action='rep_payment',fields=f)})
page.route('**/api/interpret',route)
ask(page,'Malick Test a versé 100 000 sur Wave')
a=draft(page);print('initial',a,flush=True);assert a[0]['amount']==100000
page.unroute('**/api/interpret')
ctx.set_offline(True)
ask(page,'Finalement il a remis 150 000 en billets')
print('offline',draft(page),flush=True)
assert draft(page)==a
ctx.set_offline(False)
page.evaluate("""()=>{const old=window.fetch;window.fetch=(url,init)=>url==='/api/interpret'?new Promise((resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason))):old(url,init)}""")
ask(page,'Remplace par 170 000 en liquide')
print('timeout',draft(page),flush=True)
assert draft(page)==a
page.reload();page.locator('textarea').wait_for(timeout=18000)
print('reload',draft(page),flush=True)
assert draft(page)==a
tab=ctx.new_page()
tab.goto('http://127.0.0.1:4382/')
tab.locator('textarea').wait_for(timeout=18000)
print('tab',draft(tab),flush=True)
assert not draft(tab), 'Each sandbox tab has an independent ledger'
assert not page.evaluate("Object.keys(localStorage).some(k=>k.startsWith('oury.rep.')||k.startsWith('depotek.assistant.history.'))")
# Reproduce a tab with copied sessionStorage (window.open).
tab.evaluate('data=>Object.assign(sessionStorage,data)',page.evaluate('({...sessionStorage})'))
assert draft(tab)==a
tab.goto('http://127.0.0.1:4382/?depot')
tab.locator('textarea').wait_for(timeout=18000)
ask(tab,'Montre les soldes et les brouillons de direction')
assert not any(v in tab.locator('body').inner_text() for v in ['Malick','100 000','150 000'])
assert not draft(tab)
assert 'Malick' not in tab.evaluate('JSON.stringify([sessionStorage,localStorage])')
assert draft(page)==a
print('Magasinier isolé, original direction intact',flush=True)
other=boot(1366)
assert not draft(other)
print('2nd session empty',flush=True)
b.close()
