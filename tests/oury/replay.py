"""Offline Chromium replay. Every interpretation is stipulated, never scored as model output."""
import asyncio
import json
import shutil
import sys
import time
from pathlib import Path
from playwright.async_api import async_playwright

root = Path(__file__).parent
cases = json.loads((root / 'scenarios.json').read_text())
baseline = sys.argv[1] == 'before'
width = int(sys.argv[2])
base = 'http://127.0.0.1:4011/' if baseline else 'http://127.0.0.1:4010/'


def response(case, i):
    sequence = {
        'excel': ['file', 'file_lots', 'stock', 'stock'],
        'rep': ['rep_account', 'rep_payment', 'knowledge', 'continue', 'clarify'],
        'variants': ['rep_account', 'rep_payment', 'knowledge', 'continue', 'clarify'],
        'strategy': ['knowledge', 'knowledge'],
        'web': ['research'],
        'entities': ['other'],
    }
    action = sequence[case][i]
    if not baseline:
        if case == 'rep' and not i:
            action = 'rep_held'
        if case == 'entities':
            action = 'stock'
        if action == 'clarify':
            action = 'promise'
    fields = []

    def add(key, quote, value='literal'):
        fields.append(dict(key=key, quote=quote, value=value))

    if action in ('rep_account', 'rep_held'):
        add('person', 'Malick Test')
    if action == 'rep_held':
        add('qty', '40')
        add('sold', '10')
    if action in ('rep_payment', 'continue'):
        second = i == 3
        amount = '150 000' if second else '100 000'
        if case == 'variants':
            amount = 'cent cinquante mille' if second else 'Cent mille'
        add('amount', amount)
        cash = 'liquide' if case == 'variants' else 'billets'
        add('method', cash if second else 'Wave', 'especes' if second else 'wave')
    if action == 'stock':
        add('depot', 'Almadies 2' if i == 2 else 'Foire')
    if action in ('knowledge', 'research'):
        links = [{'title': 'Source simulée', 'url': 'https://example.org/test'}] if action == 'research' else []
        events = [dict(type='text', value='Réponse simulée'), dict(type='done', sources=links)]
        return 'application/x-ndjson', ''.join(json.dumps(e)+'\n' for e in events)
    return 'application/json', json.dumps({'meaning': dict(action=action, fields=fields)})


async def replay(browser, case, questions):
    context = await browser.new_context(viewport={'width': width, 'height': 844},
                                        is_mobile=width < 500, has_touch=width < 500)
    page = await context.new_page()
    page.set_default_timeout(10000)
    errors, calls = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))

    async def route(request):
        url = request.request.url
        if url == base + 'api/interpret':
            calls.append(request.request.post_data_json)
            mime, data = response(case, i)
            await request.fulfill(status=200, content_type=mime, body=data)
        elif url.startswith(base) and request.request.method == 'GET':
            await request.continue_()
        else:
            errors.append('unexpected request ' + url)
            await request.abort()

    await page.route('**/*', route)
    await page.goto(base + ('?depot' if case == 'depot' else ''))
    await page.locator('textarea').wait_for()
    assert bool(await page.get_by_text('Mon fichier', exact=True).count()) == baseline
    if case == 'excel':
        upload = root / 'inventaire.xlsx'
        if baseline:
            await page.get_by_text('Mon fichier', exact=True).click()
            await page.get_by_label('Inventaire local').set_input_files(upload)
            await page.get_by_text('Lancer le plan').wait_for()
        else:
            await page.locator('input[multiple]').set_input_files(upload)
            await page.get_by_label('Retirer inventaire.xlsx').wait_for()

    for i, question in enumerate(questions):
        calls.clear()
        await page.locator('textarea').fill(question)
        start = time.monotonic()
        await page.get_by_label('Envoyer', exact=True).click()
        if case == 'excel' and baseline:
            answer = await page.locator('[role=alert]').last.inner_text()
            assert 'reviens sur Depotek' in answer and not calls
        else:
            bubble = page.locator('.hub-assistant .items-start > .rounded-bl-md').nth(i)
            answer = await bubble.inner_text()
        duration = round((time.monotonic() - start) * 1000)
        data = await page.evaluate("""()=>({
          wide:document.documentElement.scrollWidth>innerWidth,
          drafts:Object.keys(localStorage).filter(k=>k.startsWith('oury.rep.')).map(k=>JSON.parse(localStorage[k]).value),
          links:[...document.querySelectorAll('details a')].map(x=>x.href)})""")
        assert not data['wide'] and not errors, errors
        assert 'LOT-X' not in str(calls) and 'inventaire.xlsx' not in str(calls)
        if case == 'depot':
            assert not calls and 'Malick' not in answer and '000' not in answer
        if case == 'web':
            assert data['links'] == ['https://example.org/test']
        if case == 'strategy' and i:
            assert calls[0]['history'][-1]['question'] == questions[0]
        if case in ('rep', 'variants') and i:
            assert len(data['drafts']) == 1
            draft = data['drafts'][0]
            assert draft['amount'] == (100000 if i < 3 else 150000)
            assert draft['method'] == ('wave' if i < 3 else 'especes')
            if i == 4 and not baseline:
                assert 'promesse' in answer
        if case == 'excel' and not baseline:
            assert ['12 cartons', 'LOT-Y · 5 cartons', 'ALMADIES 2 · ODS · 23 cartons',
                    'FOIRE · BOXUS · 41 cartons'][i] in answer
            if i == 1:
                assert 'LOT-X · 7 cartons' in answer and calls[0]['context']['source'] == 'file'
            if i > 1:
                assert '12 cartons' not in answer
        print(json.dumps(dict(case=case, turn=i, answer=answer, ms=duration,
                              calls=len(calls), **data), ensure_ascii=False))
    if case == 'rep':
        await page.goto(base + '?depot')
        await page.locator('textarea').wait_for()
        body = await page.locator('body').inner_text()
        assert 'Malick' not in body and '000' not in body
    await page.wait_for_timeout(400)
    await page.screenshot(path=f'{sys.argv[1]}-{width}-{case}.png')
    await context.close()


async def main():
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(executable_path=shutil.which('chromium'))
        await asyncio.gather(*(replay(browser, key, questions) for key, questions in cases.items()))
        await browser.close()


asyncio.run(main())
