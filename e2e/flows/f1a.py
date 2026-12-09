import sys; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
with browser() as pg:
    go(pg, '/shop/', 3000)
    check('Buy again' in text(pg), 'customer sees Buy again row')
    pg.get_by_role('button', name='Add Chai patti 250 g').first.click(); pg.wait_for_timeout(400)
    pg.get_by_role('button', name='Add Kapur (camphor) 50 g').first.click(); pg.wait_for_timeout(400)
    go(pg, '/shop/cart/', 2500)
    print(buttons(pg))
    t=text(pg,'main'); print(t[:900])
