import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser(390, 844) as pg:
    go(pg, '/shop/', 3000)
    click(pg, 'Help', exact=True, wait=1000)
    box=pg.get_by_placeholder('Type your question…'); box.fill('packet phata hua aaya, item damaged'); box.press('Enter'); pg.wait_for_timeout(1500)
    t=pg.inner_text('body'); seg=t[t.rfind('item damaged'):]; print('BOT', seg[:400]); print(buttons(pg)[-6:])
    tp=pg.get_by_role('button', name='Talk to a person'); tp.last.click(); pg.wait_for_timeout(2000)
    t=pg.inner_text('body'); seg=t[t.rfind('Talk to a person'):]; print('BOT2', seg[:400])
    m=re.search(r'(ticket|request)[^\n]*', seg, re.I); check(m is not None, 'customer escalates to a person — a help request is created')
    login(pg, 'Shop owner'); go(pg, '/seller/support/', 3000)
    tt=text(pg,'main'); print(tt[:400]); check('Priya' in tt or 'damaged' in tt.lower(), 'shop sees the help request')
done()
