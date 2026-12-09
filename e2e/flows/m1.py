import re
from playwright.sync_api import sync_playwright
B='http://localhost:8781'; errs=[]; res=[]
IGN=re.compile(r'Failed to load resource|net::ERR_|openstreetmap')
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':390,'height':844}); pg=ctx.new_page()
    pg.on('pageerror', lambda e: errs.append('PAGEERROR '+str(e)[:160])); pg.on('console', lambda m: m.type=='error' and not IGN.search(m.text) and errs.append(m.text[:160]))
    pg.goto(B+'/login'); pg.wait_for_timeout(5000)
    def login(label):
        pg.goto(B+'/login'); pg.wait_for_timeout(3000)
        pg.get_by_text(label, exact=False).first.click(); pg.wait_for_timeout(4000)
    for label, paths in [('Shop owner',['/owner/today','/owner','/owner/khata','/owner/riders','/owner/stock','/owner/kyc']),('Customer · Priya',['/','/cart','/account']),('Picker · Sunita',['/staff']),('Rider · Vikram',['/rider']),('Compliance · Meera',['/compliance']),('Super admin · Rahul',['/admin'])]:
        login(label)
        for path in paths:
            errs.clear(); pg.goto(B+path); pg.wait_for_timeout(3500)
            t=pg.inner_text('body'); ok=len(t.strip())>60 and not errs and 'Sign in to your account' not in t
            res.append(ok); print('OK  ' if ok else 'FAIL', label, path, '' if ok else (errs[:2] or t[:120]))
            if path=='/owner/khata': print('   khata:', 'To collect' in t, 'Sharma ji' in t)
            if path=='/owner/today': print('   today:', 'Sales today' in t, 'Best sellers' in t)
            if path=='/account': print('   my khata:', 'My khata' in t)
            if path=='/': print('   buy again:', 'Buy again' in t)
    pg.screenshot(path='/tmp/m_last.png')
print('FAILURES', res.count(False))
