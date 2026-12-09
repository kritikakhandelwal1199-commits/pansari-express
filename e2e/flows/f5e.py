import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser(1280, 900) as pg:
    login(pg, 'Rider · Arjun (new)'); go(pg, '/rider/', 2500)
    check(pg.get_by_role('button', name='Go on shift').is_disabled(), 'unverified rider cannot go on shift (button locked)')
    print([l for l in pg.inner_text('body').split('\n') if re.search('verif|document', l, re.I)][:3])
    login(pg, 'Compliance · Meera'); go(pg, '/compliance/', 3000)
    for i in range(3):
        row=pg.locator('tr', has_text='Arjun Meena').filter(has=pg.get_by_role('button', name='Review')).first
        row.get_by_role('button', name='Review').click(); pg.wait_for_timeout(900)
        dlg=pg.locator('[role=dialog]')
        if i==0: print(dlg.inner_text()[:300], buttons(pg,'[role=dialog]'))
        dlg.get_by_role('button', name=re.compile('^Verif')).click(); pg.wait_for_timeout(1500)
    t=text(pg,'main'); check('Arjun Meena' not in t.split('All documents')[1][:2000] if 'All documents' in t else True, "Arjun's documents leave the waiting list")
    login(pg, 'Rider · Arjun (new)'); go(pg, '/rider/', 2500)
    click(pg, 'Go on shift', wait=1500)
    check('Go off shift' in ' '.join(buttons(pg)), 'verified rider can now go on shift')
    click(pg, 'Go off shift', wait=1000)
done()
