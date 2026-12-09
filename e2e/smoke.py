"""Every role opens every page it can use: no page errors, no console errors, no blank pages.
Run against a built demo site:  python3 e2e/smoke.py http://localhost:8770/pansari-express"""
import sys, re
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8770/pansari-express'
ROLES = {
    'Shop owner': ['/seller', '/seller/orders', '/seller/map', '/seller/riders', '/seller/khata', '/seller/products', '/seller/inventory', '/seller/ledger', '/seller/invoices', '/seller/qr', '/seller/kyc', '/seller/support', '/pos'],
    'Sales boy · Johari Bazaar': ['/seller', '/seller/orders', '/seller/khata', '/seller/inventory', '/pos', '/staff', '/staff/receive', '/staff/count', '/staff/hygiene'],
    'Picker · Sunita': ['/staff', '/staff/receive', '/staff/count', '/staff/hygiene'],
    'Customer · Priya': ['/shop', '/shop/cart', '/shop/orders', '/shop/account'],
    'Rider · Vikram': ['/rider', '/rider/cash', '/rider/kyc'],
    'Rider · Arjun (new)': ['/rider', '/rider/kyc'],
    'Compliance · Meera': ['/compliance', '/compliance/listings', '/compliance/recalls', '/compliance/hygiene', '/compliance/audit'],
    'Super admin · Rahul': ['/admin', '/admin/users', '/admin/zones', '/admin/hsn', '/admin/review', '/admin/audit', '/seller'],
}
IGNORE = re.compile(r'tile\.openstreetmap|Failed to load resource|ERR_NAME_NOT_RESOLVED|net::ERR_')

def login(pg, label):
    pg.goto(BASE + '/login/')
    pg.wait_for_timeout(1500)
    pg.get_by_role('button', name=re.compile('^' + re.escape(label))).first.click()
    pg.wait_for_timeout(2500)

fails = []
with sync_playwright() as p:
    b = p.chromium.launch()
    for role, pages in ROLES.items():
        ctx = b.new_context(viewport={'width': 1280, 'height': 900})
        pg = ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)[:200]))
        pg.on('console', lambda m: m.type == 'error' and not IGNORE.search(m.text) and errs.append(m.text[:200]))
        login(pg, role)
        for path in pages:
            errs.clear()
            pg.goto(BASE + path + '/')
            pg.wait_for_timeout(2200)
            body = pg.inner_text('body')
            bad = [w for w in ('Something went wrong', 'Application error', 'Unhandled', 'Send OTP', 'Sign in to continue', 'not allowed', 'do not have access') if w.lower() in body.lower()]
            ok = len(body.strip()) > 80 and not errs and not bad
            print(('OK  ' if ok else 'FAIL'), role, path, '' if ok else (errs[:2] or bad or 'blank page'))
            if not ok:
                fails.append((role, path, errs[:2], bad))
                pg.screenshot(path=f"/tmp/smoke_{role.split()[0]}_{path.strip('/').replace('/', '_') or 'root'}.png")
        ctx.close()
    b.close()
print('\nFAILURES', len(fails))
sys.exit(1 if fails else 0)
