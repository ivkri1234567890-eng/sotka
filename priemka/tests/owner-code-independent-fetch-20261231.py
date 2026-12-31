import os, hashlib, re, subprocess, threading, mimetypes, ssl, tempfile
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2];phase={'old':True}; baseline=os.getenv('PR_QA_BASELINE')=='1'; settle=os.getenv('PR_QA_SETTLE')=='1'; expected='priemka-v13' if baseline else 'priemka-v14'
# Only the isolated server response substitutes test credentials; source stays exact.
code='582406'; trial='483705'
sha=lambda s:hashlib.sha256(s.encode()).hexdigest()
old={n:subprocess.check_output(['git','show','281de947ece295c7b18fd5955b2eeace40fd7145:priemka/'+n],cwd=root) for n in ('index.html','sw.js')}
baseline_sw=subprocess.check_output(['git','show','d0a0665e:priemka/sw.js'],cwd=root)
def synthetic(body,rel):
 if rel=='gate.js':return re.sub(rb"H='[a-f0-9]{64}'",("H='"+sha(code)+"'").encode(),body,count=1)
 if rel=='priemka/index.html':
  body=re.sub(rb"TR_HASH='[a-f0-9]{64}'",("TR_HASH='"+sha('priemka-v1|'+trial)+"'").encode(),body,count=1)
  body=re.sub(rb"OWNER_CODE_HASH='[a-f0-9]{64}'",("OWNER_CODE_HASH='"+sha('priemka-v1|'+code)+"'").encode(),body,count=1)
  # Loopback is a secure context; only the isolated test fixture permits HTTP registration.
  return body.replace(b"location.protocol==='https:'",b"(location.protocol==='https:'||location.hostname==='localhost')")
 return body
class ThreadedTLS(ThreadingHTTPServer):
 # TLS handshakes must not block acceptance of other Chromium requests.
 def process_request_thread(self, request, client_address):
  try:
   request.settimeout(12)
   wrapped=self.tls.wrap_socket(request,server_side=True)
  except (OSError,ssl.SSLError):
   request.close();return
  return super().process_request_thread(wrapped,client_address)
class Site(BaseHTTPRequestHandler):
 def do_GET(self):
  rel=urlsplit(self.path).path.removeprefix('/sotka/')
  if rel.endswith('/'):rel+='index.html'
  f=root/rel
  if phase['old'] and rel in ('priemka/index.html','priemka/sw.js'):body=old[rel.split('/')[-1]]
  elif baseline and rel=='priemka/sw.js':body=baseline_sw
  elif f.is_file() and f.resolve().is_relative_to(root):body=f.read_bytes()
  else:self.send_error(404);return
  body=synthetic(body,rel)
  self.send_response(200);self.send_header('Content-type',mimetypes.guess_type(str(f))[0] or 'application/octet-stream');self.send_header('Content-length',str(len(body)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(body)
 def log_message(self,*a):pass
def gate(p):
 p.locator('#sotkaGate input').fill(code);p.locator('#sotkaGate button').click();p.locator('#sotkaGate').wait_for(state='detached')
def outer_wrong(p):
 p.locator('#sotkaGate input').fill('000000');p.locator('#sotkaGate button').click();p.locator('#sotkaGate small').get_by_text('Неверный пароль').wait_for()
with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1',0),Site) as srv,sync_playwright() as pw:
 key=str(Path(tmp)/'key.pem');crt=str(Path(tmp)/'cert.pem')
 subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-keyout',key,'-out',crt,'-days','1','-nodes','-subj','/CN=localhost'],check=True,capture_output=True)
 
 threading.Thread(target=srv.serve_forever,daemon=True).start()
 base=f'http://localhost:{srv.server_port}/sotka/priemka/'
 b=pw.chromium.launch(channel='chrome',args=['--ignore-certificate-errors'])
 for viewport in [{'width':1280,'height':900},{'width':390,'height':844}]:
  phase['old']=True
  c=b.new_context(viewport=viewport,ignore_https_errors=True);p=c.new_page();p.on('requestfailed',lambda r:print('FAILED',urlsplit(r.url).path,r.failure,flush=True));p.goto(base);outer_wrong(p);gate(p)
  p.locator('#pass').fill(trial);p.locator('#loginF button').click();p.locator('[data-a=newobj]').wait_for()
  p.wait_for_function('navigator.serviceWorker.controller',timeout=45000)
  p.locator('[data-a=newobj]').click()
  photo=p.evaluate("""async()=>{const o=DB.list.at(-1),cv=document.createElement('canvas');cv.width=2;cv.height=2;const data=cv.toDataURL('image/png');o.addr='Synthetic';o.items={flat:{door:{photos:['P-old']}}};await PH.put({id:'P-old',data});save();return data}""")
  before=p.evaluate("localStorage.getItem('pr:db')")
  phase['old']=False
  p.evaluate('async()=>{const reg=await navigator.serviceWorker.getRegistration();await reg.update()}')
  p.wait_for_function("async()=>{const k=await caches.keys(),reg=await navigator.serviceWorker.getRegistration();return k.includes('EXPECTED')&&!k.includes('priemka-v12')&&reg.active?.state==='activated'&&navigator.serviceWorker.controller?.state==='activated'}".replace('EXPECTED',expected),timeout=45000)
  p.reload(wait_until='domcontentloaded');gate(p);p.locator('[data-a=activate]').wait_for();p.locator('[data-a=activate]').click()
  p.locator('#pass').fill(code);p.locator('#loginF button').click();p.locator('[data-a=newobj]').wait_for()
  assert p.evaluate("localStorage.getItem('pr:db')")==before and p.evaluate("async()=> (await PH.get('P-old')).data")==photo
  print('PASS old-to-new cache, activation, DB and photo exact before second reload',viewport,'baseline',baseline,'settle',settle,flush=True)
  if settle:p.wait_for_load_state('load');p.wait_for_load_state('networkidle')
  for repeat in range(3):
   p.reload(wait_until='domcontentloaded',timeout=12000);gate(p);p.locator('[data-a=newobj]').wait_for()
   assert p.evaluate("localStorage.getItem('pr:db')")==before and p.evaluate("async()=> (await PH.get('P-old')).data")==photo
   print('PASS consecutive reload',repeat+1,viewport,flush=True)
  c.close()
  c=b.new_context(viewport=viewport,ignore_https_errors=True);p=c.new_page();p.goto(base);gate(p)
  p.locator('#pass').fill('000000');p.locator('#loginF button').click();p.get_by_text('Неверный пароль',exact=True).wait_for()
  p.locator('#pass').fill(code);p.locator('#loginF button').click();p.locator('[data-a=newobj]').wait_for()
  p.reload(wait_until='domcontentloaded');gate(p);p.locator('[data-a=newobj]').wait_for();c.close()
  print('PASS normal two-stage login + wrong PIN + prior trial/db/photo upgrade + reload',viewport,flush=True)
 b.close()
 srv.shutdown()
