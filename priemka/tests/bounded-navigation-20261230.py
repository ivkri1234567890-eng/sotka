import hashlib, re, subprocess, threading, mimetypes, ssl, tempfile, time
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,TimeoutError
root=Path(__file__).resolve().parents[2];phase={'old':False,'baseline':False}
# Only the isolated server response substitutes test credentials; source stays exact.
code='582406'; trial='483705'
sha=lambda s:hashlib.sha256(s.encode()).hexdigest()
old={n:subprocess.check_output(['git','show','281de947ece295c7b18fd5955b2eeace40fd7145:priemka/'+n],cwd=root) for n in ('index.html','sw.js')}
baseline_sw=subprocess.check_output(['git','show','d0a0665e:priemka/sw.js'],cwd=root)
assert b'priemka-v13' in baseline_sw and b'NAV_LIMIT' not in baseline_sw
hits=[]
def synthetic(body,rel):
 if rel=='gate.js':return re.sub(rb"H='[a-f0-9]{64}'",("H='"+sha(code)+"'").encode(),body,count=1)
 if rel=='priemka/index.html':
  body=re.sub(rb"TR_HASH='[a-f0-9]{64}'",("TR_HASH='"+sha('priemka-v1|'+trial)+"'").encode(),body,count=1)
  return re.sub(rb"OWNER_CODE_HASH='[a-f0-9]{64}'",("OWNER_CODE_HASH='"+sha('priemka-v1|'+code)+"'").encode(),body,count=1)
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
  uri=urlsplit(self.path);rel=uri.path.removeprefix('/sotka/')
  if rel.endswith('/'):rel+='index.html'
  f=root/rel
  if uri.query=='hang=1' and rel=='priemka/index.html':
   hits.append('navigation');time.sleep(15)
  if uri.query=='body-hang=1' and rel=='priemka/index.html':hits.append('body')
  if uri.query=='norm-test=1' and rel=='priemka/norms.json':hits.append('norms')
  if phase['old'] and rel in ('priemka/index.html','priemka/sw.js'):body=old[rel.split('/')[-1]]
  elif phase['baseline'] and rel=='priemka/sw.js':body=baseline_sw
  elif f.is_file() and f.resolve().is_relative_to(root):body=f.read_bytes()
  else:self.send_error(404);return
  body=synthetic(body,rel)
  self.send_response(200);self.send_header('Content-type',mimetypes.guess_type(str(f))[0] or 'application/octet-stream');self.send_header('Content-length',str(len(body)));self.send_header('Cache-Control','no-store');self.end_headers();
  if uri.query=='body-hang=1' and rel=='priemka/index.html':
   self.wfile.write(body[:512]);self.wfile.flush();time.sleep(15);self.wfile.write(body[512:])
  else:self.wfile.write(body)
 def log_message(self,*a):pass
def gate(p):
 p.locator('#sotkaGate input').fill(code);p.locator('#sotkaGate button').click();p.locator('#sotkaGate').wait_for(state='detached')
def outer_wrong(p):
 p.locator('#sotkaGate input').fill('000000');p.locator('#sotkaGate button').click();p.locator('#sotkaGate small').get_by_text('Неверный пароль').wait_for()
with tempfile.TemporaryDirectory() as tmp, ThreadedTLS(('127.0.0.1',0),Site) as srv,sync_playwright() as pw:
 key=str(Path(tmp)/'key.pem');crt=str(Path(tmp)/'cert.pem')
 subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-keyout',key,'-out',crt,'-days','1','-nodes','-subj','/CN=localhost'],check=True,capture_output=True)
 tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(crt,key);srv.tls=tls
 threading.Thread(target=srv.serve_forever,daemon=True).start()
 base=f'https://localhost:{srv.server_port}/sotka/priemka/'
 b=pw.chromium.launch(channel='chrome',args=['--ignore-certificate-errors'])
 for viewport in [{'width':1280,'height':900},{'width':390,'height':844}]:
  for baseline in (True,False):
   phase['baseline']=baseline
   c=b.new_context(viewport=viewport,ignore_https_errors=True)
   p=c.new_page();errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
   p.goto(base);gate(p);p.locator('#pass').fill(code);p.locator('#loginF button').click();p.locator('[data-a=newobj]').wait_for()
   p.wait_for_function('navigator.serviceWorker.controller',timeout=45000)
   p.locator('[data-a=newobj]').click()
   photo=p.evaluate("""async()=>{const o=DB.list.at(-1),cv=document.createElement('canvas');cv.width=2;cv.height=2;const data=cv.toDataURL('image/png');o.addr='Synthetic';o.items={flat:{door:{photos:['P-old']}}};await PH.put({id:'P-old',data});save();return data}""")
   before=p.evaluate("localStorage.getItem('pr:db')")
   start=time.monotonic();n=len(hits)
   try:
    p.goto(base+'?hang=1',wait_until='domcontentloaded',timeout=7000)
    elapsed=time.monotonic()-start
    assert not baseline,'unbounded baseline unexpectedly completed'
    assert elapsed<7,elapsed
    assert 'navigation' in hits[n:],hits
    assert p.evaluate('window.SOTKA_GATE?.ok===true')
    p.locator('[data-a=newobj]').wait_for()
    assert p.evaluate("localStorage.getItem('pr:db')")==before and p.evaluate("async()=> (await PH.get('P-old')).data")==photo
    print('PASS cached document returned under 7s during 15s intentional network stall; DB/photo exact',viewport,round(elapsed,2),flush=True)
   except TimeoutError:
    assert baseline and 'navigation' in hits[n:],(baseline,hits)
    print('REPRO baseline cached document navigation timed out at 7s during 15s server stall',viewport,flush=True)
    c.close();continue
   start=time.monotonic();n=len(hits)
   p.goto(base+'?body-hang=1',wait_until='domcontentloaded',timeout=7000)
   assert time.monotonic()-start<7 and 'body' in hits[n:]
   p.locator('[data-a=newobj]').wait_for()
   assert p.evaluate("localStorage.getItem('pr:db')")==before and p.evaluate("async()=> (await PH.get('P-old')).data")==photo
   print('PASS partial response body stall returned cached document, DB/photo exact',viewport,round(time.monotonic()-start,2),flush=True)
   n=len(hits)
   norm=p.evaluate("async()=>{const r=await fetch('norms.json?norm-test=1');return {ok:r.ok,len:(await r.arrayBuffer()).byteLength}}")
   assert norm['ok'] and norm['len']>0 and 'norms' in hits[n:]
   assert not p.evaluate("async()=>{const cs=await caches.keys();for(const n of cs){const c=await caches.open(n);if((await c.keys()).some(r=>new URL(r.url).pathname.endsWith('norms.json')))return true}return false}")
   print('PASS norms request stays network-only, not cached',viewport,flush=True)
   p.goto(base,wait_until='domcontentloaded');assert p.evaluate('window.SOTKA_GATE?.ok===true');p.locator('[data-a=newobj]').wait_for()
   assert p.evaluate("localStorage.getItem('pr:db')")==before and p.evaluate("async()=> (await PH.get('P-old')).data")==photo
   print('PASS normal second navigation after timeout, DB/photo unchanged',viewport,flush=True)
   assert not errs,errs
   c.close()
 b.close()
 srv.shutdown()
