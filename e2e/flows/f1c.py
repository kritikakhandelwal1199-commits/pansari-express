import sys, re, json; sys.path.insert(0,''+__import__('os').path.dirname(__import__('os').path.dirname(__import__('os').path.abspath(__file__)))+'')
from lib import *
d=json.load(open('/tmp/f1.json'))
with browser(390, 844) as pg:
    login(pg, 'Rider · Vikram'); go(pg, '/rider/', 2500)
    print('RIDER', buttons(pg))
    b=[x for x in buttons(pg) if 'Go on shift' in x]
    if b: click(pg, 'Go on shift', wait=1500)
    check('Go on shift' not in ' '.join(buttons(pg)) , 'rider is on shift')
    login(pg, 'Picker · Sunita'); go(pg, '/staff/', 3000)
    print('STAFF', buttons(pg)); print(text(pg,'main')[:600])
