import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
d=json.load(open('/tmp/f1.json')); oid=d['oid']
with browser(390, 844) as pg:
    # invoice PDF (skip on reruns)
    pass
    if False:
     pass
    go(pg, '/shop/orders/view/?id='+oid, 3000)
    try:
        with pg.expect_download(timeout=8000) as dl:
            pg.get_by_role('button', name=re.compile('GST invoice')).click()
        p=dl.value.path(); head=open(p,'rb').read(5)
        check(head==b'%PDF-', 'customer downloads the invoice as a real PDF')
    except Exception as e:
        # some builds open the PDF in a new tab instead of downloading
        pg.wait_for_timeout(1500); check(len(pg.context.pages)>1, f'invoice PDF opens ({type(e).__name__})')
    # wallet order then cancel -> refund
    go(pg, '/shop/account/', 2500)
    bal0=float(re.search(r'Pansari wallet[\s\S]*?₹([\d,]+\.\d\d)', text(pg,'main')).group(1).replace(',',''))
    go(pg, '/shop/', 3000)
    pg.get_by_role('button', name='Add Namak 1 kg').first.click(); pg.wait_for_timeout(300)
    pg.get_by_role('button', name='Add Chakki atta 5 kg').first.click(); pg.wait_for_timeout(300)
    go(pg, '/shop/cart/', 2500)
    pg.get_by_role('button', name=re.compile('^Pansari wallet')).click(); pg.wait_for_timeout(300)
    total=float(re.search(r'To pay\s*₹([\d,]+\.\d\d)', text(pg,'main')).group(1).replace(',',''))
    click(pg, re.compile(r'^Pay ₹'), wait=3500)
    oid2=re.search(r'id=([^&]+)', pg.url).group(1)
    go(pg, '/shop/account/', 2500)
    bal1=float(re.search(r'Pansari wallet[\s\S]*?₹([\d,]+\.\d\d)', text(pg,'main')).group(1).replace(',',''))
    print('BAL', bal0, bal1, total); check(abs((bal0-bal1)-total)<0.01, f'wallet charged ₹{total}')
    go(pg, '/shop/orders/view/?id='+oid2, 2500)
    print(buttons(pg))
    click(pg, re.compile('Cancel'), wait=800)
    dlg=pg.locator('[role=dialog]'); print(buttons(pg,'[role=dialog]'))
    dlg.get_by_role('button', name=re.compile('Cancel order|Yes')).last.click(); pg.wait_for_timeout(2500)
    check('Cancelled' in text(pg,'main'), 'customer cancelled the order')
    go(pg, '/shop/account/', 2500)
    bal2=float(re.search(r'Pansari wallet[\s\S]*?₹([\d,]+\.\d\d)', text(pg,'main')).group(1).replace(',',''))
    check(abs(bal2-bal0)<0.01, 'full refund back to the wallet')
    # outside delivery area
    go(pg, '/shop/', 2500)
    pg.get_by_role('button', name=re.compile('Delivery in')).first.click(); pg.wait_for_timeout(1000)
    print('LOCATION', pg.locator('[role=dialog]').inner_text()[:500])
