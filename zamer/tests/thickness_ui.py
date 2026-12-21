"""Wall thickness UI: manual entry in the wall row, source, clearing, reload,
rangefinder arming, and the electrical panel in the sockets section.

Run: python zamer/tests/thickness_ui.py
"""
import functools
import os
import http.server
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

from media_roundtrip import QuietHandler, enter_app

ROOT = Path(__file__).resolve().parents[2]


def make_server():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f'http://127.0.0.1:{httpd.server_port}/sotka/zamer/'


def project():
    return {
        'id': 'thk', 'name': 'Толщина', 'ts': 1,
        'rooms': [
            {'id': 'r1', 'name': 'Коридор', 'h': 2.7,
             'walls': [{'len': 4, 't': 0}, {'len': 2, 't': 90}, {'len': 4, 't': 90}, {'len': 2, 't': 90}],
             'ops': [{'type': 'door', 'wall': 1, 'w': 0.8, 'h': 2.1, 'offset': 0.6}],
             'points': [{'id': 'p1', 'type': 'socket', 'label': '', 'wall': 2, 'offset': 1.0, 'height': 0.3}],
             'fin': {}, 'cnt': {}},
            {'id': 'r2', 'name': 'Санузел', 'h': 2.7,
             'walls': [{'len': 2, 't': 0}, {'len': 1.5, 't': 90}, {'len': 2, 't': 90}, {'len': 1.5, 't': 90}],
             'ops': [], 'fin': {}, 'cnt': {}},
        ],
        'layout': {}, 'doorLinks': [], 'wallShares': [],
    }


def open_room(page, pid, rid):
    page.locator(f'[data-a="open"][data-id="{pid}"]').click()
    page.locator(f'[data-a="room"][data-id="{rid}"]').click()


def go_walls(page):
    page.locator('.steps28 [data-k="walls"]').click()


def run(page, url):
    page.on('dialog', lambda dialog: dialog.accept())
    page.goto(url)
    page.evaluate("""data => { DB.projects = data.projects; DB.settings = data.settings; writeDB(); }""",
                  {'projects': [project()], 'settings': {'company': 'Т', 'variant': 's', 'prices': {}}})
    page.reload()
    enter_app(page)

    open_room(page, 'thk', 'r1')
    go_walls(page)
    assert page.locator('.wall-measure-row [data-thk-mm]').count()==0
    assert not page.locator('.thickness-card').evaluate('d=>d.open')
    # The delete button, wall length and full signed fractional angle stay on one row.
    for width in (320,390,430):
        page.set_viewport_size({'width':width,'height':844})
        row=page.locator('.wall-measure-row').nth(1)
        vals=row.evaluate('''r=>{const [l,a]=r.querySelectorAll('input'),b=r.querySelector('button');
            a.value='-179.95'; const boxes=[l,a,b].map(n=>n.getBoundingClientRect());const c=document.createElement('canvas').getContext('2d');
            c.font=getComputedStyle(a).font;const st=getComputedStyle(a);
            return [boxes.every(x=>x.x>=0&&x.right<=innerWidth+1&&Math.abs(x.y-boxes[0].y)<4),a.clientWidth-parseFloat(st.paddingLeft)-parseFloat(st.paddingRight),c.measureText(a.value).width];}''')
        assert vals[0] and vals[1]>=vals[2], (width,vals)
    page.set_viewport_size({'width':390,'height':844})
    page.locator('.thickness-card>summary').click()
    page.wait_for_selector('[data-thk-mm="0"]', timeout=10000)

    # thickness has a separate section and does not change wall dimensions
    assert page.locator('[data-thk-mm]').count() == 4, page.locator('[data-thk-mm]').count()

    # manual entry
    page.locator('[data-thk-mm="0"]').fill('180')
    page.locator('[data-thk-mm="0"]').dispatch_event('change')
    page.wait_for_function("DB.projects[0].rooms[0].walls[0].thk === 180")
    stored = page.evaluate("() => DB.projects[0].rooms[0].walls[0]")
    assert stored['thk'] == 180 and stored.get('thkSrc') == 'measured', stored

    # source and value through the detailed card
    page.select_option('[data-thk-src="1"]', 'docs')
    page.locator('[data-thk-mm="1"]').fill('250')
    page.locator('[data-thk-mm="1"]').dispatch_event('change')
    page.wait_for_function("DB.projects[0].rooms[0].walls[1].thk === 250")
    assert page.evaluate("() => DB.projects[0].rooms[0].walls[1].thkSrc") == 'docs'

    # clearing returns the wall to unknown
    page.locator('[data-thk-mm="0"]').fill('')
    page.locator('[data-thk-mm="0"]').dispatch_event('change')
    page.wait_for_function("() => !('thk' in DB.projects[0].rooms[0].walls[0])")

    # survives a reload
    page.reload(); enter_app(page)
    open_room(page, 'thk', 'r1')
    go_walls(page)
    page.locator('.thickness-card>summary').click()
    page.wait_for_selector('[data-thk-mm="1"]', timeout=10000)
    assert page.locator('[data-thk-mm="1"]').input_value() == '250'

    # rangefinder: the button arms a wall, a measurement writes millimetres
    page.evaluate('window.Ble={};render()')  # Simulate the bridge, not a physical meter.
    armed = page.evaluate("""() => {
      const btn = document.querySelector('[data-a="thkact"][data-i="1"]');
      if (!btn) return 'no-button';
      btn.click();
      return UI.thkAct ? 'armed' : 'not-armed';
    }""")
    assert armed == 'armed', armed
    page.evaluate("() => onMeasure(0.24)")
    page.wait_for_function("DB.projects[0].rooms[0].walls[1].thk === 240", timeout=8000)
    assert page.evaluate("() => DB.projects[0].rooms[0].walls[1].thk") == 240

    # electrical panel lives in the sockets section
    page.locator('.steps28 [data-k="socket"]').click()
    page.wait_for_selector('[data-a="add28"][data-t="panel"]', timeout=10000)
    page.locator('[data-a="add28"][data-t="panel"]').click()
    page.wait_for_function("() => DB.projects[0].rooms[0].points.some(p => p.type === 'panel')")
    panel = page.evaluate("""() => {
      const p = DB.projects[0].rooms[0].points.find(x => x.type === 'panel');
      return {type: p.type, w: p.w, h: p.h, wall: p.wall, height: p.height, hasOffset: typeof p.offset === 'number'};
    }""")
    assert panel['w'] == 0.6 and panel['h'] == 0.8, panel
    assert panel['wall'] >= 1 and panel['hasOffset'], panel
    # and it reports width/height fields like a window does
    fields = page.evaluate("() => fields28(RM(), UI.sel28 || {src:'pt', i: 0}).map(f => f[0])")
    assert 'w' in fields and 'h' in fields, fields

    print('Wall thickness UI + electrical panel: manual entry, source, clearing, reload, '
          'rangefinder, panel add with sizes passed')


def main():
    httpd, url = make_server()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM','/usr/bin/chromium'))
            try:
                page = browser.new_context(viewport={'width': 393, 'height': 830}, is_mobile=True,
                                           has_touch=True).new_page()
                run(page, url)
            finally:
                browser.close()
    finally:
        httpd.shutdown()


if __name__ == '__main__':
    main()