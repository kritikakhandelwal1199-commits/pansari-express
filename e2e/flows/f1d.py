import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
d=json.load(open('/tmp/f1.json')); oid=d['oid']
with browser(390, 844) as pg:
    go(pg, '/staff/', 3000)
    card = pg.locator('main div', has_text='#'+oid).filter(has=pg.get_by_role('button', name='Accept order')).last
    card.get_by_role('button', name='Accept order').click(); pg.wait_for_timeout(2500)
    print('URL', pg.url); print(buttons(pg)); print(text(pg,'main')[:900])
