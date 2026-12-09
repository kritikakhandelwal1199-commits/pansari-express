import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
d=json.load(open('/tmp/f3.json'))
def redeem(pg, tok):
    pg.get_by_role('button', name='Walk-in QR').click(); pg.wait_for_timeout(800)
    pg.get_by_placeholder('…or paste the code').fill(tok); pg.get_by_role('button', name='Load').click(); pg.wait_for_timeout(2000)
def bill(pg, method='Cash'):
    pg.locator('aside').get_by_role('button', name=method, exact=True).click(); pg.wait_for_timeout(800)
    dlg=pg.locator('[role=dialog]')
    dlg.get_by_role('button', name=re.compile('print bill')).click(); pg.wait_for_timeout(3000)
    t=text(pg); m=re.search(r'Tax invoice\s*(PX/\d\d-\d\d/\d+)\s*₹([\d,]+\.\d\d)', t)
    return m, t
with browser(1280, 900) as pg:
    login(pg, 'Sales boy · Johari Bazaar'); go(pg, '/pos/', 3500)
    redeem(pg, d['tok'])
    t=text(pg); check('Walk-in cart loaded' in t, 'cashier loads the walk-in cart from the code')
    m,t=bill(pg,'Cash'); check(m is not None and m.group(2)==d['shown'], f"walk-in bill matches the customer's phone total ₹{d['shown']}")
    pg.get_by_role('button', name='Next customer').click(); pg.wait_for_timeout(800)
    redeem(pg, d['tok']); t=text(pg)
    check('already used' in t, 'same checkout code cannot be used twice')
    # direct counter bills
    pg.keyboard.press('Escape'); go(pg, '/pos/', 3000)
    pg.get_by_role('button', name=re.compile('^Kapur')).first.click(); pg.wait_for_timeout(300)
    m,t=bill(pg,'UPI'); check(m is not None, f'UPI counter bill issued {m.group(1) if m else ""}')
    pg.get_by_role('button', name='Next customer').click(); pg.wait_for_timeout(800)
    # B2B: bad GSTIN refused, good one gives B2B invoice
    pg.get_by_role('button', name=re.compile('^Kaju')).first.click(); pg.wait_for_timeout(300)
    pg.get_by_text('+ Customer name / GSTIN').click(); pg.wait_for_timeout(400)
    ins=pg.locator('aside input'); print([i.get_attribute('placeholder') for i in ins.all()])
    gst=[i for i in ins.all() if 'GST' in (i.get_attribute('placeholder') or '').upper() or 'gst' in (i.get_attribute('aria-label') or '').lower()]
    gst=gst[0] if gst else ins.nth(1)
    gst.fill('08ABCDE1234F1Z9'); pg.wait_for_timeout(400)
    tb=text(pg,'aside'); check(re.search(r'(check|invalid|wrong)', tb, re.I) is not None and 'Valid GSTIN' not in tb, 'wrong GSTIN check digit is caught')
    json.dump(d, open('/tmp/f3.json','w'))
done()
