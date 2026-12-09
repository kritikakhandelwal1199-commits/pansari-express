import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
d=json.load(open('/tmp/f1.json')); oid=d['oid']
with browser(390, 844) as pg:
    go(pg, '/staff/', 3000)
    sel = pg.locator('select').last
    print('OPTIONS', sel.locator('option').all_inner_texts())
    sel.select_option(label='Vikram Singh · 1 on hand'); pg.wait_for_timeout(2000)
    print(text(pg,'main')[-400:])
    pg.get_by_text('Start picking').last.click(); pg.wait_for_timeout(3000)
    print('URL', pg.url); print(buttons(pg)); print(text(pg,'main')[:900])
