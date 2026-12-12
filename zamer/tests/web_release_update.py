"""Regression: real mobile browser UI, old worker -> update, persisted data, actual downloads.
Run ZAMER_CHROMIUM=/usr/bin/chromium python zamer/tests/web_release_update.py
"""
import functools, http.server, json, os, shutil, subprocess, tempfile, threading, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright
from media_roundtrip import QuietHandler, enter_app, project

repo=Path(__file__).resolve().parents[2]
release='3.8.2-web-20261212.1'

class Handler(QuietHandler):
    def do_GET(self):
        if self.server.fail and self.path.split('?')[0].endswith('/pro-docs.js'):
            self.send_error(503); return
        super().do_GET()

with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp)/'server';root.mkdir()
    # Install the exact pre-audit app, including its legacy cache-first SW.
    archive=subprocess.check_output(['git','archive','--format=tar','dbe8205','zamer','gate.js','hub.js'],cwd=repo)
    import tarfile,io
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:tar.extractall(root,filter='data')
    with http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=root)) as server,sync_playwright() as pw:
        server.fail=False
        threading.Thread(target=server.serve_forever,daemon=True).start()
        base=f'http://127.0.0.1:{server.server_port}/sotka/'
        context=pw.chromium.launch_persistent_context(str(Path(tmp)/'profile'),executable_path=os.environ.get('ZAMER_CHROMIUM','/usr/bin/chromium'),viewport={'width':390,'height':844},is_mobile=True,has_touch=True,accept_downloads=True)
        page=context.pages[0]
        errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto(base+'zamer/');enter_app(page)
        p=project('2.7');p['name']='Тест комнаты 6 × 3';p['rooms'][0]['walls'][0]['len']=6;p['rooms'][0]['walls'][2]['len']=6
        page.evaluate("""async p=>{DB.projects=[p];writeDB();await PHDB.putAll([{id:'legacy',data:document.createElement('canvas').toDataURL('image/jpeg')}]);await caches.open('unrelated-app');await navigator.serviceWorker.ready}""",p)
        page.reload();enter_app(page)
        page.wait_for_function('navigator.serviceWorker.controller')
        original=page.evaluate('localStorage.getItem("zs:db")')
        photo=page.evaluate('phData27("legacy")')
        old=page.evaluate("async()=> (await caches.keys()).find(k=>k.startsWith('zamer'))")
        assert old and not page.locator('#web-release').count()
        print('PASS old cached release reproduced',flush=True)
        # Publish latest web files into the same server origin.
        for f in ('index.html','sw.js','pro-docs.js','pro-sheets.js','pro-pdf.js','engineering.js','eng-views.js','door-link.js'):
            shutil.copyfile(repo/'zamer'/f,root/'zamer'/f)
        shutil.copyfile(repo/'zamer-update.html',root/'zamer-update.html')
        server.fail=True
        page.goto(base+'zamer-update.html')
        page.wait_for_function("""async()=> {const r=await navigator.serviceWorker.getRegistration('zamer/');return r&&!r.installing&&!r.waiting&&r.active}""")
        assert page.evaluate('key=>caches.has(key)',old)
        assert page.evaluate('localStorage.getItem("zs:db")') == original
        print('PASS failed update retains old cache and project',flush=True)
        # Retrying the outside-scope updater must activate without closing every tab.
        server.fail=False
        page.reload()
        page.wait_for_url('**/zamer/?v='+release,timeout=90000)
        enter_app(page)
        page.locator('#web-release').wait_for()
        assert page.evaluate('ProDocs.RELEASE===ProSheets.RELEASE') 
        assert page.evaluate('ProDocs.RELEASE')==release
        assert page.evaluate('localStorage.getItem("zs:db")')==original
        assert page.evaluate('phData27("legacy")')==photo
        assert page.evaluate('caches.has("unrelated-app")')
        assert not page.evaluate('key=>caches.has(key)',old)
        print('PASS updater activated verified release, project and photo unchanged',flush=True)
        page.get_by_text(p['name'],exact=True).click()
        page.locator('[data-a="tab"][data-t="est"]').click()
        page.get_by_text('Выгрузка сметы',exact=True).wait_for()
        with page.expect_download() as downloaded:
            page.locator('[data-a="docs"][data-m="estimate-pdf"]').click()
        assert Path(downloaded.value.path()).read_bytes().startswith(b'%PDF')
        page.locator('[data-a="tab"][data-t="docs"]').click()
        page.get_by_text('Обмерный план помещения',exact=True).first.wait_for()
        assert page.evaluate("""()=>{const p=ProDocs.proPages(P()), g=p.find(s=>s.meta.kind==='plan');return p.length>=5&&p[1].meta.kind==='overall'&&g.items.filter(i=>i.t==='text'&&i.s==='6708 расч.').length===2&&g.items.some(i=>i.layer==='WALLS_HATCH'&&i.fill==='#E6E6E6')&&g.items.some(i=>i.layer==='WALLS_INNER'&&i.w===.95)&&!P().rooms[0].diag?.['1-3']}""")
        with page.expect_download() as downloaded:
            page.locator('[data-a="docs"][data-m="combined-pdf"]').click()
        out=Path(downloaded.value.path())
        assert out.read_bytes().startswith(b'%PDF')
        shutil.copyfile(out,os.environ.get('ZAMER_RELEASE_PDF','/tmp/zamer-release-room.pdf'))
        with page.expect_download() as downloaded:
            page.locator('[data-a="docs"][data-m="zip"]').click()
        with zipfile.ZipFile(downloaded.value.path()) as z:
            assert {'drawings.pdf','estimate.pdf','estimate.csv'}<=set(z.namelist())
            assert z.testzip() is None
        print('PASS real mobile UI: estimate, calculated diagonals, thick walls, PDF and ZIP downloads',flush=True)
        context.set_offline(True)
        page.reload();enter_app(page)
        page.locator('#web-release').wait_for()
        assert page.evaluate('localStorage.getItem("zs:db")')==original
        assert page.evaluate('phData27("legacy")')==photo
        assert page.evaluate('ProDocs.RELEASE')==release
        print('PASS offline reload retains new version and stored project',flush=True)
        context.close();server.shutdown()
