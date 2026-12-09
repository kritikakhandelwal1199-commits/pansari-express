import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
d=json.load(open('/tmp/f1.json')); oid=d['oid']
with browser(390, 844) as pg:
    go(pg, '/staff/pick/?id='+oid, 3000)
    pg.get_by_role('button', name=re.compile('Kapur')).click(); pg.wait_for_timeout(500)
    pg.get_by_role('button', name=re.compile('Chai patti')).click(); pg.wait_for_timeout(500)
    b=buttons(pg); print(b)
    check(any('Picked 2 of 2' in x or 'Packed' in x or 'Mark packed' in x for x in b+[text(pg,'main')]), 'both items ticked')
    click(pg, re.compile('(mark packed|Packed|Done)', re.I), nth=0, wait=3000)
    print(pg.url); print(text(pg,'main')[:400])
