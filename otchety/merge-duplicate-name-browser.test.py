import io, zipfile, re, hashlib, threading, urllib.request, urllib.parse, os, pathlib
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
from openpyxl import load_workbook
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
  # Names from different managers are often identical. Preserve all four distinct files.
  while pg.locator('#mgList li').count():pg.locator('#mgList li').first.get_by_role('button',name='Убрать файл').click()
  m1=make([header,['SAME-01','Первый',11]])
  m2=make([header,['SAME-02','Второй',22]])
  m3=make([header,['SAME-03','Третий',33]])
  m4=make([header,['SAME-04','Четвёртый',44]])
  mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  pg.locator('#mgFiles').set_input_files({'name':'Отчёт.xlsx','mimeType':mime,'buffer':m1})
  pg.wait_for_function("document.querySelectorAll('#mgList li').length===1")
  pg.locator('#mgFiles').set_input_files({'name':'Отчёт.xlsx','mimeType':mime,'buffer':m2})
  pg.wait_for_function("document.querySelectorAll('#mgList li').length===2")
  archive=io.BytesIO()
  with zipfile.ZipFile(archive,'w') as z:
   z.writestr('Менеджер 3/Отчёт.xlsx',m3)
   z.writestr('Повреждённый.xlsx',b'PK\x03\x04not a valid zip')
   z.writestr('Менеджер 4/Отчёт.xlsx',m4)
  pg.locator('#mgFiles').set_input_files({'name':'4 отчёта.zip','mimeType':'application/zip','buffer':archive.getvalue()})
  pg.wait_for_function("document.querySelectorAll('#mgList li').length===4 && !document.getElementById('mgRun').disabled",timeout=30000)
  names=pg.locator('#mgList li b').all_text_contents()
  assert names==['Отчёт.xlsx','Отчёт (2).xlsx','Отчёт (3).xlsx','Отчёт (4).xlsx'],names
  assert pg.locator('#mgList').inner_text().count('оба сохранены')==3
  assert 'Менеджер 3/Отчёт.xlsx' in pg.locator('#mgList').inner_text()
  pg.locator('#mgSrc').check();pg.locator('#mgPer').uncheck();pg.locator('#mgCheck').check()
  for sel in pg.locator('#mgGroups select').all():
   if 'stack' in sel.locator('option').evaluate_all('(xs)=>xs.map(x=>x.value)'):sel.select_option('stack')
  pg.locator('#mgRun').click();pg.locator('#mgResult').wait_for(state='visible')
  with pg.expect_download(timeout=30000) as event:pg.locator('#mgSave').click()
  merged=pg.evaluate("""arr=>{const w=XLSX.read(Uint8Array.from(arr),{type:'array'});return w.SheetNames.map(n=>[n,XLSX.utils.sheet_to_json(w.Sheets[n],{header:1})]);}""",list(pathlib.Path(event.value.path()).read_bytes()))
  rows=[row for title,rs in merged if not title.startswith('Сверка') for row in rs]
  for i in range(1,5):
   match=[row for row in rows if f'SAME-0{i}' in row]
   assert len(match)==1 and i*11 in match[0], (i,match)
  checkrows=[row for title,rs in merged if title.startswith('Сверка') for row in rs]
  for i,n in enumerate(names,1): assert any(row and row[0]==n and row[1]==1 and row[2]==i*11 for row in checkrows), (n,checkrows)
  assert 'Частичный свод' in pg.locator('#mgSum').inner_text() and 'Повреждённый.xlsx' in pg.locator('#mgSum').inner_text()
  pg.locator('#mgList li').nth(1).get_by_role('button',name='Убрать файл').click()
  assert not pg.locator('#mgResult').is_visible()
  assert pg.locator('#mgList li b').all_text_contents()==[names[0],names[2],names[3]]
  assert len(errors)==0,errors
  print(name,'4 identical basenames (2 uploads + 2 nested ZIP entries) preserved, XLSX values+verification labels exact; damaged ZIP member warned, later member retained; removal invalidates output PASS',flush=True)
  # Reset is explicit; cancellation preserves the selected files and warnings.
  pg.once('dialog',lambda d:d.dismiss())
  pg.locator('#mgReset').click()
  assert pg.locator('#mgList li').count()==3
  assert 'Повреждённый.xlsx' in pg.locator('#mgNotes').inner_text()
  pg.once('dialog',lambda d:d.accept())
  pg.locator('#mgReset').click()
  assert pg.locator('#mgList li').count()==0 and pg.locator('#mgRun').is_disabled()
  assert pg.locator('#mgReset').is_hidden() and pg.locator('#mgStatus').inner_text()==''
  # An empty/unsupported archive is not counted as successfully processed.
  empty=io.BytesIO()
  with zipfile.ZipFile(empty,'w') as z:z.writestr('readme.txt','not a spreadsheet')
  pg.locator('#mgFiles').set_input_files({'name':'Пакет.zip','mimeType':'application/zip','buffer':empty.getvalue()})
  pg.wait_for_function("document.getElementById('mgStatus').textContent.includes('нет подходящих файлов')")
  assert pg.locator('#mgRun').is_disabled()
  assert pg.locator('#mgList li').count()==0
  # A later valid archive with exactly the same name must not erase prior warnings.
  good=io.BytesIO()
  with zipfile.ZipFile(good,'w') as z:z.writestr('Новый.xlsx',m3)
  pg.locator('#mgFiles').set_input_files({'name':'Пакет.zip','mimeType':'application/zip','buffer':good.getvalue()})
  pg.wait_for_function("document.querySelectorAll('#mgList li').length===1")
  pg.locator('#mgFiles').set_input_files({'name':'Отчёт.xlsx','mimeType':mime,'buffer':m4})
  pg.wait_for_function("document.querySelectorAll('#mgList li').length===2 && !document.getElementById('mgRun').disabled")
  assert 'нет подходящих файлов' in pg.locator('#mgNotes').inner_text()
  assert 'загрузка №1' in pg.locator('#mgNotes').inner_text()
  bad={'name':'Пакет.zip','mimeType':'application/zip','buffer':b'broken ZIP'}
  pg.locator('#mgFiles').set_input_files(bad)
  pg.wait_for_function("document.getElementById('mgNotes').textContent.includes('загрузка №4') && !document.getElementById('mgRun').disabled")
  pg.locator('#mgFiles').set_input_files(bad)
  pg.wait_for_function("document.getElementById('mgNotes').textContent.includes('загрузка №5') && !document.getElementById('mgRun').disabled")
  for i in [1,4,5]:assert f'загрузка №{i}' in pg.locator('#mgNotes').inner_text()
  for sel in pg.locator('#mgGroups select').all():
   if 'stack' in sel.locator('option').evaluate_all('(xs)=>xs.map(x=>x.value)'):sel.select_option('stack')
  pg.locator('#mgCheck').uncheck()
  pg.locator('#mgRun').click();pg.locator('#mgResult').wait_for(state='visible')
  assert 'Частичный свод' in pg.locator('#mgSum').inner_text()
  for i in [1,4,5]:assert f'загрузка №{i}' in pg.locator('#mgSum').inner_text()
  with pg.expect_download(timeout=30000) as event:pg.locator('#mgSave').click()
  book=load_workbook(io.BytesIO(pathlib.Path(event.value.path()).read_bytes()),read_only=True,data_only=True)
  data=[row for sh in book if not sh.title.startswith('Сверка') for row in sh.values]
  for key,qty in [('SAME-03',33),('SAME-04',44)]:
   matches=[row for row in data if key in row];assert len(matches)==1 and qty in matches[0],matches
  check=[str(v) for sh in book if sh.title.startswith('Сверка') for row in sh.values for v in row if v is not None]
  for i in [1,4,5]:assert any(f'загрузка №{i}' in v for v in check),check
  book.close()
  # Reset with a ready result must invalidate the download and start a clean session.
  pg.once('dialog',lambda d:d.dismiss());pg.locator('#mgReset').click()
  assert pg.locator('#mgResult').is_visible()
  pg.once('dialog',lambda d:d.accept());pg.locator('#mgReset').click()
  assert pg.locator('#mgResult').is_hidden() and pg.locator('#mgRun').is_disabled()
  assert pg.locator('#mgList li').count()==0 and pg.locator('#mgReset').is_hidden()
  pg.locator('#mgFiles').set_input_files([{'name':'A.xlsx','mimeType':mime,'buffer':m1},{'name':'B.xlsx','mimeType':mime,'buffer':m2}])
  pg.wait_for_function("document.querySelectorAll('#mgList li').length===2 && !document.getElementById('mgRun').disabled")
  for sel in pg.locator('#mgGroups select').all():
   if 'stack' in sel.locator('option').evaluate_all('(xs)=>xs.map(x=>x.value)'):sel.select_option('stack')
  pg.locator('#mgRun').click();pg.locator('#mgResult').wait_for(state='visible')
  assert 'Свод проверен' in pg.locator('#mgSum').inner_text() and 'загрузка №' not in pg.locator('#mgSum').inner_text()
  assert len(errors)==0,errors
  print(name,'empty ZIP explicitly warned; repeated valid/bad same-name ZIP cannot erase warnings; partial XLSX includes all warnings even without check option, independent openpyxl; reset cancel/confirm and clean rebuild PASS',flush=True)
  # Two rapid real drop events: the first upload deliberately takes longer.
  # The file read delay is synthetic and deterministic; the application is unchanged.
  pg.once('dialog',lambda d:d.accept());pg.locator('#mgReset').click()
  assert pg.locator('#mgList li').count()==0
  slow=make([header,['QUEUE-A','Основа',11]])
  fast=make([header,['QUEUE-B','Второй',22]])
  third=make([header,['QUEUE-C','Третий',33]])
  originals=[hashlib.sha256(v).hexdigest() for v in [slow,fast,third]]
  pg.evaluate("""files=>{
    const original=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){const read=()=>original.call(this);return this.name==='Первый.xlsx'?new Promise(resolve=>setTimeout(resolve,700)).then(read):read()};
    const drop=(items)=>{const dt=new DataTransfer();for(const [name,arr] of items)dt.items.add(new File([Uint8Array.from(arr)],name));document.getElementById('mgDrop').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));};
    drop([['Первый.xlsx',files[0]],['Ошибка.zip',[98,97,100]]]);drop([['Второй.xlsx',files[1]],['Третий.xlsx',files[2]]]);
  }""",[list(slow),list(fast),list(third)])
  assert pg.locator('#mgRun').is_disabled() and pg.locator('#mgReset').is_disabled()
  assert pg.locator('#mgResult').is_hidden()
  pg.wait_for_function("document.querySelectorAll('#mgList li').length===3 && !document.getElementById('mgRun').disabled",timeout=30000)
  expected_old=os.environ.get('REPORTS_EXPECT_OLD_ORDER')=='1'
  expected_names=['Второй.xlsx','Третий.xlsx','Первый.xlsx'] if expected_old else ['Первый.xlsx','Второй.xlsx','Третий.xlsx']
  assert pg.locator('#mgList li b').all_text_contents()==expected_names,pg.locator('#mgList').inner_text()
  assert pg.locator('#mgList li.role-sample b').inner_text()==expected_names[0]
  print(name,'baseline incorrect formatting base REPRODUCED' if expected_old else 'rapid batches preserve first formatting base and all files PASS',flush=True)
  warning=pg.locator('#mgNotes').inner_text()
  assert 'Ошибка.zip' in warning and ('загрузка №4' if expected_old else 'загрузка №2') in warning,warning
  print(name,'baseline interleaved warning numbering REPRODUCED' if expected_old else 'warning retains original upload sequence; controls blocked while queued PASS',flush=True)
  for sel in pg.locator('#mgGroups select').all():
   if 'stack' in sel.locator('option').evaluate_all('(xs)=>xs.map(x=>x.value)'):sel.select_option('stack')
  pg.locator('#mgSrc').check();pg.locator('#mgCheck').uncheck();pg.locator('#mgRun').click();pg.locator('#mgResult').wait_for(state='visible')
  assert 'Частичный свод' in pg.locator('#mgSum').inner_text()
  with pg.expect_download(timeout=30000) as event:pg.locator('#mgSave').click()
  book=load_workbook(io.BytesIO(pathlib.Path(event.value.path()).read_bytes()),read_only=True,data_only=True)
  rows=[row for sh in book if not sh.title.startswith('Сверка') for row in sh.values if any(isinstance(v,str) and v.startswith('QUEUE-') for v in row)]
  assert len(rows)==3,rows
  keys=[next(v for v in row if isinstance(v,str) and v.startswith('QUEUE-')) for row in rows]
  assert keys==(['QUEUE-B','QUEUE-C','QUEUE-A'] if expected_old else ['QUEUE-A','QUEUE-B','QUEUE-C']),keys
  for key,qty in [('QUEUE-A',11),('QUEUE-B',22),('QUEUE-C',33)]:assert qty in next(row for row in rows if key in row)
  check=[str(v) for sh in book if sh.title.startswith('Сверка') for row in sh.values for v in row if v is not None]
  assert any('Ошибка.zip' in v and ('загрузка №4' if expected_old else 'загрузка №2') in v for v in check)
  book.close()
  assert [hashlib.sha256(v).hexdigest() for v in [slow,fast,third]]==originals
  assert not errors,errors
  print(name,'baseline wrong exported row order REPRODUCED' if expected_old else 'independent XLSX row order, quantities, warning and input SHA exact PASS',flush=True)
  pg.close()
 browser.close()
server.shutdown()
