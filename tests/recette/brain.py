"""Exercise the consolidated simulation, including source separation. Stub only the model."""
from ui import boot, query, b
for width in [390,1366]:
    page=boot(width,'?simulation')
    page.locator('textarea').wait_for(timeout=22000)
    def ledger():
        return query(page,"""select (select sum(balance_xof)::int from v_receivables) due,
          (select sum(amount_xof)::int from payments) paid,(select count(*)::int from invoices) invoices,
          (select count(*)::int from stock_movements) movements""")
    initial=ledger()
    assert initial[0]['due']==41000 and initial[0]['paid']==32200 and initial[0]['invoices']==5
    turns=[]
    def model(route):
        data=route.request.post_data_json
        if 'brief' in data:
            facts=data['brief']['facts']
            assert len(data['brief']['previous'])==len(turns)
            assert set(facts)=={'clients','rotation','margin','commercial','stock','payments','audit','supply'}
            assert 'REG01' in facts['margin'] and '400 F' in facts['margin']
            assert 'dans 3 j' in facts['rotation']
            assert 'Malick' not in facts['clients'] and 'Awa Test' not in facts['commercial']
            assert '41 000 F' in ' '.join(facts['clients'].split())
            assert '200 000 F dus' in ' '.join(facts['commercial'].split())
            assert 'ALMADIES 2 · ODS · 20 cartons' in facts['stock']
            turns.append(data['text'])
            route.fulfill(json=dict(steps=[dict(advice='Vérifie le lot de poulet puis appelle le client régulier.',sources=['margin','rotation']),
              dict(advice='Demande une date de règlement sans confondre dette et stock confié.',sources=['commercial','clients'])]))
        else:
            assert 'Awa Test' not in str(data['history'])
            assert 'Malick' not in str(data['context'])
            if data['text']=='Stock FOIRE':
                action='stock'
            else:
                assert data['context']['briefFollowUp']==bool(turns)
                action='direction_brief'
            route.fulfill(json={'meaning':dict(action=action,fields=[])})
    page.route('**/api/interpret',model)
    for i,q in enumerate(['Fais-moi un point direction','Et si la rotation ralentit ?','Stock FOIRE']):
        page.locator('textarea').fill(q)
        page.get_by_label('Envoyer',exact=True).click()
        s=page.locator('.hub-assistant .items-start > .rounded-bl-md').nth(i).inner_text(timeout=18000)
        if i<2:
            assert '400 F' in s and 'Awa Test' in s
        else:
            assert 'FOIRE · BOXUS · 39 cartons' in s and 'ALMADIES' not in s and 'Awa Test' not in s
        assert not page.evaluate('document.documentElement.scrollWidth>innerWidth')
        assert ledger()==initial
    assert len(turns)==2
    assert 'Awa Test' not in page.evaluate('JSON.stringify([localStorage,sessionStorage])')
    print('PASS',width,initial,flush=True)
    page.close()
b.close()
