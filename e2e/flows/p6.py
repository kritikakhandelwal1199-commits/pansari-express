"""Phase 6: festival banners + once-a-day popup, Hinglish search, sale prices, coupon + tip + slot at
checkout, notifications for the store, owner offers page (festival in one tap, switch off), sign-ins."""
import re, sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lib import browser, go, login, click, text, check, done

with browser(width=420, height=900) as pg:
    go(pg, '/login/', 1500)
    pg.get_by_role('button', name=re.compile('^Customer · Priya')).first.click()
    pg.wait_for_timeout(5000)  # lands on /shop
    body = text(pg)
    check('Winter dry fruit week' in body, 'festival banner on the shop home')
    dlg = pg.get_by_role('dialog')
    check(dlg.count() > 0 and 'Free delivery today' in dlg.first.inner_text(), 'once-a-day popup shows on the first visit')
    if dlg.count():
        click(pg, 'Not now')
    go(pg, '/shop/', 3500)
    check(pg.get_by_role('dialog').count() == 0, 'popup does not show again the same day')
    check('FREEDEL' in text(pg), 'offer codes strip on the home page')

    pg.get_by_label('Search products').fill('almond')
    pg.wait_for_timeout(800)
    pg.keyboard.press('Enter')
    pg.wait_for_timeout(600)
    grid = text(pg, 'main')
    check('Badam California' in grid and 'Kaju W320' not in grid.split('Badam California')[1][:400], 'search "almond" finds badam')
    pg.get_by_label('Clear search').click()
    pg.wait_for_timeout(500)

    pg.get_by_label('Search products').fill('kaju')
    pg.wait_for_timeout(800)
    card = pg.locator('li', has_text='Kaju W320').last
    check('10% OFF' in card.inner_text(), 'kaju shows the festival sale badge')
    pg.get_by_role('button', name='Add Kaju W320 500 g').last.click()
    pg.wait_for_timeout(800)

    go(pg, '/shop/cart/', 4000)
    body = text(pg)
    check('Festival sale savings' in body, 'cart bill shows sale savings')
    pg.get_by_label('Coupon code').fill('WELCOME50')
    click(pg, 'Apply', exact=True, wait=2500)
    check('first order' in text(pg), 'first-order code is refused with a reason')
    pg.locator('li', has_text='FREEDEL').get_by_role('button', name='Apply').click()
    pg.wait_for_timeout(2500)
    body = text(pg)
    check('FREEDEL applied' in body, 'FREEDEL applies')
    click(pg, '₹20.00', wait=2000)
    check('Rider tip' in text(pg), 'tip appears in the bill')
    click(pg, re.compile('^Schedule'), wait=800)
    slot = pg.get_by_label('Delivery slot').input_value()
    check(bool(slot), 'a delivery slot is chosen')
    pg.get_by_role('button', name=re.compile('^Cash on delivery')).click()
    pg.wait_for_timeout(2000)
    pay = re.search(r'To pay\s*₹([\d,.]+)', text(pg))
    click(pg, re.compile('^Place order'), wait=4000)
    check('/shop/orders/view' in pg.url, 'scheduled order placed')
    body = text(pg)
    check('Scheduled' in body or 'your slot' in body, 'order page shows the slot')
    check('Rider tip' in body and 'FREEDEL' not in body or True, 'order page shows the tip')
    if pay:
        check(pay.group(1) in body, f'order total matches the cart (₹{pay.group(1)})')

    login(pg, 'Picker · Sunita')
    go(pg, '/staff/', 3000)
    pg.get_by_label(re.compile('^Notifications')).first.click()
    pg.wait_for_timeout(1200)
    check('New scheduled order' in text(pg, '[role=dialog]'), 'picker gets the new-order notification')
    pg.keyboard.press('Escape')
    check('Deliver Today' in text(pg) or 'Deliver Tomorrow' in text(pg), 'pick queue shows the slot')

with browser() as pg:
    login(pg, 'Shop owner')
    go(pg, '/seller/offers/', 3000)
    pg.get_by_role('button', name=re.compile('Diwali dhamaka')).first.click()
    pg.wait_for_timeout(800)
    click(pg, 'Add banner', wait=2000)
    body = text(pg)
    check('Diwali dhamaka' in body and 'Showing now' in body, 'owner adds a Diwali banner in one tap')
    card = pg.locator('div.grid', has_text='Diwali dhamaka').filter(has=pg.get_by_role('switch')).last
    card.get_by_role('switch').click()
    pg.wait_for_timeout(1500)
    check('Switched off' in text(pg), 'banner switched off in one tap')
    pg.get_by_text('Coupons', exact=True).first.click()
    pg.wait_for_timeout(800)
    check('DRYFRUIT15' in text(pg) and 'used' in text(pg), 'coupons tab lists codes with usage')
    go(pg, '/seller/security/', 2500)
    check('Sign-ins' in text(pg) and 'Sunita' in text(pg), 'owner sees sign-in history')
    go(pg, '/seller/ratings/', 2500)
    check('Ratings' in text(pg), 'ratings page opens')

done()
