import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser(1280, 900) as pg:
    login(pg, 'Compliance · Meera'); go(pg, '/compliance/recalls/', 3000)
    t=text(pg,'main'); i=t.find('Raise recall'); print(t[i:i+500])
    check('No recalls' not in t and 'DH-2609' in t[i:], 'recall for DH-2609 is listed as active')
    login(pg, 'Shop owner'); go(pg, '/seller/', 3500)
    check('Product recall' in pg.inner_text('body'), 'owner dashboard shows the recall warning')
    go(pg, '/pos/', 3500)
    t=pg.inner_text('body'); i=t.find('Dhoop'); print('POS:', t[i:i+50].replace('\n',' ') if i>=0 else 'not listed')
    login(pg, 'Customer · Priya'); go(pg, '/shop/', 3500)
    t=pg.inner_text('body'); i=t.find('Dhoop'); print('SHOP:', t[i:i+160].replace('\n',' ') if i>=0 else 'not listed')
    check(i<0 or 'Out of stock' in t[i:i+200], 'recalled dhoop cannot be bought online')
done()
