import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser(1280, 900) as pg:
    login(pg, 'Super admin · Rahul'); go(pg, '/admin/hsn/', 2500)
    row=pg.locator('tr', has_text='0802'); row.get_by_role('button', name='Edit').click(); pg.wait_for_timeout(800)
    dlg=pg.locator('[role=dialog]'); dlg.locator('select').select_option(label='5%'); dlg.get_by_role('button', name='Save').click(); pg.wait_for_timeout(2000)
    print([l for l in pg.inner_text('body').split('\n') if re.search('updated|re-rated|product', l, re.I)][:3])
    check(re.search(r'0802[\s\S]{0,60}5%', text(pg,'main')) is not None, 'GST rate for almonds (HSN 0802) changed to 5%')
    login(pg, 'Sales boy · Johari Bazaar'); go(pg, '/pos/', 3500)
    pg.get_by_role('button', name=re.compile('^Badam')).first.click(); pg.wait_for_timeout(500)
    check('GST 5%' in text(pg,'aside'), 'POS now bills almonds at 5% GST')
    # set back to 12% to leave demo as it was
    login(pg, 'Super admin · Rahul'); go(pg, '/admin/hsn/', 2500)
    row=pg.locator('tr', has_text='0802'); row.get_by_role('button', name='Edit').click(); pg.wait_for_timeout(800)
    dlg=pg.locator('[role=dialog]'); dlg.locator('select').select_option(label='12%'); dlg.get_by_role('button', name='Save').click(); pg.wait_for_timeout(1500)
done()
