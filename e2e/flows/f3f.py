import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser(1280, 900) as pg:
    go(pg, '/pos/', 3000)
    pg.get_by_role('button', name=re.compile('^Kaju')).first.click(); pg.wait_for_timeout(300)
    pg.get_by_text('+ Customer name / GSTIN').click(); pg.wait_for_timeout(400)
    pg.get_by_placeholder('Customer name').fill('Sharma Traders')
    pg.get_by_placeholder('GSTIN (B2B)').fill('27AAPFU0939F1ZV'); pg.wait_for_timeout(400)
    check('Valid GSTIN' in text(pg,'aside'), 'valid GSTIN accepted (B2B)')
    pg.locator('aside').get_by_role('button', name='Cash', exact=True).click(); pg.wait_for_timeout(800)
    pg.locator('[role=dialog]').get_by_role('button', name=re.compile('print bill')).click(); pg.wait_for_timeout(3500)
    t=text(pg); print([l for l in t.split('\n') if re.search('B2B|IRN|invoice|PX/', l)][:6])
    check(re.search(r'PX/\d\d-\d\d/\d+', t) is not None, 'B2B bill issued')
    try:
        with pg.expect_download(timeout=8000) as dl:
            pg.get_by_role('button', name=re.compile('A4')).first.click()
        check(open(dl.value.path(),'rb').read(5)==b'%PDF-', 'A4 GST invoice PDF downloads')
    except Exception as e:
        pg.wait_for_timeout(1500); check(len(pg.context.pages)>1, f'A4 invoice opens in a new tab')
    # invoices page: B2B badge + IRN
    login(pg, 'Shop owner'); go(pg, '/seller/invoices/', 3000)
    t=text(pg,'main'); check('B2B' in t, 'B2B invoice listed in Invoices & GST')
done()
