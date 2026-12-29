"""Local HTTPS v7->v8 cache update preserving synthetic inspection and photo."""
import ssl,subprocess,sys,tempfile,threading,mimetypes
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2];phase={'old':True}
old_cache=sys.argv[2] if len(sys.argv)>2 else 'priemka-v7';new_cache=sys.argv[3] if len(sys.argv)>3 else 'priemka-v8';feature=sys.argv[4] if len(sys.argv)>4 else 'visualCandidates'
old={n:subprocess.check_output(['git','show',sys.argv[1]+':priemka/'+n],cwd=root) for n in ('index.html','sw.js')}
class Site(BaseHTTPRequestHandler):
 def do_GET(self):
  rel=urlsplit(self.path).path.removeprefix('/sotka/')
  if rel.endswith('/'):rel+='index.html'
  f=root/rel
  if rel in ('gate.js','hub.js'):body=b''
  elif phase['old'] and rel in ('priemka/index.html','priemka/sw.js'):body=old[rel.split('/')[-1]]
  elif f.is_file() and f.resolve().is_relative_to(root):body=f.read_bytes()
  else:self.send_error(404);return
  self.send_response(200);self.send_header('Content-type',mimetypes.guess_type(str(f))[0] or 'application/octet-stream');self.send_header('Content-length',str(len(body)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(body)
 def log_message(self,*a):pass
with tempfile.TemporaryDirectory() as tmp:
 key=str(Path(tmp)/'key.pem');crt=str(Path(tmp)/'cert.pem')
 subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-keyout',key,'-out',crt,'-days','1','-nodes','-subj','/CN=localhost'],check=True,capture_output=True)
 with ThreadingHTTPServer(('127.0.0.1',0),Site) as srv,sync_playwright() as pw:
  tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.load_cert_chain(crt,key);srv.socket=tls.wrap_socket(srv.socket,server_side=True);threading.Thread(target=srv.serve_forever,daemon=True).start()
  base=f'https://localhost:{srv.server_port}/sotka/priemka/'
  b=pw.chromium.launch(args=['--ignore-certificate-errors']);c=b.new_context(ignore_https_errors=True,viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
  c.add_init_script("if(location.hostname==='localhost')localStorage.setItem('pr:auth','true')")
  p=c.new_page();p.goto(base);p.locator('[data-a=newobj]').wait_for();p.wait_for_function('navigator.serviceWorker.controller',timeout=45000)
  assert p.evaluate(f"async()=> (await caches.keys()).includes('{old_cache}')")
  p.locator('[data-a=newobj]').click();photo=p.evaluate("""async()=>{const o=DB.list.at(-1),cv=document.createElement('canvas');cv.width=2;cv.height=2;const data=cv.toDataURL('image/png');o.addr='Synthetic v7';o.items={flat:{door:{photos:['P-old']}}};await PH.put({id:'P-old',data});save();return data}""");before=p.evaluate("localStorage.getItem('pr:db')")
  phase['old']=False;p.evaluate('async()=>{const reg=await navigator.serviceWorker.getRegistration();await reg.update()}');p.wait_for_function(f"async()=>{{const k=await caches.keys();return k.includes('{new_cache}')&&!k.includes('{old_cache}')}}",timeout=60000)
  p.reload();p.locator('[data-a=newobj]').wait_for();assert p.evaluate(f'typeof {feature} === "function"') and p.evaluate("localStorage.getItem('pr:db')")==before and p.evaluate("async()=> (await PH.get('P-old')).data")==photo
  print(f'PASS {old_cache}->{new_cache} actual HTTPS cache activation, stored DB and photo identical',flush=True)
  p.wait_for_function(f"async()=>{{const c=await caches.open('{new_cache}');return !!(await c.match('/sotka/gate.js'))&&!!(await c.match('/sotka/hub.js'))}}",timeout=12000)
  c.set_offline(True);p.reload();p.locator('[data-a=newobj]').wait_for();assert p.evaluate(f'typeof {feature} === "function"') and p.evaluate("localStorage.getItem('pr:db')")==before and p.evaluate("async()=> (await PH.get('P-old')).data")==photo
  print(f'PASS {new_cache} offline reload with original inspection and photo',flush=True);b.close();srv.shutdown()
