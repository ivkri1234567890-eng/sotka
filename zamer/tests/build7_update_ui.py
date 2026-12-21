"""Upgrade an installed previous WEB build to this build, preserving projects and indexed photos."""
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit
import mimetypes,os,re,sys,threading
from playwright.sync_api import sync_playwright
from media_roundtrip import project
oldroot=Path(sys.argv[1]).resolve(); newroot=Path(__file__).resolve().parents[2]
def release(root):
 return re.search(r"^const RELEASE = '([^']+)';",(root/'zamer/sw.js').read_text()).group(1)
old=release(oldroot);new=release(newroot)
assert old!=new
phase={'old':True}
class Site(BaseHTTPRequestHandler):
 def do_GET(self):
  p=urlsplit(self.path).path
  if not p.startswith('/sotka/'):
   self.send_error(404); return
  rel=p.removeprefix('/sotka/')
  if rel.endswith('/'): rel+='index.html'
  f=(oldroot if phase['old'] else newroot)/rel
  if not f.is_file(): self.send_error(404); return
  # A local fixture has no production authentication or global navigation.
  body=b'' if rel in ('gate.js','hub.js') else f.read_bytes()
  self.send_response(200)
  self.send_header('Content-type',mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
  self.send_header('Content-length',str(len(body)));self.send_header('Cache-Control','no-store')
  self.end_headers();self.wfile.write(body)
 def log_message(self,*_): pass
with ThreadingHTTPServer(('127.0.0.1',0),Site) as srv,sync_playwright() as pw:
 threading.Thread(target=srv.serve_forever,daemon=True).start()
 base=f'http://127.0.0.1:{srv.server_port}/sotka/'
 browser=pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM','/usr/bin/chromium'))
 context=browser.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
 page=context.new_page()
 page.goto(base+'zamer/')
 page.wait_for_function('navigator.serviceWorker.controller')
 page.evaluate("""async p=>{DB.projects=[p];writeDB();await PHDB.putAll([{id:'legacy',data:document.createElement('canvas').toDataURL('image/jpeg')}]);await caches.open('unrelated-app')}""",project('2.7'))
 expected=page.evaluate('localStorage.getItem("zs:db")')
 page.reload()
 before=page.evaluate('phData27("legacy")')
 assert before and page.locator('meta[name="zamer-release"]').get_attribute('content')==old
 phase['old']=False
 page.goto(base+'zamer-update.html')
 page.wait_for_url('**/zamer/?v='+new,timeout=40000)
 assert page.locator('meta[name="zamer-release"]').get_attribute('content')==new
 assert page.evaluate('ProDocs.RELEASE===ProSheets.RELEASE') 
 assert page.evaluate('localStorage.getItem("zs:db")')==expected
 assert page.evaluate('phData27("legacy")')==before
 assert page.evaluate('caches.has("unrelated-app")')
 assert page.evaluate('async r=>!(await caches.keys()).some(k=>k.endsWith(r))',old)
 context.set_offline(True)
 page.reload()
 assert page.locator('meta[name="zamer-release"]').get_attribute('content')==new
 assert page.evaluate('localStorage.getItem("zs:db")')==expected
 print(f'PASS: installed {old} → {new}, local project + indexed photo preserved, unrelated cache retained, new version reloads offline')
 browser.close()
