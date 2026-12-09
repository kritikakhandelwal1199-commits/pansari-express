import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
d=json.load(open('/tmp/f1.json')); oid=d['oid']; otp=d['otp']
with browser(390, 844) as pg:
    go(pg, '/rider/', 3000)
    click(pg, 'I have collected the bag', wait=2500)
    print('after collect', [b for b in buttons(pg)][:6])
    nxt=[b for b in buttons(pg) if re.search('Start|On my way|Leave', b)]
    if nxt: click(pg, nxt[0], exact=True, wait=2500)
    print('after start', buttons(pg)[:6])
    card = pg.locator('main div').filter(has_text='#'+oid).filter(has=pg.get_by_role('button', name=re.compile('Deliver'))).last
    card.get_by_role('button', name=re.compile('Deliver')).click(); pg.wait_for_timeout(1200)
    dlg=pg.locator('[role=dialog]'); print('DIALOG', dlg.inner_text()[:300])
    inp=dlg.locator('input').first; inp.fill(otp); pg.wait_for_timeout(300)
    print(buttons(pg,'[role=dialog]'))
    dlg.get_by_role('button', name=re.compile('(Confirm|Delivered|Mark)')).last.click(); pg.wait_for_timeout(3000)
    t=text(pg,'main'); print(t[:700])
    check('#'+oid in t.split('Delivered today')[-1] if 'Delivered today' in t else False, 'order shows under delivered today')
    check(re.search(r'Cash in hand\s*₹240\.00', t) is not None, 'rider now holds ₹240 COD cash')
