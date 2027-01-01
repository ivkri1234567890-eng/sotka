"""Isolated real Chromium UI + downloads on synthetic project only."""
import hashlib, re, threading, mimetypes, tempfile
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[2]
test_hash=hashlib.sha256(b'123456').hexdigest().encode()
class LocalSite(BaseHTTPRequestHandler):
 def do_GET(self):
  rel=urlsplit(self.path).path.removeprefix('/sotka/')
  if rel.endswith('/'):rel+='index.html'
  f=root/rel
  if not f.is_file() or not f.resolve().is_relative_to(root):self.send_error(404);return
  body=f.read_bytes()
  if rel=='gate.js':body=re.sub(rb"H='[a-f0-9]{64}'",b"H='"+test_hash+b"'",body)
  elif rel=='zamer/index.html':body=re.sub(rb"sessionStorage.getItem\('sotka-gate'\)==='[a-f0-9]{64}'",b"sessionStorage.getItem('sotka-gate')==='"+test_hash+b"'",body)
  elif rel=='hub.js':body=b''
  self.send_response(200);self.send_header('Content-Type',mimetypes.guess_type(str(f))[0] or 'application/octet-stream');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
 def log_message(self,*a):pass

def room(rid,w,h):return dict(id=rid,name=rid,h=2.7,walls=[dict(len=n,t=t) for n,t in [(w,0),(h,90),(w,90),(h,90)]],closed=True,ops=[],points=[],fin={})
def enter(page):
 page.goto(base+'zamer/')
 gate=page.locator('#sotkaGate')
 if gate.count():gate.get_by_label('Пароль').fill('123456');gate.get_by_role('button',name='Войти').click();gate.wait_for(state='detached')
 page.locator('[data-a=newproj]').wait_for()

def setup_sketch(page, new_project=False):
 if new_project:
  page.locator('[data-a=newproj]').click()
  page.locator('[data-a=tab][data-t=rooms]').click()
  page.locator('[data-finger-mode=finger]').click()
 page.locator('[data-a=addroom]').first.click()
 board=page.locator('[data-finger-board]')
 board.wait_for()
 board.scroll_into_view_if_needed()
 for x,y in [(0.2,0.2),(0.8,0.2),(0.8,0.8),(0.2,0.8)]:
  box=board.bounding_box()
  pos={'x':box['width']*x,'y':box['height']*y}
  if page.context.pages[0].evaluate('navigator.maxTouchPoints>0'): board.tap(position=pos)
  else: board.click(position=pos)
 page.locator('[data-finger-action=close]').click()
 assert page.locator('[data-finger-length]').count()==4

def values(page):
 return page.locator('[data-finger-length]').evaluate_all('(els)=>els.map(e=>e.value)')
def fill(page, vals):
 for i,v in enumerate(vals):page.locator('[data-finger-length]').nth(i).fill(v)

with ThreadingHTTPServer(('127.0.0.1',0),LocalSite) as srv,sync_playwright() as pw:
 threading.Thread(target=srv.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{srv.server_port}/sotka/'
 browser=pw.chromium.launch(channel='chrome',args=['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 for name,width,height,mobile in [('mobile',390,844,True),('desktop',1280,900,False)]:
  context=browser.new_context(viewport={'width':width,'height':height},is_mobile=mobile,has_touch=mobile,service_workers='block')
  page=context.new_page();page.set_default_timeout(20000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)));enter(page)
  setup_sketch(page,True)
  unit=page.locator('[data-finger-unit]')
  assert unit.input_value()=='mm'
  assert page.locator('[data-finger-length]').first.get_attribute('inputmode')=='numeric'
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
  original=page.evaluate('JSON.stringify(DB)')
  preview=page.locator('[data-finger-preview]')
  assert '0 из 4' in preview.inner_text()
  # A geometric selection must focus the corresponding field in one gesture.
  wall=page.locator('[data-finger-wall="2"]')
  wall.locator('circle').scroll_into_view_if_needed()
  if mobile: wall.locator('circle').tap()
  else: wall.locator('circle').click()
  assert page.evaluate('document.activeElement.dataset.fingerLength')=='2'
  assert wall.get_attribute('aria-pressed')=='true'
  assert page.locator('[data-finger-wall][aria-pressed=true]').count()==1
  assert values(page)==['','','',''] and page.evaluate('JSON.stringify(DB)')==original
  page.locator('[data-finger-length]').nth(2).fill('4000')
  page.locator('[data-finger-length]').nth(0).focus()
  assert page.locator('[data-finger-wall="0"]').get_attribute('aria-pressed')=='true'
  assert page.locator('[data-finger-wall="2"]').get_attribute('aria-pressed')=='false'
  assert values(page)==['','','4000',''] and page.evaluate('JSON.stringify(DB)')==original
  print('PASS',name,'one direct board gesture focuses wall 3; field focus highlights correct wall; DB unchanged',flush=True)
  wall=page.locator('[data-finger-wall="3"]')
  wall.focus()
  wall.press('Enter')
  assert page.evaluate('document.activeElement.dataset.fingerLength')=='3'
  assert wall.get_attribute('aria-pressed')=='true'
  assert page.evaluate('JSON.stringify(DB)')==original
  print('PASS',name,'keyboard selects wall 4 without changing values',flush=True)
  fill(page,['','','',''])
  fill(page,['4000','3000','','3000'])
  assert '3 из 4' in preview.inner_text() and 'площадь:' not in preview.inner_text().lower()
  fill(page,['12000','3000','4000','3000'])
  assert 'не замыкается' in preview.inner_text()
  assert page.evaluate('JSON.stringify(DB)')==original
  fill(page,['4000','3000','4000','3000'])
  assert '12 м²' in preview.inner_text() and '14 м.' in preview.inner_text()
  assert page.evaluate('JSON.stringify(DB)')==original
  unit.select_option('m')
  assert '12 м²' in preview.inner_text() and '14 м.' in preview.inner_text()
  unit.select_option('mm')
  assert '12 м²' in preview.inner_text() and values(page)==['4000','3000','4000','3000']
  print('PASS',name,'live incomplete and impossible contour, valid 12m2/14m preview, unit invariant, DB untouched',flush=True)
  page.once('dialog',lambda d:d.dismiss())
  page.locator('[data-finger-action=clear]').click()
  assert values(page)==['4000','3000','4000','3000'] and '12 м²' in preview.inner_text()
  assert page.evaluate('JSON.stringify(DB)')==original
  page.once('dialog',lambda d:d.accept())
  page.locator('[data-finger-action=clear]').click()
  assert page.locator('[data-finger-form]').count()==0 and page.evaluate('JSON.stringify(DB)')==original
  board=page.locator('[data-finger-board]');board.scroll_into_view_if_needed()
  for x,y in [(0.2,0.2),(0.8,0.2),(0.8,0.8),(0.2,0.8)]:
   box=board.bounding_box();pos={'x':box['width']*x,'y':box['height']*y}
   if mobile:board.tap(position=pos)
   else:board.click(position=pos)
  page.locator('[data-finger-action=close]').click()
  assert page.locator('[data-finger-length]').count()==4 and '0 из 4' in preview.inner_text()
  print('PASS',name,'explicit clear cancel preserves all values, confirmed clear resets only draft',flush=True)
  fill(page,['4000','3000','','3000'])
  unit.select_option('m')
  assert values(page)==['4','3','','3'] and unit.input_value()=='m'
  assert page.locator('[data-finger-length]').first.get_attribute('inputmode')=='decimal'
  unit.select_option('mm');assert values(page)==['4000','3000','','3000']
  print('PASS',name,'default mm, mixed blank+filled exact unit conversion',flush=True)
  fill(page,['4000','3000','3.5','3000'])
  unit.select_option('m')
  assert unit.input_value()=='mm' and values(page)==['4000','3000','3.5','3000']
  assert page.locator('[data-finger-length]').nth(2).get_attribute('aria-invalid')=='true'
  assert page.evaluate('JSON.stringify(DB)')==original
  print('PASS',name,'invalid unit switch rejected with fields and project intact',flush=True)
  fill(page,['4','3','4','3'])
  page.once('dialog',lambda d:d.dismiss())
  page.locator('[data-finger-form] button[type=submit]').click()
  assert page.locator('[data-finger-form]').count()==1 and page.evaluate('JSON.stringify(DB)')==original
  assert values(page)==['4','3','4','3']
  print('PASS',name,'accidental all-tiny mm contour cancellation preserves draft and database',flush=True)
  fill(page,['4000','3000','4000','3000'])
  page.locator('[data-finger-form] button[type=submit]').click()
  page.locator('[data-a=addroom]').first.wait_for()
  assert page.evaluate('P().rooms[0].walls.map(w=>w.len).join(",")==="4,3,4,3" && P().rooms[0].closed && Math.abs(geo(P().rooms[0]).floor-12)<1e-7')
  first=page.evaluate('JSON.stringify(P().rooms[0])')
  print('PASS',name,'actual 4x3m finger sketch saved as 12m²',flush=True)
  setup_sketch(page)
  assert page.locator('[data-finger-unit]').input_value()=='mm'
  page.locator('[data-finger-unit]').select_option('m')
  fill(page,['4,125','3,5','4,125','3,5'])
  page.locator('[data-finger-unit]').select_option('mm')
  assert values(page)==['4125','3500','4125','3500']
  page.locator('[data-finger-unit]').select_option('m')
  assert values(page)==['4,125','3,5','4,125','3,5']
  page.locator('[data-finger-form] button[type=submit]').click()
  page.locator('[data-a=addroom]').first.wait_for()
  assert page.evaluate('P().rooms[1].walls.map(w=>w.len).join(",")==="4.125,3.5,4.125,3.5" && Math.abs(geo(P().rooms[1]).floor-14.4375)<1e-7')
  assert page.evaluate('JSON.stringify(P().rooms[0])')==first
  original=page.evaluate('localStorage.getItem("zs:db")')
  page.reload();page.wait_for_function('typeof DB!=="undefined" && DB.projects.length===1 && DB.projects[0].rooms.length===2')
  gate=page.locator('#sotkaGate')
  if gate.is_visible():gate.get_by_label('Пароль').fill('123456');gate.get_by_role('button',name='Войти').click();gate.wait_for(state='detached')
  assert page.evaluate('localStorage.getItem("zs:db")')==original and not errors,errors
  print('PASS',name,'fractional metres roundtrip, prior room immutable, reload exact DB',flush=True)
  context.close()
 browser.close();srv.shutdown()
