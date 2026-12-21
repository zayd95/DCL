from playwright.sync_api import sync_playwright
import sys,json,os
p=sync_playwright().start()
exe=os.getenv('PLAYWRIGHT_CHROMIUM_EXECUTABLE') or ('/usr/bin/chromium' if os.path.exists('/usr/lib/chromium/chromium') else None)
b=p.chromium.launch(executable_path=exe,args=['--no-sandbox'])
def boot(w=390,url=''):
 page=b.new_context(viewport={'width':w,'height':844},is_mobile=w==390,has_touch=w==390,service_workers='block').new_page()
 page.set_default_timeout(9000)
 page.on('pageerror',lambda e:print('ERR',str(e)[:300],flush=True))
 page.on('console',lambda m:print('JS',m.text[:160],flush=True) if m.type=='error' else None)
 page.route('**/*',lambda r:r.continue_() if r.request.url.startswith('http://127.0.0.1:4382/') else r.abort())
 page.goto('http://127.0.0.1:4382/'+url)
 page.wait_for_timeout(3500)
 print(page.locator('body').inner_text()[:350],flush=True)
 return page
def query(page,sql):
 return page.evaluate("async sql=>(await (await window.testLedger).query(sql)).rows",sql)
if __name__=='__main__':
 page=boot()
 print(query(page,"select sku,quantity from v_stock_lots"))
 page.get_by_text('Opérations',exact=True).last.click()
 page.get_by_text('Réception',exact=True).first.click()
 print(page.locator('body').inner_text()[-950:])
 b.close()
