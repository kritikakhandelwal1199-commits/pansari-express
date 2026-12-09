import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
W=r'Pansari wallet[\s\S]*?₹([\d,]+\.\d\d)'
with browser(1280, 900) as pg:
    login(pg, 'Customer · Priya'); go(pg, '/shop/account/', 2500)
    bal0=float(re.search(W, text(pg,'main')).group(1).replace(',',''))
    go(pg, '/shop/', 3000); pg.get_by_role('button', name='Add Kishmish 250 g').first.click(); pg.wait_for_timeout(300)
    go(pg, '/shop/cart/', 2500)
    click(pg, re.compile('^UPI'), wait=300); click(pg, re.compile(r'^Pay ₹'), wait=3500)
    oid=re.search(r'id=([^&]+)', pg.url).group(1); paid=float(re.search(r'Total \(UPI[^)]*\)\s*₹([\d,]+\.\d\d)', text(pg,'main')).group(1))
    login(pg, 'Shop owner'); go(pg, '/seller/orders/', 3000)
    card=pg.locator('main div').filter(has_text=oid).filter(has=pg.get_by_role('button', name='Reject')).last
    card.get_by_role('button', name='Reject').click(); pg.wait_for_timeout(800)
    dlg=pg.locator('[role=dialog]'); dlg.locator('input,textarea').first.fill('Item out of stock today')
    dlg.get_by_role('button', name='Confirm').click(); pg.wait_for_timeout(2000)
    login(pg, 'Customer · Priya'); go(pg, '/shop/orders/view/?id='+oid, 2500)
    t=text(pg,'main'); check('Item out of stock today' in t, 'customer sees why the shop rejected the order')
    go(pg, '/shop/account/', 2500)
    bal1=float(re.search(W, text(pg,'main')).group(1).replace(',',''))
    check(abs(bal1-bal0-paid)<0.01, f'paid ₹{paid} refunded to the wallet after the shop rejected it')
done()
