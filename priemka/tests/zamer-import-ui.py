"""Actual Zamer .29.2 UI JSON export -> Priemka local file picker, isolated synthetic data."""
import base64, hashlib, json, mimetypes, re, sys, tempfile
from pathlib import Path
from urllib.parse import urlparse
import fitz
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2];zroot=Path(sys.argv[1]).resolve();testhash=hashlib.sha256(b'123456').hexdigest();base='http://localhost:8765/sotka/'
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
with sync_playwright() as pw:
 browser=pw.chromium.launch()
 for name,w,h,mobile in [('mobile',390,844,True),('desktop',1280,900,False)]:
  def context():
   c=browser.new_context(viewport={'width':w,'height':h},is_mobile=mobile,has_touch=mobile,service_workers='block',accept_downloads=True);c.route('**/*',route);c.add_init_script(f"if(location.hostname==='localhost'){{localStorage.setItem('pr:auth','true');sessionStorage.setItem('sotka-gate','{testhash}')}}");return c
  c=context();p=c.new_page();p.set_default_timeout(12000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)));p.goto(base+'zamer/');assert p.locator('meta[name=zamer-release]').get_attribute('content')=='3.8.9-web-20261229.2';p.locator('[data-a=newproj]').click();p.locator('[data-a=tab][data-t=rooms]').click();p.locator('[data-a=addroom]').first.click();p.locator('#ra').fill('4000');p.locator('#rb').fill('3000');p.locator('.rectangle-start [data-a=rect]').click();assert p.evaluate('Math.abs(geo(RM()).floor-12)<1e-8')
  # Additional synthetic rooms in source schema; real exporter button produces file unchanged.
  p.evaluate("""()=>{const r=RM(),p=P();p.name='Synthetic Zamer';p.addr='Synthetic address';r.ops=[{type:'door',wall:1,w:.8,h:2,offset:1}];r.hpts={c1:2.8,c2:2.8,c3:2.8,c4:2.8};r.h=2.8;p.rooms.push({id:'SyntheticL',name:'Кухня',walls:[[4,0],[2,90],[2,90],[2,-90],[2,90],[4,90]].map(([len,t])=>({len,t})),ops:[],h:2.7,closed:true,fin:{}},{id:'SyntheticOpen',name:'Unknown room',walls:[{len:2,t:0}],ops:[],h:2.7,fin:{}});DB.projects.push({id:'NoAddr',name:'No address source',rooms:[{id:'room2',name:'Санузел',walls:[{len:2,t:0}],ops:[],h:2.7,fin:{}}]});save()}""")
  assert p.evaluate('Math.abs(geo(P().rooms[1]).floor-12)<1e-8')
  p.locator('[data-a=back]').first.click();p.locator('[data-a=back]').first.click();p.locator('[data-a=settings]').click();source=p.evaluate("localStorage.getItem('zs:db')");export_state=p.evaluate('JSON.stringify(DB)')
  with p.expect_download() as dl:p.locator('[data-a=export]').click()
  source_path=Path(dl.value.path());payload=source_path.read_bytes();assert json.loads(payload)==json.loads(export_state);digest=hashlib.sha256(payload).hexdigest();print('PASS',name,'actual Zamer .29.2 JSON export from settings, rectangle and synthetic L/open contour',flush=True)
  p.goto(base+'priemka/');p.locator('[data-a=newobj]').wait_for();source_after_navigation=p.evaluate("localStorage.getItem('zs:db')");p.locator('[data-a=newobj]').click();p.locator('[data-o=addr]').fill('Existing synthetic');p.locator('[data-o=addr]').press('Tab');p.locator('header [data-a=home]').click();before=p.evaluate('JSON.stringify(DB)')
  def upload(content):
   with p.expect_file_chooser() as picker:p.locator('[data-a=zimport]').click()
   picker.value.set_files(dict(name='zamer.json',mimeType='application/json',buffer=content))
  upload(b'{invalid');p.wait_for_function("document.querySelector('#toast').textContent.includes('JSON не импортирован')");assert p.evaluate('JSON.stringify(DB)')==before
  dup=json.loads(payload);dup['projects'][0]['rooms'].append(dup['projects'][0]['rooms'][0]);upload(json.dumps(dup).encode());p.wait_for_function("document.querySelector('#toast').textContent.includes('повторный ID')");assert p.evaluate('JSON.stringify(DB)')==before
  upload(payload);p.locator('[data-a=zcreate]').wait_for();assert p.evaluate('JSON.stringify(DB)')==before;assert 'Synthetic address' in p.locator('main').inner_text();p.locator('[data-a=home]').last.click();assert p.evaluate('JSON.stringify(DB)')==before
  upload(payload);p.locator('[data-a=zcreate]').wait_for();p.locator('[data-a=zcreate]').click();p.wait_for_function("document.querySelector('#toast').textContent.includes('Выберите тип')");assert p.evaluate('JSON.stringify(DB)')==before
  p.locator('[data-zi="2"]').select_option('living');p.evaluate("()=>{window.qaSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='pr:db')throw new DOMException('synthetic quota','QuotaExceededError');return window.qaSet.call(this,k,v)}}");p.locator('[data-a=zcreate]').click();p.wait_for_function("document.querySelector('#toast').textContent.includes('Память браузера')");assert p.evaluate('JSON.stringify(DB)')==before;p.evaluate("()=>Storage.prototype.setItem=window.qaSet");p.locator('[data-a=zcreate]').click();p.locator('[data-a=room]').nth(1).wait_for();assert p.evaluate('DB.list.length')==2
  assert p.evaluate("(()=>{const o=cur(),[a,b,d]=o.rooms;return o.addr==='Synthetic address'&&a.a==='4'&&a.b==='3'&&a.h==='2.8'&&a.zamerSource.ops[0].w===.8&&b.a===''&&b.b===''&&b.area==='12'&&b.h===''&&d.area===''&&d.h===''})()")
  assert p.evaluate("JSON.stringify(DB.list[1])")==json.dumps(json.loads(before)['list'][0],ensure_ascii=False,separators=(',',':'));assert hashlib.sha256(source_path.read_bytes()).hexdigest()==digest and p.evaluate("localStorage.getItem('zs:db')")==source_after_navigation
  print('PASS',name,'invalid/duplicate rejection, cancel, preview/type choice, separate new import preserves existing/source, exact rect/irregular/unknown',flush=True)
  p.locator('[data-a=room]').nth(2).click();assert 'Непрямоугольный' in p.locator('main').inner_text();r=p.locator('.check[data-key$="|w-crack"]');r.locator('[data-v=def]').click();r.locator('textarea').fill('Synthetic imported defect');r.locator('textarea').press('Tab');assert r.locator('[data-a=pin]').count()==0
  img=p.evaluate("()=>{const c=document.createElement('canvas');c.width=3;c.height=3;return c.toDataURL('image/png').split(',')[1]}")
  with p.expect_file_chooser() as picker:r.locator('[data-a=addgal]').click()
  picker.value.set_files(dict(name='synthetic.png',mimeType='image/png',buffer=base64.b64decode(img)));p.locator('.modal [data-t=cancel]').click();p.wait_for_function("document.querySelector('.check img[data-ph]')?.naturalWidth>0")
  p.locator('header [data-a=back]').click();p.locator('header [data-a=act]').click();assert 'Исходный Замер' in p.locator('.act').inner_text() and 'без площади: 1' in p.locator('.act').inner_text();p.wait_for_function("document.querySelector('.act img[data-ph]')?.naturalWidth>0")
  with tempfile.TemporaryDirectory() as tmp:
   pdf=Path(tmp)/'import.pdf';p.pdf(path=pdf,format='A4');
   with fitz.open(pdf) as doc:
    text=' '.join(page.get_text() for page in doc);assert 'Synthetic imported defect' in text and 'Исходный Замер' in text and any(page.get_images() for page in doc)
  p.locator('header [data-a=back]').click();p.locator('header [data-a=home]').click();p.locator('[data-a=settings]').click();
  with p.expect_download() as dl:p.locator('[data-a=backup]').click()
  backup=Path(dl.value.path()).read_bytes();bd=json.loads(backup);assert len(bd['photos'])==1 and len(bd['db']['list'])==2
  stored=p.evaluate("localStorage.getItem('pr:db')");p.reload();gate=p.locator('#sotkaGate');
  if gate.count():gate.get_by_label('Пароль').fill('123456');gate.get_by_role('button',name='Войти').click();gate.wait_for(state='detached')
  p.locator('[data-a=open]').first.click();assert p.evaluate("localStorage.getItem('pr:db')")==stored
  p.locator('header [data-a=home]').click();upload(payload);p.locator('#zproject').select_option('1');assert 'не указан в файле' in p.locator('main').inner_text();p.locator('[data-a=zcreate]').click();p.locator('[data-a=room]').nth(1).wait_for();assert p.evaluate("cur().addr===''&&cur().zamerImport.name==='No address source'&&DB.list.length===3")
  p.locator('header [data-a=home]').click();upload(payload);p.locator('#zproject').select_option('1');p.locator('[data-a=zcreate]').click();p.locator('[data-a=room]').nth(1).wait_for();assert p.evaluate("DB.list.length===4&&DB.list[0].id!==DB.list[1].id")
  assert not errors,errors
  print('PASS',name,'defect/photo/PDF, backup/reload, no address stays empty, same source creates new separate IDs',flush=True);c.close()
  c=context();p=c.new_page();p.goto(base+'priemka/');p.locator('[data-a=settings]').click()
  with p.expect_file_chooser() as picker:p.locator('[data-a=restore]').click()
  picker.value.set_files(dict(name='priemka-backup.json',mimeType='application/json',buffer=backup));p.wait_for_function('DB.list.length===2&&!restoreRunning');assert p.evaluate("DB.list[0].rooms[1].zamerSource.area>11.99&&DB.list[0].rooms[1].area==='12'");assert p.evaluate("async()=>!!(await PH.get(DB.list[0].items[DB.list[0].rooms[1].id]['w-crack'].photos[0]))")
  print('PASS',name,'fresh browser backup restore retains imported source and defect photo',flush=True);c.close()
 browser.close()
