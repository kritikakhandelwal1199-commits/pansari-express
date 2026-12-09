import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser(390, 844) as pg:
    go(pg, '/rider/kyc/', 3000)
    pg.locator('input[type=file]').nth(0).set_input_files('/tmp/doc.jpg'); pg.wait_for_timeout(2000)
    pg.get_by_label(re.compile('Only the last 4 digits')).check(); pg.wait_for_timeout(300)
    pg.locator('input[type=file]').nth(0).set_input_files('/tmp/doc.jpg'); pg.wait_for_timeout(2000)
    t=text(pg,'main'); check(t.count('Not uploaded')==0, 'all three rider documents uploaded')
    go(pg, '/rider/', 2500); print(text(pg,'main')[:250]); print(buttons(pg))
    login(pg, 'Compliance · Meera'); go(pg, '/compliance/', 3000)
    t=text(pg,'main'); print(t[:900]); print(buttons(pg)[:14])
