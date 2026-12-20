"""Mobile Chromium regression using the isolated local browser test site."""
import functools
import http.server
import os
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright
from media_roundtrip import QuietHandler, enter_app

root=Path(__file__).resolve().parents[2]
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(QuietHandler,directory=str(root)))
threading.Thread(target=srv.serve_forever,daemon=True).start()
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.getenv('ZAMER_CHROMIUM'))
  p=b.new_page(viewport={'width':393,'height':852},has_touch=True,is_mobile=True)
  errors=[]
  p.on('pageerror',lambda e: errors.append(str(e)))
  p.goto(f'http://127.0.0.1:{srv.server_port}/sotka/zamer/')
  enter_app(p)
  p.evaluate("""()=>{const r={id:'ru',name:'Тест',walls:[],h:2.7,ops:[],points:[],fin:{}};DB.projects=[{id:'p',name:'Тест',rooms:[r]}];R={view:'room',pid:'p',rid:'ru',tab:'rooms'};UI.step28='walls';render()}""")
  for length in ('2960.4','2500','2960.4','2500'):
   p.locator('#wlen').fill(length)
   p.locator('[data-a=addwall]').click()
  assert abs(p.evaluate('RM().walls[0].len')-2.9604)<1e-8
  assert p.locator('svg.pe28').get_by_text('2960',exact=True).count()>0
  p.evaluate("()=>{UI.step28='door';render()}")
  p.locator('[data-a=add28][data-k=door]').first.click()
  for field,val in [('aw','800'),('fl','355')]:
   loc=p.locator(f'[data-pe={field}]');loc.fill(val);loc.press('Tab')
  assert p.locator('[data-pe=fr]').input_value()=='1805'
  original=p.evaluate('JSON.stringify(RM().ops)')
  p.get_by_text('Проверить отступ от второго угла, не меняя размеры',exact=True).click()
  p.locator('[data-corner-check]').fill('1818')
  assert 'Расхождение 13 мм' in p.locator('[data-corner-result]').inner_text()
  assert p.evaluate('JSON.stringify(RM().ops)')==original
  assert not errors,errors
  print('PASS mobile Chromium: mm wall input/show, width+corner opposite edge, disagreement leaves geometry untouched')
  b.close()
finally: srv.shutdown()
