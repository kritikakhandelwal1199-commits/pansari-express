import sys, re; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser(1280, 900) as pg:
    go(pg, '/shop/', 3000)
    pg.locator('button:visible', has_text=re.compile('Delivery|deliver|Ajmer|Station|Home')).first.click(); pg.wait_for_timeout(800)
    pg.get_by_role('button', name='Add a new address').click(); pg.wait_for_timeout(800)
    dlg=pg.locator('[role=dialog]')
    dlg.get_by_label('House / flat, street').fill('12 Station Road ' + str(__import__('time').time())[-4:])
    dlg.get_by_label('Pincode').fill('305001')
    dlg.get_by_role('button', name='Save address').click(); pg.wait_for_timeout(2500)
    t=pg.inner_text('body'); print([l for l in t.split('\n') if re.search('deliver|Ajmer|outside|not', l, re.I)][:6])
    check(re.search(r"don.t deliver|outside|not deliver|can.t deliver", t, re.I) is not None, 'Ajmer address (305001) is refused for delivery')
    go(pg, '/shop/cart/', 2500)
    b=pg.get_by_role('button', name=re.compile('^(Place order|Pay ₹)'))
    check(b.count()==0 or b.first.is_disabled(), 'cannot place an order to an address outside Jaipur')
    # switch back to Home for later tests
    pg.locator('button:visible', has_text=re.compile('Delivery|deliver|Ajmer|Station')).first.click(); pg.wait_for_timeout(800)
    pg.locator('[role=dialog]').get_by_role('button', name=re.compile('^Home House 21')).click(); pg.wait_for_timeout(1500)
done()
