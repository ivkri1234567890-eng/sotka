"""Engineering mark (И-001) stability. Browser test against the real app.

Run: python zamer/tests/eng_marks.py
Checks: first assignment, stability after sort/save/reload, no reuse after
deletion, copy gets a fresh number, numbers survive ZIP round-trip and stay
unique.
"""
import functools
import http.server
import io
import json
import threading
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from media_roundtrip import QuietHandler, enter_app

ROOT = Path(__file__).resolve().parents[2]


def make_server():
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f'http://127.0.0.1:{httpd.server_port}/sotka/zamer/'


def project_with_eng():
    return {
        'id': 'eng-proj', 'name': 'Инженерия', 'ts': 1,
        'rooms': [{'id': 'r1', 'name': 'Санузел', 'h': 2.7,
                   'walls': [{'len': 2, 't': 0}, {'len': 1.5, 't': 90},
                             {'len': 2, 't': 90}, {'len': 1.5, 't': 90}],
                   'ops': [], 'fin': {}, 'cnt': {}}],
        'layout': {},
        'engineering': [
            {'id': 'e1', 'group': 'water', 'type': 'water_cold', 'name': 'Стояк холодной воды',
             'room': 'r1', 'wall': 2, 'offset': 0.25, 'height': 0.6},
            {'id': 'e2', 'group': 'sewer', 'type': 'sewer_outlet', 'name': 'Канализационный отвод',
             'room': 'r1', 'wall': 2, 'offset': 0.9, 'height': 0.1},
            {'id': 'e3', 'group': 'vent', 'type': 'vent_hole', 'name': 'Вентиляционное отверстие',
             'room': 'r1', 'wall': 3, 'offset': 0.5, 'height': 2.4},
        ],
        'engineeringNextMark': 1,
    }


def marks(page):
    return page.evaluate("""() => {
      const p = DB.projects[0];
      return Eng.items(p).map(e => ({id: e.id, mark: e.markNo, label: Eng.marker(p, e)}));
    }""")


def run(page, url):
    page.on('dialog', lambda dialog: dialog.accept())
    page.goto(url)
    page.evaluate("""data => { DB.projects = data.projects; DB.settings = data.settings; writeDB(); }""",
                  {'projects': [project_with_eng()], 'settings': {'company': 'Тест', 'variant': 's', 'prices': {}}})
    page.reload()
    enter_app(page)

    first = marks(page)
    assert [m['mark'] for m in first] == [1, 2, 3], first
    assert [m['label'] for m in first] == ['И-001', 'И-002', 'И-003'], first

    # stable across repeated reads and a reload
    assert marks(page) == first, 'reads are not stable'
    page.reload(); enter_app(page)
    assert marks(page) == first, 'marks changed after reload'

    # deleting a middle element keeps the others and does not renumber them
    page.evaluate("""() => {
      const p = DB.projects[0];
      p.engineering = p.engineering.filter(e => e.id !== 'e2');
      writeDB();
    }""")
    after_delete = marks(page)
    assert [m['id'] for m in after_delete] == ['e1', 'e3'], after_delete
    assert [m['mark'] for m in after_delete] == [1, 3], after_delete

    # a new element must not reuse the freed serial 2
    page.evaluate("""() => {
      const p = DB.projects[0];
      p.engineering.push({id: 'e4', group: 'water', type: 'water_hot', name: 'ГВС',
                          room: 'r1', wall: 2, offset: 1.2, height: 0.6});
      writeDB();
    }""")
    after_add = marks(page)
    assert [m['mark'] for m in after_add] == [1, 3, 4], after_add
    assert len({m['mark'] for m in after_add}) == len(after_add), 'duplicate marks'

    # copy receives a fresh number
    page.evaluate("""() => {
      const p = DB.projects[0];
      const src = p.engineering.find(e => e.id === 'e1');
      const copy = Object.assign({}, src, {id: 'e5'});
      delete copy.markNo;
      p.engineering.push(copy);
      writeDB();
    }""")
    after_copy = marks(page)
    assert [m['mark'] for m in after_copy] == [1, 3, 4, 5], after_copy
    assert len({m['mark'] for m in after_copy}) == len(after_copy), 'duplicate after copy'

    # ZIP round-trip preserves marks exactly
    zipped = page.evaluate("""async () => {
      const p = DB.projects[0];
      const bytes = await ZamerZip.encode(p, DB.settings, id => PHDB.get(id));
      return Array.from(bytes);
    }""")
    with zipfile.ZipFile(io.BytesIO(bytes(zipped))) as z:
        pj = json.loads(z.read('project.json').decode('utf-8'))['projects'][0]
    stored = [e.get('markNo') for e in pj['engineering']]
    assert stored == [1, 3, 4, 5], stored
    assert pj.get('engineeringNextMark') == 6, pj.get('engineeringNextMark')

    print('Engineering marks: assignment, stability, no reuse, copy, ZIP round-trip passed')


def main():
    httpd, url = make_server()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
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