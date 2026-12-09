import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
d=json.load(open('/tmp/f1.json')); oid=d['oid']
with browser(390, 844) as pg:
    go(pg, '/staff/pick/?id='+oid, 3000)
    if pg.get_by_role('button', name=re.compile('Tick all|Bag sealed')).count():  # f1f may already have packed it
        pg.get_by_role('button', name=re.compile('Kapur')).click(); pg.wait_for_timeout(400)
        pg.get_by_role('button', name=re.compile('Chai patti')).click(); pg.wait_for_timeout(400)
        click(pg, re.compile('Bag sealed'), wait=3000)
    print(pg.url); print(text(pg,'main')[:500])
    login(pg, 'Rider · Vikram'); go(pg, '/rider/', 3000)
    print('RIDER', buttons(pg)); print(text(pg,'main')[:1200])
