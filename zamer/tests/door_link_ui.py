"""Door-link browser integration. Uses the same isolated HTTP server as the legacy suite.

Run: python zamer/tests/door_link_ui.py
"""
import functools
import http.server
import io
import json
import os
import threading
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from media_roundtrip import QuietHandler, enter_app

ROOT = Path(__file__).resolve().parents[2]


def make_server():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, f'http://127.0.0.1:{httpd.server_port}/sotka/zamer/'


def corridor_project():
    return {
        'id': 'proj-link', 'name': 'Связка', 'ts': 1,
        'rooms': [{
            'id': 'corridor', 'name': 'Коридор', 'h': 2.7,
            'walls': [{'len': 4, 't': 0}, {'len': 2, 't': 90}, {'len': 4, 't': 90}, {'len': 2, 't': 90}],
            'ops': [{'type': 'door', 'wall': 1, 'w': 0.8, 'h': 2.1, 'offset': 0.6}],
            'fin': {}, 'cnt': {},
        }],
        'layout': {},
        'doorLinks': [],
    }


def run(page, url):
    page.on('dialog', lambda dialog: dialog.accept())
    page.goto(url)
    page.evaluate("""data => {
      DB.projects = data.projects;
      DB.settings = data.settings;
      writeDB();
    }""", {'projects': [corridor_project()], 'settings': {'company': 'Тест', 'variant': 's', 'prices': {}}})
    page.reload()
    enter_app(page)

    # module is loaded in the browser
    assert page.evaluate('typeof window.DoorLink') == 'object', 'DoorLink not loaded'

    # create a room behind the corridor door
    res = page.evaluate("""() => {
      const p = DB.projects[0];
      const out = DoorLink.createRoomBehindDoor(p, 'corridor', 0, 'Санузел', uid);
      writeDB();
      return {rooms: p.rooms.length, links: p.doorLinks.length,
              bName: out.room.name, bW: out.room.ops[0].w, bH: out.room.ops[0].h,
              aW: p.rooms[0].ops[0].w, linkW: p.doorLinks[0].w};
    }""")
    assert res['rooms'] == 2, res
    assert res['links'] == 1, res
    assert isinstance(res['bName'], str) and len(res['bName']) > 0, res
    assert res['bW'] == 0.8 and res['bH'] == 2.1, res

    # edit corridor door; bathroom door follows
    res = page.evaluate("""() => {
      const p = DB.projects[0];
      p.rooms[0].ops[0].w = 0.9;
      const changed = DoorLink.syncEdited(p, 'corridor', 0).changed;
      writeDB();
      return {changed, corridor: p.rooms[0].ops[0].w, bath: p.rooms[1].ops[0].w, linkW: p.doorLinks[0].w};
    }""")
    assert res['changed'] == 1, res
    assert res['corridor'] == 0.9 and res['bath'] == 0.9 and res['linkW'] == 0.9, res

    # persistence across reload
    page.reload()
    enter_app(page)
    saved = page.evaluate("""() => {
      const p = DB.projects[0];
      return {links: (p.doorLinks||[]).length, rooms: p.rooms.length,
              corridorW: p.rooms[0].ops[0].w, bathW: p.rooms[1].ops[0].w};
    }""")
    assert saved['links'] == 1 and saved['rooms'] == 2, saved
    assert saved['corridorW'] == 0.9 and saved['bathW'] == 0.9, saved

    # ZIP round-trip keeps links and both rooms
    zipped = page.evaluate("""async () => {
      const p = DB.projects[0];
      const bytes = await ZamerZip.encode(p, DB.settings, id => PHDB.get(id));
      return Array.from(bytes);
    }""")
    data = bytes(zipped)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = z.namelist()
        assert 'project.json' in names, names
        project = json.loads(z.read('project.json').decode('utf-8'))
    pj = project['projects'][0]
    assert len(pj['rooms']) == 2, pj
    assert len(pj.get('doorLinks', [])) == 1, pj
    assert pj['rooms'][1]['ops'][0]['w'] == 0.9, pj

    # link removal does not delete the neighbour
    removed = page.evaluate("""() => {
      const p = DB.projects[0];
      const ok = DoorLink.removeLink(p, p.doorLinks[0].id);
      writeDB();
      return {ok, rooms: p.rooms.length, doors: p.rooms.map(r => r.ops.length)};
    }""")
    assert removed['ok'] and removed['rooms'] == 2 and removed['doors'] == [1, 1], removed

    print('Door-link UI: create room, size sync, persistence, ZIP round-trip, safe unlink passed')


def main():
    httpd, url = make_server()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            try:
                context = browser.new_context(viewport={'width': 393, 'height': 830}, is_mobile=True,
                                              has_touch=True, accept_downloads=True)
                page = context.new_page()
                run(page, url)
            finally:
                browser.close()
    finally:
        httpd.shutdown()


if __name__ == '__main__':
    main()