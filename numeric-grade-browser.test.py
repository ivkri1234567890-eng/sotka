import pathlib,threading,urllib.parse,hashlib,re
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parent
class Handler(BaseHTTPRequestHandler):
 def do_GET(self):
  p=urllib.parse.urlparse(self.path).path
  rel={'/sotka/':'index.html','/sotka/index.html':'index.html','/sotka/hub.js':'hub.js','/sotka/gate.js':'gate.js'}.get(p)
  if not rel:self.send_error(404);return
  b=(root/rel).read_bytes()
  if rel=='gate.js': b=re.sub(rb"H='[a-f0-9]{64}'",("H='"+hashlib.sha256(b'582406').hexdigest()+"'").encode(),b,count=1)
  self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8' if rel.endswith('.html') else 'application/javascript; charset=utf-8');self.end_headers();self.wfile.write(b)
 def log_message(self,*a):pass
s=ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=s.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{s.server_port}/sotka/'
with sync_playwright() as p:
 b=p.chromium.launch(channel='chrome')
 for name,size in [('desktop',{'width':1280,'height':900}),('mobile',{'width':390,'height':844})]:
  pg=b.new_page(viewport=size,service_workers='block')
  errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
  pg.route('**/*',lambda route:route.continue_() if route.request.url.startswith(url.split('/sotka/')[0]) else route.abort())
  pg.goto(url,wait_until='load')
  pg.locator('#sotkaGate input').fill('000000');pg.locator('#sotkaGate button').click();pg.locator('#sotkaGate small').get_by_text('Неверный пароль').wait_for()
  pg.locator('#sotkaGate input').fill('582406');pg.locator('#sotkaGate button').click();pg.locator('#sotkaGate').wait_for(state='detached')
  def check(subject,id,answer,expected,synthetic=False):
   pg.evaluate("""([sub,id,syn])=>{setSubject(sub);setView('train');const original=BANK[sub].items.find(i=>i.id===id);startSession([syn?{...original,id:'synthetic-grade-test',a:'123',numFormat:undefined,q:'Synthetic numeric test',ex:'Synthetic'}:original]);}""",[subject,id,synthetic])
   pg.locator('#num').fill(answer);pg.locator('#check').click();pg.locator('#fb .verdict').wait_for()
   assert pg.locator('#fb .verdict').evaluate("(x)=>x.classList.contains('ok')")==expected,(id,answer,pg.locator('#fb').inner_text())
  check('chem','c28','1.2.3',False,True)
  check('chem','c28','123',True,True)
  check('chem','c69','11,2',True)
  check('chem','c69','11.2.0',False)
  check('chem','c28','28%',True)
  check('bio','b10','9:3:3:1',True)
  check('bio','b10','9:1:3:3',False)
  # Also grade an existing ordered item through its visible option buttons.
  seq=pg.evaluate("""()=>{setSubject('bio');setView('train');const i=BANK.bio.items.find(x=>x.type==='order');if(!i)throw Error('missing order case');startSession([i]);return i.a;}""")
  for ch in seq: pg.locator(f'.opt[data-v="{ch}"]').click()
  pg.locator('#check').click();assert pg.locator('#fb .verdict.ok').is_visible()
  assert not errors,errors
  print(name,'8 grading UI checks PASS; no pageerror; test-only local storage',flush=True)
  pg.close()
 b.close()
s.shutdown()
