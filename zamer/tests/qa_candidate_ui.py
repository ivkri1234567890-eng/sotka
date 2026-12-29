"""Isolated real Chromium UI + downloads on synthetic project only."""
import hashlib, re, threading, mimetypes, tempfile
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
from pypdf import PdfReader
import ezdxf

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

with ThreadingHTTPServer(('127.0.0.1',0),LocalSite) as srv,sync_playwright() as pw:
 threading.Thread(target=srv.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{srv.server_port}/sotka/'
 browser=pw.chromium.launch(channel='chrome',args=['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 for name,width,height,mobile in [('mobile',390,844,True),('desktop',1280,900,False)]:
  context=browser.new_context(viewport={'width':width,'height':height},is_mobile=mobile,has_touch=mobile,service_workers='block',accept_downloads=True)
  page=context.new_page();page.set_default_timeout(20000);errors=[];page.on('pageerror',lambda e: errors.append(str(e)));enter(page)
  page.locator('[data-a=newproj]').click();page.locator('[data-a=tab][data-t=rooms]').click();page.locator('[data-a=addroom]').first.click()
  before=page.evaluate('JSON.stringify(DB)');page.locator('#ra').fill('4');page.locator('#rb').fill('3');assert '4 × 3' in page.locator('#rectPreview').inner_text();page.once('dialog',lambda d:d.dismiss());page.locator('.rectangle-start [data-a=rect]').click();assert page.evaluate('JSON.stringify(DB)')==before
  page.locator('#rectUnit').select_option('m');assert page.locator('#ra').input_value()=='4' and page.locator('#rb').input_value()=='3';assert '4000 × 3000' in page.locator('#rectPreview').inner_text();page.locator('#ra').fill('-4');page.locator('.rectangle-start [data-a=rect]').click();assert page.evaluate('JSON.stringify(DB)')==before
  page.locator('#ra').fill('4');page.locator('.rectangle-start [data-a=rect]').click()
  print('PASS',name,'unit preview, accidental mm cancel preserves DB, explicit metres, invalid input unchanged',flush=True)
  assert page.evaluate('RM().walls.length===4 && Math.abs(geo(RM()).floor-12)<1e-8')
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
  print('PASS',name,'new room via buttons 12 m2',flush=True)
  a,b=room('A',4,3),room('B',2,3);a['ops']=[dict(type='door',passage=True,wall=2,w=.8,h=2,offset=1)]
  p=dict(id='synthetic',name='Synthetic',v='s',rooms=[a,b],layout={'A':dict(x=0,y=0,rot=0,status='confirmed'),'B':dict(x=4.12,y=0,rot=0,status='confirmed')},links=[dict(id='link-A-B',type='wall',a=dict(room='A',kind='wall',i=1),b=dict(room='B',kind='wall',i=3),gap=120)],doorLinks=[])
  import json
  fixture=page.evaluate("""p=>{WallThickness.write(p.rooms[0],1,{mm:120});DoorLink.ensureUids(p);const d={...DB,projects:[p]};validateBackup(d);return JSON.stringify(d)}""",p).encode()
  original=hashlib.sha256(fixture).hexdigest()
  page.locator('[data-a=back]').first.click();page.locator('[data-a=back]').first.click()
  existing=page.evaluate("JSON.stringify(DB.projects[0])")
  def upload(accept):
   page.locator('[data-a=settings]').click();page.once('dialog',lambda dialog:dialog.accept() if accept else dialog.dismiss())
   with page.expect_file_chooser() as picker:page.locator('[data-a=import]').click()
   picker.value.set_files(dict(name='shared-wall.json',mimeType='application/json',buffer=fixture))
  upload(False);page.wait_for_timeout(300);assert page.evaluate('DB.projects.length')==1 and page.evaluate('JSON.stringify(DB.projects[0])')==existing
  page.locator('[data-a=back]').first.click();upload(True);page.wait_for_function('DB.projects.length===2')
  assert page.evaluate('JSON.stringify(DB.projects[0])')==existing and hashlib.sha256(fixture).hexdigest()==original
  page.locator('[data-a=open][data-id="synthetic"]').click()
  page.locator('[data-a=tab][data-t=rooms]').click()
  assert page.evaluate("P().rooms.length===2 && Math.abs(geo(P().rooms[0]).floor-12)<1e-8 && P().rooms[0].ops[0].w===.8 && P().rooms[0].ops[0].h===2 && P().rooms[0].ops[0].offset===1 && P().layout.B.x===4.12")
  print('PASS',name,'actual JSON picker, decline and import, preserved prior project + source',flush=True)
  measured=page.evaluate("JSON.stringify(P().rooms.map(r=>[r.walls,r.ops,r.h,r.points]))")
  page.locator('[data-a=tab][data-t="3d"]').click();page.locator('#c3d27').wait_for()
  try:page.wait_for_function('typeof V3!=="undefined" && !!(V3 && V3.stop)',timeout=20000)
  except Exception:
   print('renderer diagnostic',page.evaluate("()=>({v3:typeof V3,three:typeof THREE,canvas:!!document.querySelector('#c3d27'),webgl:!!document.createElement('canvas').getContext('webgl'),body:document.body.innerText.slice(0,800)})"),errors,flush=True);raise
  assert page.evaluate("""async()=>{const T=await loadThree27(),g=new T.Group();UI.v3fin=true;build3d27(T,P(),g);g.updateMatrixWorld(true);const B=g.children.filter(m=>m.geometry?.type==='BoxGeometry').map(m=>new T.Box3().setFromObject(m)),n=(x,y)=>Math.abs(x-y)<1e-5,L=B.filter(b=>n(b.min.y,2)&&n(b.max.y,2.7)&&n(b.min.z,1)&&n(b.max.z,1.8)&&b.min.x>=3.99999&&b.max.x<=4.12001).sort((a,b)=>a.min.x-b.min.x);return L.length===2&&n(L[0].max.x,4.06)&&n(L[1].min.x,4.06)}""")
  assert page.evaluate("JSON.stringify(P().rooms.map(r=>[r.walls,r.ops,r.h,r.points]))")==measured
  print('PASS',name,'real WebGL tab, measured 120mm gap mesh',flush=True)
  page.locator('[data-a=tab][data-t=draw]').click()
  if not page.locator('[data-a=docs][data-m=pdf]').count():page.evaluate("R.tab='docs';render()")
  with tempfile.TemporaryDirectory() as tmp:
   out=Path(tmp)
   for mode in ('pdf','dxf'):
    with page.expect_download() as downloaded:page.locator('[data-a=docs][data-m='+mode+']').click()
    downloaded.value.save_as(out/('check.'+mode))
   notes=['Площади рассчитаны по нанесённым контурам.','Высота линии замера в проекте не указана.']
   title=PdfReader(out/'check.pdf').pages[0].extract_text();assert all(n in title for n in notes)
   dx=ezdxf.readfile(out/'check.dxf');texts=[x.dxf.text for x in dx.modelspace() if x.dxftype()=='TEXT'];assert all(n in texts for n in notes) and not dx.audit().errors
  assert page.evaluate("JSON.stringify(P().rooms.map(r=>[r.walls,r.ops,r.h,r.points]))")==measured and not errors,errors
  print('PASS',name,'real PDF/DXF downloads, common note and measured data unchanged',flush=True)
  context.close()
 browser.close();srv.shutdown()
