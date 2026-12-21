from ui import *

def ask(pg, question, expected):
    answers = pg.locator('.hub-assistant .items-start > .rounded-bl-md')
    before = answers.count()
    pg.locator('textarea').fill(question)
    pg.get_by_label('Envoyer', exact=True).click()
    pg.wait_for_function("""([i,text])=>[...document.querySelectorAll('.hub-assistant .items-start > .rounded-bl-md')][i]?.innerText.includes(text)""",arg=[before,expected],timeout=18000)

for width in (390, 1366):
    page = boot(width)
    hits=[]
    def api(route):
        req=route.request.post_data_json
        hits.append(req)
        assert not any('A1' in x['answer'] or 'F1' in x['answer'] for x in req['history'])
        if 'stockEvidence' in req:
            assert '23 carton' in req['stockEvidence'] and '41 carton' in req['stockEvidence']
            assert 'A1' not in req['stockEvidence'] and 'F1' not in req['stockEvidence']
            reply='Je garderais le thon en priorité. Les réservations restent à vérifier.'
            if req['text'].startswith('Et si'):
                assert req['context']['stockAdviceFollowUp'] and 'Je garderais' in req['history'][-1]['answer']
                reply='Avec moins de trésorerie, je commanderais en deux fois.'
            event={'type':'text','value':reply}
        elif 'supplier' in req['text']:
            assert 'stockEvidence' not in req
            assert all('Je garderais' not in x['answer'] for x in req['history'])
            event={'type':'text','value':'First ask for a sample and check the manufacturer.'}
        else:
            return route.fulfill(json={'meaning':{'action':'stock_advice','fields':[]}})
        route.fulfill(content_type='application/x-ndjson',body=json.dumps(event)+'\n'+json.dumps({'type':'done','sources':[]})+'\n')
    page.route('**/api/interpret',api)
    before=query(page,'select count(*) as n from stock_movements')
    ask(page,'Je ne veux pas me retrouver seulement avec la sole, what would you do?', 'essai fictif')
    ask(page,'Et si je veux préserver le cash ?', 'commanderais en deux fois')
    ask(page,'How should I vet a supplier?', 'check the manufacturer')
    after=query(page,'select count(*) as n from stock_movements')
    assert before==after and len(hits)==5
    print(f'{width}px: advice + follow-up + topic switch, no stock write (model mocked)',flush=True)
b.close()
