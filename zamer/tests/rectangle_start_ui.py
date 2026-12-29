"""Isolated mobile UI regression for new-room quick start and safe rebuild.

Run with the repo at the release candidate and optionally pass an old checkout
to also exercise the actual service worker update. No live data or gate login.
"""
import hashlib
import re
import os
import sys
import mimetypes
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
oldroot = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else None
phase={'old':bool(oldroot)}

class LocalSite(BaseHTTPRequestHandler):
    def do_GET(self):
        path=urlsplit(self.path).path.removeprefix('/sotka/')
        if path.endswith('/'): path += 'index.html'
        # Source-only isolated fixture: there are no production data or auth.
        f=(oldroot if phase['old'] else root)/path
        if not f.is_file(): self.send_error(404); return
        if path=='gate.js':
            # Same isolated fixture pattern as media_roundtrip: mock local test credential.
            body, count=re.subn(rb"H='[a-f0-9]{64}'",b"H='"+hashlib.sha256(b'123456').hexdigest().encode()+b"'",f.read_bytes())
            assert count==1
        elif path=='zamer/index.html':
            # Local mock credential is also expected by the app's initial gate check.
            body, count=re.subn(rb"sessionStorage.getItem\('sotka-gate'\)==='[a-f0-9]{64}'",b"sessionStorage.getItem('sotka-gate')==='"+hashlib.sha256(b'123456').hexdigest().encode()+b"'",f.read_bytes())
            assert count==1
        else:
            body=b'' if path=='hub.js' else f.read_bytes()
        self.send_response(200)
        self.send_header('Content-type',mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
        self.send_header('Content-length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.end_headers(); self.wfile.write(body)
    def log_message(self,*_): pass

def new_room(page):
    page.locator('[data-a=newproj]').click()
    page.locator('[data-a=tab][data-t=rooms]').click()
    page.locator('[data-a=addroom]').first.click()
    page.locator('#wlen').wait_for()

def enter_fixture(page):
    gate=page.locator('#sotkaGate')
    if gate.count():
        gate.get_by_label('Пароль').fill('123456')
        gate.get_by_role('button',name='Войти').click()
        gate.wait_for(state='detached')

def check_no_overflow(page):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    for selector in ('#ra','#rb','.rectangle-start [data-a=rect]','#wlen'):
        if page.locator(selector).is_visible():
            box=page.locator(selector).bounding_box()
            assert box['x']>=-0.1 and box['x']+box['width']<=391 and box['height']>=44, (selector,box)

with ThreadingHTTPServer(('127.0.0.1',0),LocalSite) as srv,sync_playwright() as pw:
    threading.Thread(target=srv.serve_forever,daemon=True).start()
    base=f'http://127.0.0.1:{srv.server_port}/sotka/'
    browser=pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM'),args=['--disable-gpu','--renderer-process-limit=1','--disable-extensions','--disable-background-networking'])
    context=browser.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,device_scale_factor=1)
    page=context.new_page(); page.set_default_timeout(12000)
    errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(base+'zamer/')
    enter_fixture(page)
    if oldroot:
        page.wait_for_function('navigator.serviceWorker.controller',timeout=45000)
        old=page.locator('meta[name=zamer-release]').get_attribute('content')
        new_room(page)
        page.locator('#wlen').fill('2450');page.locator('[data-a=addwall]').click()
        old_db=page.evaluate('localStorage.getItem("zs:db")')
        assert old_db and page.evaluate('RM().walls[0].len===2.45')
        phase['old']=False
        page.goto(base+'zamer-update.html')
        page.wait_for_url('**/zamer/?v=3.8.9-web-20261229.2',timeout=60000)
        enter_fixture(page)
        assert page.evaluate('localStorage.getItem("zs:db")')==old_db
        assert page.evaluate('ProDocs.RELEASE===ProSheets.RELEASE')
        assert page.locator('meta[name=zamer-release]').get_attribute('content')!=old
        print('PASS 1 old cached release + previous project retained by real updater',flush=True)
    new_room(page)
    assert page.locator('.rectangle-start').is_visible()
    assert not page.locator('[data-a=turn]').count()
    check_no_overflow(page)
    page.locator('#ra').fill('nonsense');page.locator('#rb').fill('3000')
    page.locator('.rectangle-start [data-a=rect]').click()
    assert page.evaluate('RM().walls.length===0')
    page.locator('#ra').fill('4000'); page.locator('.rectangle-start [data-a=rect]').click()
    assert page.evaluate('RM().walls.map(w=>w.len).join(",")==="4,3,4,3" && RM().closed && Math.abs(geo(RM()).floor-12)<1e-8')
    assert page.locator('[data-a=step28][data-k=height]').first.is_enabled()
    assert not page.locator('.rectangle-start').is_visible()
    print('PASS 2 visible rectangle shortcut, 44px fields, invalid input rejected, 12 m2 correct',flush=True)
    dxf=page.evaluate("new TextDecoder().decode(ProDocs.modelDXF(P()))")
    assert 'SECTION' in dxf and 'EOF' in dxf and len(dxf)>1000
    original=page.evaluate('JSON.stringify(RM())')
    page.get_by_text('Перестроить контур прямоугольником',exact=True).click()
    page.locator('#ra').fill('5000');page.locator('#rb').fill('4000')
    page.once('dialog',lambda dialog:dialog.dismiss())
    page.locator('.rectangle-start [data-a=rect]').click()
    assert page.evaluate('JSON.stringify(RM())')==original
    print('PASS 3 cancel rebuild preserves exact room data and existing DXF generation',flush=True)
    page.locator('.bar [data-a=back]').click()
    page.locator('[data-a=addroom]').first.click()
    page.locator('#wlen').fill('2500');page.locator('[data-a=addwall]').click()
    assert page.locator('[data-a=turn]').count()==4
    assert page.evaluate('RM().walls[0].len===2.5 && RM().walls[0].t===0')
    page.locator('[data-a=turn][data-t="90"]').click()
    page.locator('#wlen').fill('3500');page.locator('[data-a=addwall]').click()
    assert page.evaluate('RM().walls.length===2 && RM().walls[1].len===3.5 && RM().walls[1].t===90')
    check_no_overflow(page)
    print('PASS 4 manual measurement still works, turn appears from second wall',flush=True)
    before=page.evaluate('localStorage.getItem("zs:db")')
    page.wait_for_function('navigator.serviceWorker.controller',timeout=45000)
    context.set_offline(True)
    page.reload()
    enter_fixture(page)
    assert page.locator('meta[name=zamer-release]').get_attribute('content')=='3.8.9-web-20261229.2'
    assert page.evaluate('localStorage.getItem("zs:db")')==before
    print('PASS 5 offline reload keeps exact project database',flush=True)
    assert not errors,errors
    browser.close()
    srv.shutdown()
