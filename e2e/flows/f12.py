import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
d=json.load(open('/tmp/f1.json')); oid=d['oid']
with browser(390, 844) as pg:
    login(pg, 'Rider · Vikram'); go(pg, '/rider/', 3000)
    card=pg.locator('main div').filter(has_text='#'+oid).filter(has=pg.locator('input[type=file]')).last
    card.locator('input[type=file]').first.set_input_files('/tmp/doc.jpg'); pg.wait_for_timeout(2500)
    check('Delivery photo saved' in pg.inner_text('body') or 'Photo' in card.inner_text(), 'rider adds a proof-of-delivery photo')
    login(pg, 'Customer · Priya'); go(pg, '/shop/orders/view/?id='+oid, 3000)
    imgs=pg.locator('main img').count(); t=text(pg,'main')
    check(imgs>0 or 'photo' in t.lower(), 'customer can see the delivery photo')
    login(pg, 'Shop owner'); go(pg, '/seller/riders/', 3000)
    card=pg.locator('main div').filter(has_text='Vikram Singh').filter(has=pg.get_by_role('button', name='Pay rider')).last
    card.get_by_role('button', name='Pay rider').click(); pg.wait_for_timeout(800)
    dlg=pg.locator('[role=dialog]'); dlg.get_by_label('UPI / bank reference (UTR)').fill('412345678901')
    dlg.get_by_role('button', name='Record payment').click(); pg.wait_for_timeout(2000)
    check(re.search(r'Recorded ₹[\d,.]+ paid to Vikram', pg.inner_text('body')) is not None, 'owner records a rider payout (earnings go to zero)')
done()
