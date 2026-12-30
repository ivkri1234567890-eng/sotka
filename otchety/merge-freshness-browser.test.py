import io, re, hashlib, threading, urllib.request, urllib.parse, os, pathlib
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
source=pathlib.Path(__file__).with_name('index.html').read_text(encoding='utf-8')
# Test-only PIN; deployed hash is not changed. No live session or private input.
authhash=hashlib.sha256(b'826415').hexdigest()
fixture,n=re.subn(r"(const HASH=')[0-9a-f]{64}(')",lambda m:m.group(1)+authhash+m.group(2),source,count=1)
assert n==1
base='https://ivkri1234567890-eng.github.io'
cache={}
class Handler(BaseHTTPRequestHandler):
 def do_GET(self):
  path=urllib.parse.urlparse(self.path).path
  if path in ('/sotka/otchety/','/sotka/otchety/index.html'):
   data=fixture.encode();ctype='text/html; charset=utf-8'
  else:
   if not path.startswith('/sotka/otchety/') and path!='/sotka/hub.js':self.send_error(404);return
   asset=pathlib.Path(__file__).parent/pathlib.PurePosixPath(path).name
   if path=='/sotka/hub.js':asset=pathlib.Path(__file__).resolve().parent.parent/'hub.js'
   if not asset.is_file():self.send_error(404);return
   data=asset.read_bytes();ctype='application/javascript; charset=utf-8'
  self.send_response(200);self.send_header('Content-Type',ctype);self.end_headers();self.wfile.write(data)
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}/sotka/otchety/'
with sync_playwright() as p:
 browser=p.chromium.launch(channel='chrome',args=['--disable-dev-shm-usage','--disable-gpu','--renderer-process-limit=1'])
 for name,viewport in [('desktop',{'width':1280,'height':900}),('mobile',{'width':390,'height':844})]:
  pg=browser.new_page(viewport=viewport,accept_downloads=True,service_workers='block')
  errors=[];pg.on('pageerror',lambda e: errors.append(str(e)))
  pg.goto(url,wait_until='load',timeout=120000)
  pg.locator('#pw').fill('826415');pg.locator('#gateForm button').click();pg.locator('#app').wait_for(state='visible')
  pg.locator('#mergeMode').click()
  assert pg.locator('#mgView').is_visible()
  assert pg.locator('#mergeMode').get_attribute('aria-pressed')=='true'
  assert pg.locator('#obrazecMode').get_attribute('aria-pressed')=='false'
  assert pg.locator('#mgRun').is_disabled()
  assert pg.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
  pg.locator('#segObrazec').click()
  assert not pg.locator('#mgView').is_visible()
  assert pg.locator('#obrazecMode').get_attribute('aria-pressed')=='true'
  pg.locator('#segMerge').click();assert pg.locator('#mgView').is_visible()
  pg.locator('#ratingMode').click();assert pg.locator('#ratingView').is_visible()
  assert pg.locator('#mergeMode').get_attribute('aria-pressed')=='false'
  pg.locator('#obrazecMode').click();assert not pg.locator('#mgView').is_visible()
  pg.locator('#mergeMode').click();assert pg.locator('#mgView').is_visible()
  print(name,'navigation and state PASS',flush=True)
  def make(rows):
   return bytes(pg.evaluate("""rows=>{const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'Данные'); return [...new Uint8Array(XLSX.write(wb,{bookType:'xlsx',type:'array'}))];}""",rows))
  header=['Артикул','Наименование','Количество']
  a=make([header,['A-01','Стол',2],['A-02','Тумба',3]])
  b=make([header,['A-03','Шкаф',4],['A-04','Полка',5]])
  c='Количество;Артикул;Наименование\n6;A-05;Дверь\n7;A-06;Ручка\n'.encode('utf-8-sig')
  files=[{'name':'Отчет-А.xlsx','mimeType':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','buffer':a},{'name':'Отчет-Б.xlsx','mimeType':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','buffer':b},{'name':'Отчет-В.csv','mimeType':'text/csv','buffer':c}]
  pg.locator('#mgFiles').set_input_files(files[:1]);pg.locator('#mgList li').first.wait_for()
  assert pg.locator('#mgRun').is_disabled()
  print(name,'single file disabled, guidance=',pg.locator('#mgStatus').inner_text(),flush=True)
  pg.locator('#mgFiles').set_input_files(files[1:]);pg.wait_for_function("document.querySelectorAll('#mgList li').length===3 && !document.getElementById('mgRun').disabled",timeout=30000)
  print(name,'list',pg.locator('#mgList').inner_text(),flush=True)
  for sel in pg.locator('#mgGroups select').all():
   if 'stack' in sel.locator('option').evaluate_all('(xs)=>xs.map(x=>x.value)'): sel.select_option('stack')
  pg.locator('#mgRun').click()
  try:pg.locator('#mgResult').wait_for(state='visible',timeout=30000)
  except Exception:print('STATUS',pg.locator('#mgStatus').inner_text(),flush=True);raise
  print(name,'RESULT',pg.locator('#mgSum').inner_text(),flush=True)
  with pg.expect_download(timeout=30000) as event:pg.locator('#mgSave').click()
  d=event.value
  out=pg.evaluate("""arr=>{const w=XLSX.read(Uint8Array.from(arr),{type:'array'});return w.SheetNames.map(n=>[n,XLSX.utils.sheet_to_json(w.Sheets[n],{header:1})]);}""",list(pathlib.Path(d.path()).read_bytes()))
  print(name,'WORKBOOK',out,flush=True)
  values=[v for title,rows in out if not title.startswith('Сверка') for row in rows for v in row]
  for i in range(1,7): assert values.count(f'A-0{i}')==1, 'source row missing or duplicated'
  assert any(title.startswith('Сверка') for title,rows in out)
  for _,rows in out:
   for row in rows:
    if row and row[0] in ('A-05','A-06'):
     assert row[2]==(6 if row[0]=='A-05' else 7), 'reordered CSV quantities not matched'
  # Regression: settings after finished output must not leave the old file downloadable.
  pg.locator('#mgSrc').uncheck()
  assert not pg.locator('#mgResult').is_visible()
  assert 'ещё раз' in pg.locator('#mgStatus').inner_text()
  pg.locator('#mgRun').click();pg.locator('#mgResult').wait_for(state='visible')
  with pg.expect_download(timeout=30000) as event:pg.locator('#mgSave').click()
  newout=pg.evaluate("""arr=>{const w=XLSX.read(Uint8Array.from(arr),{type:'array'});return w.SheetNames.map(n=>[n,XLSX.utils.sheet_to_json(w.Sheets[n],{header:1})]);}""",list(pathlib.Path(event.value.path()).read_bytes()))
  assert not any('Источник' in row for title,rows in newout if not title.startswith('Сверка') for row in rows),newout
  assert any(title.startswith('Сверка') for title,rows in newout)
  print(name,'source option invalidates old output; rebuilt output no source column PASS',flush=True)
  pg.locator('#mgCheck').uncheck();assert not pg.locator('#mgResult').is_visible()
  pg.locator('#mgRun').click();pg.locator('#mgResult').wait_for(state='visible')
  with pg.expect_download(timeout=30000) as event:pg.locator('#mgSave').click()
  sheets=pg.evaluate("arr=>XLSX.read(Uint8Array.from(arr),{type:'array'}).SheetNames",list(pathlib.Path(event.value.path()).read_bytes()))
  assert not any(title.startswith('Сверка') for title in sheets),sheets
  pg.locator('#mgPer').check();assert not pg.locator('#mgResult').is_visible()
  pg.locator('#mgRun').click();pg.locator('#mgResult').wait_for(state='visible')
  sel=next(s for s in pg.locator('#mgGroups select').all() if 'stack' in s.locator('option').evaluate_all('(xs)=>xs.map(x=>x.value)'))
  sel.select_option('sum');assert not pg.locator('#mgResult').is_visible()
  sel=next(s for s in pg.locator('#mgGroups select').all() if 'stack' in s.locator('option').evaluate_all('(xs)=>xs.map(x=>x.value)'))
  sel.select_option('stack')
  # Change while real async build is waiting. The completed stale generation must not publish.
  pg.evaluate("()=>{document.getElementById('mgRun').click();document.getElementById('mgCheck').click()}")
  pg.wait_for_function("!document.getElementById('mgRun').disabled",timeout=30000)
  assert not pg.locator('#mgResult').is_visible()
  pg.locator('#mgRun').click();pg.locator('#mgResult').wait_for(state='visible')
  print(name,'check/per-file/mode settings and in-flight stale result discarded; rebuilt PASS',flush=True)
  assert len(errors)==0,errors
  print(name,'6 preserved rows plus verification sheet; no pageerror PASS',flush=True)
  pg.close()
 browser.close()
server.shutdown()
