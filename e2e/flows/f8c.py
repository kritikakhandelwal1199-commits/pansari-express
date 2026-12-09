import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser(1280, 900) as pg:
    login(pg, 'Super admin · Rahul'); go(pg, '/admin/users/', 3000)
    click(pg, 'Add person', wait=900); dlg=pg.locator('[role=dialog]')
    dlg.get_by_label('Mobile number').fill('9876501234'); dlg.get_by_label('Name').fill('Test Cashier')
    dlg.locator('select').select_option(label='Staff'); dlg.get_by_label('Malviya Nagar Store').check()
    dlg.get_by_role('button', name='Save').click(); pg.wait_for_timeout(2000)
    t=text(pg,'main'); check('Test Cashier' in t and '+919876501234' in t, 'admin added a staff member by mobile number')
    # the new staff signs in with that number (demo OTP) and lands in their app with only their store
    go(pg, '/login/', 1500)
    pg.get_by_placeholder('98XXXXXXXX').fill('9876501234'); pg.get_by_role('button', name=re.compile('Send OTP')).click(); pg.wait_for_timeout(1500)
    pg.get_by_placeholder(re.compile('6-digit')).fill('123456'); pg.get_by_role('button', name=re.compile('Verify')).click(); pg.wait_for_timeout(3000)
    print('landed', pg.url)
    go(pg, '/pos/', 3000); t=pg.inner_text('body')
    check('Malviya Nagar' in t and 'Johari Bazaar Store' not in t.split('Malviya')[0][-200:], 'new staff works at Malviya Nagar only')
    # HSN re-rate
    login(pg, 'Super admin · Rahul'); go(pg, '/admin/hsn/', 2500)
    row=pg.locator('tr', has_text='0802'); row.get_by_role('button', name='Edit').click(); pg.wait_for_timeout(800)
    dlg=pg.locator('[role=dialog]'); print(dlg.inner_text()[:300]); print([l.inner_text()[:30] for l in dlg.locator('label').all()])
