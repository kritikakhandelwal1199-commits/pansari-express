import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser() as pg:
    go(pg, '/shop/cart/', 2500)
    pg.get_by_role('button', name=re.compile('^Cash on delivery')).click(); pg.wait_for_timeout(300)
    print(buttons(pg)); click(pg, re.compile(r'^(Place order|Pay ₹)'), wait=3500)
    url=pg.url; t=text(pg,'main')
    m=re.search(r'id=([^&]+)', url); oid=m.group(1) if m else None
    otp=re.search(r'Delivery code[\s\S]{0,80}?(\d{4})', t)
    print('URL', url); print(t[:500])
    check(oid is not None, 'order placed and opened')
    json.dump({'oid':oid,'otp': otp.group(1) if otp else None}, open('/tmp/f1.json','w'))
