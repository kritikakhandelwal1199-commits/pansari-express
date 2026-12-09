import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
from playwright.sync_api import sync_playwright
# A separate fresh phone browser for the walk-in customer (no login), sharing nothing with the shop
link=None
with browser(1280, 900) as pg:
    go(pg, '/seller/qr/', 3000)
    link=[a.get_attribute('href') for a in pg.locator('a').all() if 'store/?s=S1' in (a.get_attribute('href') or '')][0]
with browser(390, 844) as pg:  # same demo backend (localStorage) — the demo keeps guest + shop in one browser
    pg.goto('http://localhost:8770'+link); pg.wait_for_timeout(3000)
    t=text(pg); print(t[:300]); print(buttons(pg)[:8])
    # tampered link
    bad=link[:-3]+('AAA' if not link.endswith('AAA') else 'BBB')
    pg.goto('http://localhost:8770'+bad); pg.wait_for_timeout(2500)
    tb=text(pg); check(re.search(r'not genuine|invalid|fake|tampered', tb, re.I) is not None, 'edited (fake) store QR is rejected')
    print([l for l in tb.split('\n') if l.strip()][:5])
    json.dump({'link':link}, open('/tmp/f3.json','w'))
