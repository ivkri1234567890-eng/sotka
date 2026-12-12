"""Mobile-width Chromium test: new measurement cards, comments and persistence."""
import json, os
from pathlib import Path
from playwright.sync_api import sync_playwright
from thickness_ui import make_server, open_room
from media_roundtrip import enter_app

server,url=make_server()
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
  page=browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True).new_page()
  errors=[];page.on('pageerror',lambda error: errors.append(str(error)));page.on('dialog',lambda dialog: dialog.accept())
  page.goto(url);enter_app(page)
  page.evaluate("""() => {DB.projects=[{id:'survey-extra',name:'Проверка',rooms:[{id:'loggia',name:'Лоджия',walls:[{len:4,t:0},{len:3,t:90},{len:4,t:90},{len:3,t:90}],closed:true,h:2.7,ops:[],points:[],rads:[],fin:{},cnt:{}}],layout:{loggia:{x:0,y:0,rot:0,status:'confirmed'}},links:[],doorLinks:[]}];writeDB()}""")
  page.reload();enter_app(page);open_room(page,'survey-extra','loggia')
  def step(k):page.locator('.steps28 [data-k="'+k+'"]').click()
  def field(k,v):
   el=page.locator('[data-pe="'+k+'"]');el.fill(str(v));el.dispatch_event('change')
  step('window');page.locator('[data-a=add28][data-t=panoramic]').click()
  assert page.locator('[data-pe=y]').count()==0
  field('w',2200);field('h',2450)
  page.locator('[data-detail-comment]').fill('Панорама в пол')
  assert page.evaluate("RM().ops[0].sill===0 && RM().ops[0].h===2.45 && RM().ops[0].comment==='Панорама в пол'")
  print('PASS mobile panoramic measurements and comment',flush=True)
  for typ,bottom,w,h in [('radio',300,80,80),('intercom',1300,90,210),('fire_button',1100,90,90)]:
   step('socket');page.locator('[data-a=add28][data-t="'+typ+'"]').click()
   for k,v in [('edgeLeft',300),('bottom',bottom),('frameW',w),('frameH',h)]:field(k,v)
   page.locator('[data-detail-comment]').fill('Комментарий '+typ)
   assert page.evaluate("()=>{const o=RM().points.at(-1);return electric28(RM(),o).ok && !!o.comment}")
   assert page.locator('.pe-wrap svg').count()==1
  step('light');page.locator('[data-a=add28][data-t=fire_detector]').click()
  assert page.evaluate("RM().points.at(-1).type==='fire_detector'")
  print('PASS mobile radio, intercom, fire button/detector',flush=True)
  step('radiator');page.locator('[data-a=add28][data-k=radiator]').click()
  page.locator('[data-a=radpipe28]').click()
  dialog=page.locator('dialog.eng-editor');dialog.wait_for(state='visible')
  for k,v in [('edgeOffset',200),('width',1000),('heightEdge',150),('pipeEdge',30),('diameter',25)]:
   dialog.locator('[name="'+k+'"]').fill(str(v))
  dialog.locator('[name=comment]').fill('Подача от стояка')
  dialog.locator('[type=submit]').click()
  dialog.wait_for(state='detached')
  assert page.evaluate("()=>{const e=P().engineering.at(-1);return e.route==='horizontal'&& e.comment==='Подача от стояка'&& !!Eng.horizontalSegment(P(),e)}")
  print('PASS mobile horizontal pipe entered from radiator card',flush=True)
  page.reload();enter_app(page)
  assert page.evaluate("DB.projects[0].engineering.at(-1).comment==='Подача от стояка' && DB.projects[0].rooms[0].ops[0].comment==='Панорама в пол'")
  assert not errors,errors
  print('PASS persisted through reload, no browser JS errors',flush=True)
  browser.close()
finally:server.shutdown()
