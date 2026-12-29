import json,pathlib,threading,urllib.parse,re,hashlib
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
  # Local synthetic login fixture only; candidate and deployed password gate stay unchanged.
  if asset.name=='index.html':
   fixture,n=re.subn(r"(const want=')[0-9a-f]{64}(')",lambda m:m.group(1)+hashlib.sha256(b'826415').hexdigest()+m.group(2),b.decode('utf-8'),count=1)
   assert n==1
   b=fixture.encode()
  self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8' if asset.suffix=='.html' else 'application/javascript; charset=utf-8');self.end_headers();self.wfile.write(b)
 def log_message(self,*a):pass
s=ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=s.serve_forever,daemon=True).start()
local=f'http://127.0.0.1:{s.server_port}'
url=local+'/sotka/pomoshnik/'
title='Synthetic particle counting experiment'
doi='10.99999/synthetic-'
text='Synthetic fixture paragraph [1–5].\n\nReferences\n\n'+'\n\n'.join(f'{i}. Example A. {title}. 2025. DOI {doi}{suffix}' for i,suffix in enumerate(['limited','offline','miss','hit','mismatch'],1))
with sync_playwright() as p:
 b=p.chromium.launch()
 for name,size in [('desktop',{'width':1280,'height':900}),('mobile',{'width':390,'height':844})]:
  pg=b.new_page(viewport=size,service_workers='block')
  calls=[];errors=[];pg.on('pageerror',lambda e: errors.append(str(e)))
  def route(r):
   u=r.request.url
   if u.startswith(local+'/'):r.continue_();return
   if 'api.crossref.org/' not in u and 'api.openalex.org/' not in u:r.abort();return
   u=urllib.parse.unquote(u);calls.append(u)
   assert '10.99999/synthetic-' in u, 'unexpected non-synthetic API input'
   suffix=u.split('synthetic-')[-1]
   if 'crossref' in u:
    if suffix in ('hit','mismatch'):
     obj={'message':{'DOI':doi+suffix,'title':[title if suffix=='hit' else 'Unrelated mineral structure'],'issued':{'date-parts':[[2025]]},'author':[{'family':'Example'}]}}
     r.fulfill(status=200,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body=json.dumps(obj));return
    r.fulfill(status=404,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body='{}');return
   if suffix=='offline':r.abort();return
   r.fulfill(status=429 if suffix=='limited' else 404,content_type='application/json',headers={'Access-Control-Allow-Origin':'*'},body='{}')
  pg.route('**/*',route);pg.goto(url,wait_until='load')
  pg.locator('#pw').fill('826415');pg.locator('#gateForm button').click();pg.locator('#app').wait_for(state='visible')
  pg.locator('#sciTab').click();pg.locator('#sciText').fill(text);pg.locator('#sciRun').click()
  pg.wait_for_function("document.getElementById('refProgress').textContent.startsWith('Готово.')",timeout=30000)
  labels=pg.locator('#refRows tr .chip').all_text_contents()
  assert labels==['Проверка недоступна','Проверка недоступна','DOI не подтверждён','Найден','DOI ведёт на другую работу'],labels
  tiles=pg.locator('#refTiles b').all_text_contents();assert tiles==['1','3','1'],tiles
  assert pg.locator('#refRows tr').count()==5
  assert pg.locator('#refRows tr').nth(0).locator('.links a').count()==3
  assert pg.locator('#refRows tr').nth(2).locator('.links a').count()==3
  pg.locator('#refFilter').select_option('problems');assert pg.locator('#refRows tr').count()==4
  assert len(calls)==8,calls
  assert not errors,errors
  print(name,'5 mocked references, warning/count/filter/links PASS; 8 intercepted requests; zero external API calls',flush=True)
  pg.close()
 b.close()
s.shutdown()
