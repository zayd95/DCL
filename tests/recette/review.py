"""Private direction review, with browser-side PostgreSQL, no model for opening."""
from ui import boot, query, b
import re
for width in [390,1366]:
    page=boot(width,'?simulation')
    card=page.get_by_role('button',name=re.compile('Point du jour|Bilan du vendredi'))
    card.wait_for(timeout=30000)
    assert card.count()==1
    print(card.inner_text(),flush=True)
    assert 'REG01' in card.inner_text()
    ledger="""select (select sum(balance_xof)::int from v_receivables) due,
      (select sum(amount_xof)::int from payments) paid,(select count(*)::int from invoices) invoices,
      (select count(*)::int from stock_movements) movements"""
    initial=query(page,ledger)
    page.screenshot(path='/tmp/review-'+str(width)+'.png')
    card.click()
    bubble=page.locator('.hub-assistant .items-start > .rounded-bl-md').first
    text=' '.join(bubble.inner_text().split())
    print(text[:1200],flush=True)
    assert '41 000 F' in text and '200 000 F dus' in text and '600 000 F confiés' in text
    assert 'FOIRE · BOXUS · 39 cartons' in text and 'ALMADIES 2 · ODS · 20 cartons' in text
    assert 'Lecture indisponible' not in text
    assert not page.evaluate('document.documentElement.scrollWidth>innerWidth')
    page.wait_for_timeout(800)
    assert 0 <= bubble.bounding_box()['y'] < 180
    assert '10 cartons à écouler en 5 j' in text
    page.screenshot(path='/tmp/open-'+str(width)+'.png')
    seen=[]
    def route(r):
        data=r.request.post_data_json
        if 'brief' in data:
            assert data['brief']['previous'][0]['answer'].startswith('**')
            assert 'payments' in data['brief']['facts']
            r.fulfill(json=dict(steps=[dict(advice='Contrôle les versements.',sources=['payments'])]))
        else:
            assert data['context']['briefFollowUp'] and not data['history']
            r.fulfill(json={'meaning':dict(action='direction_brief',fields=[])})
        seen.append(1)
    page.route('**/api/interpret',route)
    page.locator('textarea').fill('Et si je privilégie la trésorerie ?')
    page.get_by_label('Envoyer',exact=True).click()
    page.get_by_text('Contrôle les versements.',exact=False).first.wait_for()
    assert len(seen)==2
    assert 'Aucun contact pris' in page.locator('.hub-assistant .items-start > .rounded-bl-md').last.inner_text()
    assert 'Awa Test' not in page.evaluate('JSON.stringify([localStorage,sessionStorage])')
    assert query(page,ledger)==initial
    print('PASS',width,flush=True)
    page.close()
# Advance browser time only. Verify delivery and the window against the SQL register.
page=boot(390,'?simulation')
page.locator('textarea').wait_for(timeout=26000)
friday=query(page,"select (current_date + ((12-extract(dow from current_date)::int)%7))::text as d")[0]['d']
page.clock.set_fixed_time(friday+'T16:00:00Z')
page.evaluate("window.dispatchEvent(new Event('online'))")
weekly=page.get_by_role('button',name=re.compile('Bilan du vendredi'))
weekly.wait_for()
page.evaluate("window.dispatchEvent(new Event('online'))")
assert weekly.count()==1
weekly.click()
report=''.join(page.locator('.hub-assistant .items-start > .rounded-bl-md').first.inner_text().split())
expected=query(page,"select coalesce(sum((r->>'amount')::int),0)::int as n from jsonb_array_elements(direction_receipts(date '"+friday+"'-6,date '"+friday+"')) r where r->>'method'='especes'")[0]['n']
assert 'espèces'+str(expected)+'F' in report
print('PASS Friday',friday,expected,flush=True)
page.close()
page=boot(390,'?depot')
page.locator('textarea').wait_for(timeout=26000)
assert not re.search('Point du jour|Bilan du vendredi|Awa Test|Malick Test',page.locator('body').inner_text())
print('PASS warehouse')
b.close()
