"""Shared helpers for the click-through tests. A persistent browser profile keeps the demo shop's
state between steps, so each flow can be run (and debugged) one step at a time."""
import re, sys, os
from contextlib import contextmanager
from playwright.sync_api import sync_playwright

BASE = os.environ.get('BASE', 'http://localhost:8770/pansari-express')
PROFILE = os.environ.get('PROFILE', '/tmp/e2e-profile')
IGNORE = re.compile(r'tile\.openstreetmap|Failed to load resource|net::ERR_')
ERRORS: list[str] = []

@contextmanager
def browser(width=1280, height=900):
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(PROFILE, viewport={'width': width, 'height': height}, accept_downloads=True)
        pg = ctx.pages[0] if ctx.pages else ctx.new_page()
        pg.on('pageerror', lambda e: ERRORS.append('PAGEERROR ' + str(e)[:200]))
        pg.on('console', lambda m: m.type == 'error' and not IGNORE.search(m.text) and ERRORS.append(m.text[:200]))
        try:
            yield pg
        finally:
            ctx.close()

def go(pg, path, wait=2000):
    pg.goto(BASE + path)
    pg.wait_for_timeout(wait)
    dismiss_popup(pg)

def dismiss_popup(pg):
    """Closes the once-a-day festival popup if it is showing (a shopper taps "Not now")."""
    d = pg.locator('[role=dialog]', has_text='You will see this once a day')
    if d.count():
        d.get_by_role('button', name='Not now').click()
        pg.wait_for_timeout(300)

def login(pg, label):
    go(pg, '/login/', 1500)
    pg.get_by_role('button', name=re.compile('^' + re.escape(label))).first.click()
    pg.wait_for_timeout(2500)
    dismiss_popup(pg)

def click(pg, name, exact=False, nth=0, wait=1200, scope=None):
    loc = (scope or pg).get_by_role('button', name=name, exact=exact) if isinstance(name, str) else (scope or pg).get_by_role('button', name=name)
    loc.nth(nth).click()
    pg.wait_for_timeout(wait)

def buttons(pg, scope='body'):
    return [t.strip()[:50] for t in pg.locator(f'{scope} button').all_inner_texts() if t.strip()]

def text(pg, sel='body'):
    return pg.inner_text(sel)

def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond:
        CHECKS_FAILED.append(msg)
    return cond

CHECKS_FAILED: list[str] = []

def done():
    print('console/page errors:', ERRORS[:6] if ERRORS else 'none')
    print('FAILED CHECKS:', CHECKS_FAILED if CHECKS_FAILED else 'none')
    sys.exit(1 if CHECKS_FAILED or ERRORS else 0)
