import pathlib,threading,urllib.parse,re,hashlib,zipfile,xml.etree.ElementTree as ET
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
base=pathlib.Path(__file__).resolve().parent
class Handler(BaseHTTPRequestHandler):
 def do_GET(self):
  p=urllib.parse.urlparse(self.path).path
  if p=='/sotka/pomoshnik/':rel='index.html'
  elif p.startswith('/sotka/pomoshnik/'):rel=p.removeprefix('/sotka/pomoshnik/')
  elif p=='/sotka/hub.js':rel='../hub.js'
  else:self.send_error(404);return
  asset=(base/rel).resolve()
  if not asset.is_file() or (asset.parent!=base and asset!=base.parent/'hub.js'):self.send_error(404);return
  b=asset.read_bytes()
  if asset.name=='index.html':
   fixture,n=re.subn(r"(const want=')[0-9a-f]{64}(')",lambda m:m.group(1)+hashlib.sha256(b'826415').hexdigest()+m.group(2),b.decode('utf-8'),count=1)
   assert n==1;b=fixture.encode()
  self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8' if asset.suffix=='.html' else 'application/javascript; charset=utf-8');self.end_headers();self.wfile.write(b)
 def log_message(self,*a):pass
s=ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=s.serve_forever,daemon=True).start()
local=f'http://127.0.0.1:{s.server_port}'
url=local+'/sotka/pomoshnik/'
W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
sample='Синтетический контрольный текст. Проверяем кегль и интервал.'
with sync_playwright() as p:
 b=p.chromium.launch(channel='chrome')
 for name,size in [('desktop',{'width':1280,'height':900}),('mobile',{'width':390,'height':844})]:
  pg=b.new_page(viewport=size,service_workers='block',accept_downloads=True)
  errors=[];calls=[];pg.on('pageerror',lambda e: errors.append(str(e)))
  def route(r):
   if r.request.url.startswith(local+'/'):r.continue_()
   else:
    if 'api.crossref.org/' in r.request.url or 'api.openalex.org/' in r.request.url:calls.append(r.request.url)
    r.abort()
  pg.route('**/*',route);pg.goto(url,wait_until='load')
  pg.locator('#pw').fill('826415');pg.locator('#gateForm button').click();pg.locator('#app').wait_for(state='visible')
  pg.locator('#fmtTab').click();pg.get_by_text('Загрузить требования журнала, вуза или стандарта',exact=True).click()
  pg.locator('#fmtReqText').fill('Размер шрифта 12.5 pt. Line spacing 1.15.');pg.locator('#fmtReqRun').click()
  assert pg.locator('#f_size').input_value()=='12.5' and pg.locator('#f_spacing').input_value()=='1.15'
  pg.locator('#fmtReqText').fill('Шрифт Arial. Кегль 14,75 пт. Line spacing 1.25.');pg.locator('#fmtReqRun').click()
  assert 'кегль' in pg.locator('#fmtFound').inner_text().lower() and 'интервал' in pg.locator('#fmtFound').inner_text().lower()
  assert pg.locator('#f_size').input_value()=='12.5' and pg.locator('#f_spacing').input_value()=='1.15'
  pg.locator('#fmtReqText').fill('Кегль 14,5 пт, межстрочный интервал 1,15.');pg.locator('#fmtReqRun').click()
  assert pg.locator('#f_size').input_value()=='14.5' and pg.locator('#f_spacing').input_value()=='1.15'
  pg.locator('#f_refStyle').select_option('keep')
  pg.locator('#fmtFile').set_input_files({'name':'sample.txt','mimeType':'text/plain','buffer':sample.encode()})
  pg.locator('#fmtRun').click();pg.locator('#fmtDownload').wait_for(state='visible',timeout=20000)
  with pg.expect_download() as dl:pg.locator('#fmtDownload').click()
  with zipfile.ZipFile(dl.value.path()) as z:
   assert z.testzip() is None
   doc=ET.fromstring(z.read('word/document.xml'));para=next(p for p in doc.iter(W+'p') if sample in ''.join(t.text or '' for t in p.iter(W+'t')))
   assert any(e.get(W+'val')=='29' for e in para.iter(W+'sz'))
   assert any(e.get(W+'line')=='276' and e.get(W+'lineRule')=='auto' for e in para.iter(W+'spacing'))
  assert not errors and not calls,(errors,calls)
  print('PASS',name,'fractional font and line spacing, unsupported requirements unchanged, actual DOCX 29 half-points/276 auto, source text intact, no external metadata calls',flush=True)
  pg.close()
 b.close()
s.shutdown()
