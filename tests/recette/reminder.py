"""Verify a local draft using simulated intent recognition and real PGlite reads."""
from ui import boot, query, b
for width in [390,1366]:
    page=boot(width,'?simulation')
    page.context.grant_permissions(['clipboard-read','clipboard-write'])
    composer=page.get_by_label('Message à OURY',exact=True)
    composer.wait_for(timeout=25000)
    def route(r):
        data=r.request.post_data_json
        if data['text']=='Dossier Awa Test':
            meaning=dict(action='client_read',fields=[dict(key='person',quote='Awa Test',value='literal')])
        else:
            assert data['context']['clientFollowUp'] and not data['history']
            meaning=dict(action='client_reminder_follow',fields=[])
        r.fulfill(json={'meaning':meaning})
    page.route('**/api/interpret',route)
    ledger="select sum(balance_xof)::int as due,(select count(*) from payments) as payments from v_client_balances"
    start=query(page,ledger)
    for i,t in enumerate(['Dossier Awa Test','Prépare-lui une relance WhatsApp']):
        composer.fill(t)
        page.get_by_label('Envoyer',exact=True).click()
        page.locator('.hub-assistant .items-start > .rounded-bl-md').nth(i).wait_for()
    draft=page.get_by_label('Message à relire',exact=True)
    value=draft.input_value()
    assert '41000' in ''.join(value.split()) and 'retard' not in value
    assert 'Awa Test' not in value and 'Depotek' not in value
    edited=value+' **Bonne journée.**'
    draft.fill(edited)
    page.get_by_role('button',name='Copier le message',exact=True).click()
    page.get_by_text('Message copié',exact=True).wait_for()
    assert page.evaluate('navigator.clipboard.readText()')==edited
    assert query(page,ledger)==start
    assert 'Bonne journée' not in page.evaluate('JSON.stringify([localStorage,sessionStorage])')
    assert not page.evaluate('document.documentElement.scrollWidth>innerWidth')
    print('PASS',width,start,flush=True)
    page.close()
b.close()
