"""Actual local scanner UI download -> actual Zamer .30.1 JSON picker, synthetic scan only."""
import hashlib,json,mimetypes,re,sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2]; zroot=Path(sys.argv[1]).resolve();testhash=hashlib.sha256(b'123456').hexdigest();base='http://localhost:8765/sotka/'
def route(r):
 path=urlparse(r.request.url).path
 if not path.startswith('/sotka/'):r.abort();return
 rel=path.removeprefix('/sotka/');rel+='index.html' if rel.endswith('/') else ''
 if rel=='hub.js':r.fulfill(body='',content_type='application/javascript');return
 f=(zroot if rel.startswith('zamer/') or rel=='gate.js' else root)/rel
 if not f.is_file():r.abort();return
 body=f.read_bytes()
 if rel=='gate.js':body=re.sub(rb"H='[a-f0-9]{64}'",b"H='"+testhash.encode()+b"'",body)
 if rel=='zamer/index.html':body=re.sub(rb"sessionStorage.getItem\('sotka-gate'\)==='[a-f0-9]{64}'",b"sessionStorage.getItem('sotka-gate')==='"+testhash.encode()+b"'",body)
 r.fulfill(body=body,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
scan={'id':'synthetic01','type':'rooms','name':'QA scanner generated fixture','date':1796025600000,'rooms':[{'name':'Студия','corners':[[0,0],[4,0],[4,3],[0,3]],'h':2.7,'ops':[{'type':'door','wall':0,'offset':0.6,'w':0.9,'h':2.1},{'type':'window','wall':1,'offset':0.5,'w':1.2,'h':1.4,'sill':0.9}]}]}
with sync_playwright() as pw:
 browser=pw.chromium.launch(channel='chrome',args=['--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
 for label,w,h,mobile in [('desktop',1280,900,False),('mobile',390,844,True)]:
  c=browser.new_context(viewport={'width':w,'height':h},is_mobile=mobile,has_touch=mobile,accept_downloads=True,service_workers='block')
  c.route('**/*',route);c.add_init_script(f"if(location.hostname==='localhost')sessionStorage.setItem('sotka-gate','{testhash}');Object.defineProperty(navigator,'canShare',{{value:()=>false,configurable:true}})")
  p=c.new_page();p.set_default_timeout(12000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
  p.goto(base+'scan/');p.locator('[data-a=help]').wait_for();p.evaluate("(sc)=>{window.__scan.saveScans([sc]);window.__scan.render()}",scan);p.locator('[data-a=open]').click();assert 'Импорт JSON' in p.locator('body').inner_text();before=p.evaluate("localStorage.getItem('scan3d:list')")
  with p.expect_download() as dl:p.locator('[data-a=exportZamer]').click()
  source_file=Path(dl.value.path());data=source_file.read_bytes();payload=json.loads(data);digest=hashlib.sha256(data).hexdigest();r=payload['projects'][0]['rooms'][0]
  assert [x['len'] for x in r['walls']]==[4,3,4,3] and r['ops'][0]['w']==.9 and r['ops'][1]['sill']==.9 and r['h']==2.7
  assert p.evaluate("localStorage.getItem('scan3d:list')")==before
  p.goto(base+'zamer/');assert p.locator('meta[name=zamer-release]').get_attribute('content')=='3.8.9-web-20261230.1'
  p.locator('[data-a=newproj]').click();p.locator('[data-a=tab][data-t=rooms]').click();p.locator('[data-a=addroom]').first.click();p.locator('#rectUnit').select_option('m');p.locator('#ra').fill('3');p.locator('#rb').fill('2');p.locator('.rectangle-start [data-a=rect]').click();assert p.evaluate('Math.abs(geo(RM()).floor-6)<1e-8')
  p.locator('[data-a=back]').first.click();p.locator('[data-a=back]').first.click();existing=p.evaluate('JSON.stringify(DB.projects[0])')
  def upload(accept):
   p.locator('[data-a=settings]').click();p.once('dialog',lambda dialog:dialog.accept() if accept else dialog.dismiss())
   with p.expect_file_chooser() as picker:p.locator('[data-a=import]').click()
   picker.value.set_files(dict(name='scan.json',mimeType='application/json',buffer=data))
  upload(False);p.wait_for_timeout(300);assert p.evaluate('DB.projects.length')==1 and p.evaluate('JSON.stringify(DB.projects[0])')==existing
  p.locator('[data-a=back]').first.click();upload(True);p.wait_for_function('DB.projects.length===2')
  assert p.evaluate('JSON.stringify(DB.projects[0])')==existing
  p.locator('[data-a=open][data-id="scan_synthetic01"]').click();p.locator('[data-a=tab][data-t=rooms]').click()
  assert p.evaluate("(()=>{const r=P().rooms[0],g=geo(r);return g.closed&&r.walls.map(w=>w.len).join(',')==='4,3,4,3'&&Math.abs(g.floor-12)<1e-8&&r.h===2.7&&r.ops[0].w===.9&&r.ops[0].h===2.1&&r.ops[0].offset===.6&&r.ops[1].w===1.2&&r.ops[1].h===1.4&&r.ops[1].offset===.5&&r.ops[1].sill===.9})()")
  assert p.evaluate("P().layout[P().rooms[0].id].rot") == 0
  p.locator('[data-a=back]').first.click();stored=p.evaluate("localStorage.getItem('zs:db')");p.reload();gate=p.locator('#sotkaGate')
  if gate.count():
   gate.get_by_label('Пароль').fill('123456');gate.get_by_role('button',name='Войти').click();gate.wait_for(state='detached')
  p.locator('[data-a=open][data-id=scan_synthetic01]').wait_for();assert p.evaluate("localStorage.getItem('zs:db')")==stored
  assert p.evaluate("localStorage.getItem('scan3d:list')")==before and hashlib.sha256(source_file.read_bytes()).hexdigest()==digest
  upload(True);p.wait_for_function('DB.projects.length===3');assert p.evaluate('new Set(DB.projects.map(p=>p.id)).size')==3
  assert p.evaluate('JSON.stringify(DB.projects[0])')==existing and not errors,errors
  print('PASS',label,'actual scanner download and current Zamer picker, cancel, area 12, 4 walls, door/window and height, source and existing project unchanged, reload and repeat import unique',flush=True)
  c.close()
 browser.close()
