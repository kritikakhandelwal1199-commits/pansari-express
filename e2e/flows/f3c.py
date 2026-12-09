import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
link=json.load(open('/tmp/f3.json'))['link']
with browser(390, 844) as pg:
    pg.goto('http://localhost:8770'+link); pg.wait_for_timeout(2500)
    pg.get_by_label(re.compile("I.m a person")).check(); pg.wait_for_timeout(300)
    click(pg, 'Start shopping', wait=3000)
    print(buttons(pg)[:6])
    adds=pg.get_by_role('button', name=re.compile('^(ADD|Add )')); print('adds', adds.count())
    adds.nth(0).click(); pg.wait_for_timeout(400); adds=pg.get_by_role('button', name=re.compile('^(ADD|Add )')); adds.nth(2).click(); pg.wait_for_timeout(600)
    click(pg, re.compile('View bill'), wait=1000)
    t=text(pg); i=t.find('Your bill'); print(t[i:i+400])
    shown=re.search(r'Total\s*₹([\d,]+\.\d\d)', t[i:]).group(1)
    click(pg, 'Pay at the counter', wait=3000)
    pg.get_by_text(re.compile("Show the code")).first.click(); pg.wait_for_timeout(800)
    tt=text(pg); print('AFTER', tt[-500:]); print(buttons(pg)[-5:])
    tok=re.search(r'(v1\.k1\.[A-Za-z0-9_.-]+)', text(pg)).group(1)
    check(tok.count('.')>=3, 'checkout code issued for the counter')
    json.dump({'link':link,'tok':tok,'shown':shown}, open('/tmp/f3.json','w'))
