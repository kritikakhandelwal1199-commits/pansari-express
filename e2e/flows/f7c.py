import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser(390, 844) as pg:
    login(pg, 'Picker · Sunita'); go(pg, '/staff/hygiene/', 3000)
    pg.locator('main select').first.select_option('COLD_CHAIN'); pg.wait_for_timeout(600)
    print(text(pg,'main')[:500]); print([ (l.get_attribute('placeholder'), l.get_attribute('inputmode')) for l in pg.locator('main input').all()])
    inp=[l for l in pg.locator('main input').all() if (l.get_attribute('inputmode') or '') in ('decimal','numeric')]
    if inp: inp[0].fill('14')
    ys=pg.get_by_role('button', name='Yes', exact=True)
    for i in range(ys.count()): ys.nth(i).click(); pg.wait_for_timeout(80)
    pg.wait_for_timeout(300); body=pg.inner_text('body'); print([l for l in body.split('\n') if re.search('°|warm|range|temperat', l, re.I)][:5])
    tx=pg.locator('main textarea, main input[placeholder="What is wrong, and what you did"]')
    if tx.count(): tx.first.fill('Fridge door left open; closed and rechecked')
    pg.get_by_role('button', name='Submit checklist').click(); pg.wait_for_timeout(2000)
    tt=text(pg,'main'); print(tt[tt.find('Last 14 days'):][:250])
    check(re.search(r'Cool storage[\s\S]{0,120}problem', tt) is not None, '14 °C in cool storage is flagged as a problem')
    login(pg, 'Compliance · Meera'); go(pg, '/compliance/hygiene/', 3000)
    print(text(pg,'main')[:600]); print(buttons(pg)[:10])
