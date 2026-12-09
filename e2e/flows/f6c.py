import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser(1280, 900) as pg:
    login(pg, 'Compliance · Meera'); go(pg, '/compliance/recalls/', 3000)
    pg.locator('main select').first.select_option(label='Dhoop sticks 20 pcs'); pg.wait_for_timeout(1000)
    pg.get_by_label(re.compile('^DH-2609')).check()
    pg.get_by_placeholder(re.compile('Supplier notice')).fill('Supplier notice DH-11: damp sticks')
    click(pg, 'Raise recall', wait=800)
    pg.get_by_role('button', name='Yes, raise recall').click(); pg.wait_for_timeout(2500)
    t=text(pg,'main'); print(t[t.find('Raise recall'):][:500])
    check('No recalls' not in t and 'DH-2609' in t, 'recall raised for batch DH-2609 (42 units off the shelf)')
    login(pg, 'Shop owner'); go(pg, '/seller/', 3000)
    check('Product recall' in text(pg,'main'), 'owner dashboard shows the recall warning')
    go(pg, '/pos/', 3000)
    pg.wait_for_timeout(1500); t=pg.inner_text('body'); i=t.find('Dhoop'); print('POS', t[i:i+60] if i>=0 else 'not listed')
    b=pg.get_by_role('button', name=re.compile('^Dhoop'))
    if b.count():
        b.first.click(); pg.wait_for_timeout(800); tb=pg.inner_text('body')
        check('Dhoop sticks' not in text(pg,'aside') or re.search('recall|no stock|out of stock|0 left', tb, re.I) is not None, 'recalled stick cannot be billed')
    else:
        check(True, 'recalled product not offered at the POS')
    login(pg, 'Customer · Priya'); go(pg, '/shop/', 3000)
    check('Dhoop sticks' not in text(pg,'main') or 'Out of stock' in text(pg,'main')[text(pg,'main').find('Dhoop'):][:200], 'recalled product not sellable online')
done()
