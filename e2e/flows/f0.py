"""Starts the chained flows: the customer signs in on the shared browser profile (f1a expects her)."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lib import login, check, text, done, browser
with browser() as pg:
    login(pg, 'Customer · Priya')
    check('/shop' in pg.url, 'customer signed in')
done()
