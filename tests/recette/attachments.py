"""Run on an isolated recette build served on loopback. No actual cloud provider."""
import os
from playwright.sync_api import sync_playwright

base = 'http://127.0.0.1:4384/'
with sync_playwright() as playwright:
    for engine, width in [('webkit', 390), ('chromium', 1366)]:
        binary = os.getenv('WEBKIT_BINARY') if engine == 'webkit' else '/usr/bin/chromium'
        browser = getattr(playwright, engine).launch(executable_path=binary)
        page = browser.new_page(viewport={'width': width, 'height': 844}, has_touch=width == 390,
                                is_mobile=width == 390, service_workers='block')
        page.route('**/*', lambda route: route.continue_() if route.request.url.startswith(base)
                   and route.request.method == 'GET' else route.abort())
        page.goto(base)
        def choose(name, mime, data):
            page.get_by_label('Joindre une photo ou des fichiers').click()
            with page.expect_file_chooser() as dialog:
                page.get_by_text('Choisir des fichiers', exact=False).click()
            picker = dialog.value
            accept = picker.element.get_attribute('accept')
            print(engine, name, 'accept', accept, flush=True)
            assert accept is None and picker.is_multiple()
            assert picker.element.get_attribute('capture') is None
            picker.set_files({'name': name, 'mimeType': mime, 'buffer': data})
        choose('Fictif.numbers', 'application/octet-stream', b'unsupported')
        page.get_by_text('exporte ce document', exact=False).wait_for()
        for i in range(2):
            choose('Bon.TXT', 'application/octet-stream', b'Fictif 7321')
            remove = page.get_by_label('Retirer Bon.TXT')
            remove.wait_for()
            if not i:
                remove.click()
            else:
                page.get_by_label('Envoyer', exact=True).click()
                page.get_by_text('Fictif 7321', exact=True).wait_for()
                assert not page.locator('details pre').is_visible()
                page.get_by_text('Voir le texte extrait', exact=True).click()
                assert 'Fictif 7321' in page.locator('details pre').inner_text()
        assert '7321' not in page.evaluate('JSON.stringify([localStorage,sessionStorage])')
        browser.close()
