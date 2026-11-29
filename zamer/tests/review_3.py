"""Offline 3.0 acceptance cases. Uses the same isolated HTTP server as the legacy suite."""
import functools
import http.server
import io
import json
import os
from pathlib import Path
import threading
import tempfile
import zipfile
import zlib

from playwright.sync_api import sync_playwright
from media_roundtrip import QuietHandler, enter_app, image_bytes, upload


def pdf_fixture():
    """Two pages. A vector pentagon with a dimension label, then an embedded raster scan."""
    rows = bytes(0 if ((x in range(14, 18) or x in range(139, 143)) and 15 <= y <= 80)
                 or ((y in range(15, 19) or y in range(77, 81)) and 14 <= x <= 142)
                 else 255 for y in range(96) for x in range(160))
    def stream(data, spec=b''):
        return b'<< /Length ' + str(len(data)).encode() + b' ' + spec + b' >>\nstream\n' + data + b'\nendstream'
    objs = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 120] /Resources << /Font << /F1 7 0 R >> >> /Contents 5 0 R >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 120] /Resources << /XObject << /Img 8 0 R >> >> /Contents 6 0 R >>',
        stream(b'2 w 20 20 m 145 20 l 160 50 l 145 94 l 20 94 l h S BT /F1 9 Tf 50 4 Td (4000) Tj ET'),
        stream(b'q 200 0 0 120 0 0 cm /Img Do Q'),
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        stream(zlib.compress(rows), b'/Type /XObject /Subtype /Image /Width 160 /Height 96 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode')]
    out = bytearray(b'%PDF-1.4\n')
    offsets = []
    for i, body in enumerate(objs, 1):
        offsets.append(len(out))
        out.extend(str(i).encode() + b' 0 obj\n' + body + b'\nendobj\n')
    pos = len(out)
    out.extend(f'xref\n0 {len(objs)+1}\n0000000000 65535 f \n'.encode())
    for offset in offsets:
        out.extend(f'{offset:010} 00000 n \n'.encode())
    out.extend(f'trailer\n<< /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{pos}\n%%EOF'.encode())
    return bytes(out)


def check_entry_door(page):
    page.click('[data-t=rooms]')
    page.locator('[data-a=room]').filter(has_text='Кухня').click()
    page.locator('.steps28 [data-k=door]').click()
    page.locator('[data-a=pesel][data-src=op]').first.click()
    field = page.locator('[data-door-purpose]')
    assert field.input_value() == 'interior'
    # Сравниваем только геометрию: служебный uid не является изменением проёма.
    geometry = page.evaluate("()=>{const o=RM().ops[0],out={};for(const k of ['type','wall','w','h','offset','sill','hinge','swing','grp','blk'])if(o[k]!==undefined)out[k]=o[k];return JSON.stringify(out)}")
    field.select_option('entry')
    assert page.get_by_role('heading', name='Входная дверь', exact=False).is_visible()
    assert page.evaluate("JSON.parse(localStorage.getItem('zs:db')).projects[0].rooms[0].ops[0].doorPurpose") == 'entry'
    assert page.evaluate("()=>{const o=RM().ops[0],out={};for(const k of ['type','wall','w','h','offset','sill','hinge','swing','grp','blk'])if(o[k]!==undefined)out[k]=o[k];return JSON.stringify(out)}") == geometry
    page.evaluate("()=>{window.originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw Error('test storage failure')}}")
    field.select_option('interior')
    assert field.input_value() == 'entry'
    assert page.evaluate('RM().ops[0].doorPurpose') == 'entry'
    page.evaluate('Storage.prototype.setItem=window.originalSetItem;delete window.originalSetItem')
    # The same card is available on the general plan without an active room.
    page.evaluate("()=>{R.view='project';R.tab='plan';R.rid=null;UI.peSheet=true;render()}")
    assert not page.evaluate('Boolean(RM())')
    field.select_option('interior')
    assert page.evaluate('P().rooms[0].ops[0].doorPurpose') == 'interior'
    field.select_option('entry')
    if os.environ.get('ZAMER_SCREENSHOT'):
        page.screenshot(path=os.environ['ZAMER_SCREENSHOT'])
    page.locator('button[data-a=peclose][aria-label]').click()
    page.click('[data-t=rooms]')


def check_room_step(page):
    page.click('[data-t=rooms]')
    def open_room(name):
        page.locator('[data-a=room]').filter(has_text=name).click()
    def step(key):
        return page.locator(f'.steps28 [data-k="{key}"]')
    def back():
        page.locator('.bar [data-a=back]').click()

    open_room('Мансарда')
    step('photo').click()
    page.locator('.foot [data-k=engineering]').click()
    assert '12. Инж. коммуникации' in step('engineering').inner_text()
    assert '13. ТЗ объекта' in step('survey').inner_text()
    assert '14. Готово' in step('done').inner_text()
    page.locator('svg.pe28 circle[data-wall28="2"]').click()
    for title in ('Холодная вода','Горячая вода','Канализация','Труба отопления'):
        page.get_by_role('button',name=title,exact=True).click()
        dlg=page.locator('.eng-dialog')
        assert dlg.get_by_role('heading',name=title,exact=True).is_visible()
        assert dlg.locator('input:visible').evaluate_all("els=>els.map(el=>el.name)")==['offset','height','diameter']
        assert dlg.locator('input:visible').evaluate_all("els=>els.every(el=>el.inputMode==='decimal')")
        assert not dlg.locator('details').evaluate('el=>el.open')
        assert dlg.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        if title!='Труба отопления':
            dlg.locator('[data-close]').click()
    dlg=page.locator('.eng-dialog')
    assert dlg.locator('[name=room] option:checked').text_content()=='Мансарда'
    assert dlg.locator('[name=wallIndex]').input_value()=='1'
    dlg.locator('[name=offset]').fill('250')
    dlg.locator('[name=height]').fill('800')
    dlg.locator('[name=diameter]').fill('26,5')
    ref=dlg.locator('[name=ref]')
    first=ref.input_value()
    assert ref.locator('option:checked').inner_text().startswith('Левый')
    ref.select_option('start' if first=='end' else 'end')
    other_distance=float(dlg.locator('[name=offset]').input_value())
    expected=page.evaluate('wlen(RM(),1)*1000-250')
    assert abs(other_distance-expected)<.000001,(other_distance,expected)
    ref.select_option(first)
    assert dlg.locator('[name=offset]').input_value()=='250'
    dlg.get_by_role('button',name='Сохранить').click()
    assert step('engineering').locator('i').inner_text()=='1'
    assert step('engineering').evaluate("""el=>{
        const a=el.getBoundingClientRect(), b=el.parentElement.getBoundingClientRect();
        return a.left>=b.left-1 && a.right<=b.right+1;
    }""")
    assert page.evaluate('Eng.anchor(P(),P().engineering[0]).r.id===RM().id && Eng.anchor(P(),P().engineering[0]).i===1')
    page.locator('.foot [data-k=survey]').click()
    page.locator('.survey-tz').filter(has_text='Стены и откосы').locator('summary').click()
    page.locator('[data-survey-key=walls][data-survey-field=status]').select_option('measured')
    assert page.get_by_text('1 из 15 разделов', exact=False).is_visible()
    page.locator('[data-survey-key=walls][data-survey-field=notes]').fill('Стена 2: 180 мм с отделкой')
    assert page.evaluate("RM().surveyTZ.walls.notes") == 'Стена 2: 180 мм с отделкой'
    assert page.evaluate("JSON.parse(localStorage.getItem('zs:db')).projects[0].rooms.find(r=>r.name==='Мансарда').surveyTZ.walls.notes") == 'Стена 2: 180 мм с отделкой'
    assert page.evaluate("surveyText(P()).includes('Стена 2: 180 мм с отделкой')")
    with page.expect_download() as download:
        page.locator('[data-survey-export]').click()
    statement = download.value.path().read_text(encoding='utf-8-sig')
    assert 'ВЕДОМОСТЬ ОБМЕРА ПО ТЗ' in statement
    assert 'Стена 2: 180 мм с отделкой' in statement
    assert 'ПОМЕЩЕНИЕ: Кухня' in statement and 'ПОМЕЩЕНИЕ: Мансарда' in statement
    # Ошибка записи должна откатить и данные, и выбранный статус.
    page.evaluate("()=>{window.originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw Error('test storage failure')}}")
    page.locator('[data-survey-key=walls][data-survey-field=status]').select_option('none')
    assert page.evaluate("RM().surveyTZ.walls.status") == 'measured'
    assert page.locator('[data-survey-key=walls][data-survey-field=status]').input_value() == 'measured'
    page.evaluate('Storage.prototype.setItem=window.originalSetItem;delete window.originalSetItem;save()')
    page.locator('.foot [data-k=done]').click()
    assert page.get_by_text('инженерных элементов 1',exact=False).is_visible()
    back()
    page.click('[data-a=moretabs]')
    page.click('[data-t=engineering]')
    assert page.get_by_text('И-001 · Труба отопления',exact=True).is_visible()
    assert page.get_by_text('Ø 26,5 мм',exact=False).is_visible()
    assert page.evaluate("engTable(P())[0].svg.includes('Ø 26,5') && engElev(P(),P().rooms.find(r=>r.id===P().engineering[0].room),1,x=>x,y=>y,1).includes('Ø26,5')")
    assert page.evaluate("P().engineering[0].group==='heat' && P().engineering[0].diameter===.0265")
    page.click('[data-t=rooms]')
    page.click('[data-a=moretabs]')
    open_room('Кухня')
    step('engineering').click()
    assert page.locator('[data-eng=edit]').count()==0
    back()
    open_room('Мансарда')
    step('engineering').click()
    page.get_by_role('button',name='Другая коммуникация').click()
    dlg.locator('[name=group]').select_option('power')
    assert dlg.locator('[name=type]').is_visible() and dlg.locator('[name=diameter]:visible').count()==0
    dlg.locator('[data-close]').click()
    page.click('[data-eng=edit]')
    assert dlg.locator('[name=offset]').input_value()=='250'
    dlg.locator('summary').click()
    dlg.locator('[name=name]').fill('Стояк мансарды')
    dlg.locator('[name=width]').fill('42.1234567')
    dlg.locator('[name=comment]').fill('За коробом')
    dlg.get_by_role('button',name='Сохранить').click()
    page.click('[data-eng=edit]')
    assert not dlg.locator('[name=width]').is_visible()
    dlg.locator('[name=diameter]').fill('32')
    dlg.get_by_role('button',name='Сохранить').click()
    assert page.evaluate("""() => {
        const e=P().engineering[0];
        return e.diameter===.032 && e.width===42.1234567/1000 && e.comment==='За коробом' && e.name==='Стояк мансарды';
    }""")
    page.click('[data-eng=delete]')
    assert page.locator('[data-eng=edit]').count()==0
    back()


def run(page, url):
    errors = []
    page.on('pageerror', lambda e: errors.append(e.stack or str(e)))
    page.on('dialog', lambda dialog: dialog.accept())
    page.goto(url)
    enter_app(page)
    if not url.startswith('file:'):
        page.evaluate('async()=>{await navigator.serviceWorker.ready}')
        page.reload()
        enter_app(page)
        page.wait_for_function('navigator.serviceWorker.controller')
    page.context.set_offline(True)
    page.click('[data-a=settings]')
    original_viewport=page.viewport_size
    for width in (320,390,768):
        page.set_viewport_size({'width':width,'height':800})
        assert page.locator('.data-actions').evaluate("""group=>{
            const card=group.closest('.card').getBoundingClientRect();
            const boxes=[...group.querySelectorAll('button')].map(b=>{
                const box=b.getBoundingClientRect(), text=document.createRange();
                text.selectNodeContents(b);
                const label=text.getBoundingClientRect();
                if(label.left<box.left-1 || label.right>box.right+1) throw Error('Clipped button label');
                return box;
            });
            return boxes.every((b,i)=>b.left>=card.left && b.right<=card.right && b.height>=44 &&
                boxes.slice(i+1).every(c=>b.right<=c.left || c.right<=b.left || b.bottom<=c.top || c.bottom<=b.top));
        }""")
    page.set_viewport_size(original_viewport)
    with page.expect_file_chooser() as picker:
        page.get_by_role('button',name='Импорт PDF и других чертежей').click()
    def field(k):
        return page.locator(f'[data-el="{k}"]')
    def act(k):
        page.click(f'[data-do="{k}"]')
    picker.value.set_files({'name':'house.pdf', 'mimeType':'application/pdf','buffer':pdf_fixture()})
    page.wait_for_function("document.querySelector('[data-el=status]').textContent.includes('готова')",timeout=15000)
    assert 'Векторные' in field('note').text_content()
    assert '4000' in field('texts').text_content()
    assert field('candidate').locator('option').count() >= 2
    assert field('guesses').is_visible()
    assert page.evaluate("document.querySelector('.drawing-dialog').scrollWidth<=document.querySelector('.drawing-dialog').clientWidth+1")
    field('kind').select_option('house')
    field('candidate').select_option('0')
    act('select')
    field('length').fill('4000')
    act('calibrate')
    def point(x,y):
        field('preview').evaluate('(c,p)=>{c.scrollIntoView();const b=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent("click",{clientX:b.left+b.width*p[0],clientY:b.top+b.height*p[1],bubbles:true}))}', [x,y])
    point(.1,1-20/120)
    point(.725,1-20/120)
    field('height').fill('2750')
    field('room').fill('Кухня')
    field('floor').fill('1 этаж')
    page.locator('summary').filter(has_text='Стены и проёмы').click()
    field('wall').select_option('1')
    for key,value in [('offset','500'),('width','800'),('opheight','2000')]:
        field(key).fill(value)
    act('addOp')
    act('confirmRoom')
    assert 'Кухня' in field('rooms').text_content(),field('status').text_content()
    field('page').select_option('2')
    page.wait_for_function("document.querySelector('[data-el=status]').textContent.includes('Страница 2 готова')")
    assert 'Растровая' in field('note').text_content()
    assert field('candidate').locator('option').count() >= 2
    field('candidate').select_option('0')
    act('select')
    field('length').fill('3200')
    act('calibrate')
    point(.1,.2)
    point(.9,.2)
    field('height').fill('2500')
    field('room').fill('Мансарда')
    field('floor').fill('2 этаж')
    field('level').fill('3250')
    act('confirmRoom')
    field('keep').check()
    act('create')
    try:
        page.wait_for_selector('dialog.drawing-dialog',state='detached')
    except Exception as exc:
        raise AssertionError([field('status').text_content(),field('summary').text_content(),errors]) from exc
    assert page.evaluate('P().rooms.length===2 && P().floors.length===2 && P().rooms[0].walls.length===5 && Math.abs(P().rooms[0].walls[0].len-4)<0.03 && geo(P().rooms[0]).closed')
    assert page.evaluate("P().rooms[0].ops[0].w===.8 && sceneFloors3(P()).length===2 && allSheets27(P()).filter(s=>s.title.startsWith('План ·')).length===2")
    for size in (360,390):
        page.set_viewport_size({'width':size,'height':800})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    check_entry_door(page)
    check_room_step(page)
    page.click('[data-a=moretabs]')
    page.click('[data-t=engineering]')
    page.click('[data-eng=new]')
    dlg=page.locator('.eng-dialog')
    dlg.locator('[name=wallIndex]').select_option('0')
    dlg.locator('[name=offset]').fill('450')
    dlg.locator('[name=height]').focus()
    page.evaluate('measure24(1.25)')
    assert dlg.locator('[name=height]').input_value()=='1250'
    dlg.locator('summary').click()
    dlg.locator('[name=name]').fill('Ввод воды')
    dlg.locator('[name=diameter]').fill('25')
    dlg.locator('button[type=submit]').click()
    assert page.evaluate('P().engineering[0].markNo===2 && P().engineeringNextMark===3')
    # Legacy records get unique stable numbers; changing array order keeps them.
    assert page.evaluate('''()=>{
        const p={engineering:[{id:'old-a'},{id:'old-b',markNo:8},{id:'old-c',markNo:8}]};
        Eng.items(p);const before=Object.fromEntries(p.engineering.map(e=>[e.id,Eng.marker(p,e)]));
        p.engineering.reverse();Eng.items(p);
        return new Set(Object.values(before)).size===3 && p.engineering.every(e=>Eng.marker(p,e)===before[e.id]);
    }''')
    orig=image_bytes()
    with page.expect_file_chooser() as picker:
        page.click('[data-eng=photo]')
    picker.value.set_files({'name':'sample.png','mimeType':'image/png','buffer':orig})
    page.wait_for_function('P().engMedia?.photos.length===1')
    page.locator('[data-eng-photo]').click()
    assert page.locator('.eng-dialog a[download]').get_attribute('download')=='sample.png'
    page.click('.eng-dialog [data-close]')
    page.click('[data-eng=copy]')
    assert page.evaluate('P().engineering.length===2&&P().engMedia.photos[0].elements.length===2&&P().engineering[1].markNo===3&&P().engineeringNextMark===4')
    page.locator('[data-eng=delete]').last.click()
    assert page.evaluate('P().engineering.length===1&&P().engMedia.photos[0].elements.length===1&&P().engineering[0].markNo===2&&P().engineeringNextMark===4')
    before_failure=page.evaluate('JSON.stringify(P())')
    page.evaluate("()=>{window.originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw Error('test storage failure')}}")
    page.click('[data-eng=copy]')
    assert page.evaluate('JSON.stringify(P())')==before_failure
    page.click('[data-eng=delete]')
    assert page.evaluate('JSON.stringify(P())')==before_failure
    page.evaluate('Storage.prototype.setItem=window.originalSetItem;delete window.originalSetItem;save()')
    page.click('[data-eng=edit]')
    assert dlg.locator('[name=wallIndex]').input_value()=='0'
    dlg.locator('[name=offset]').fill('650')
    dlg.locator('button[type=submit]').click()
    assert page.evaluate('Math.abs(Eng.anchor(P(),P().engineering[0]).offset-.65)<1e-6')
    assert page.evaluate("""() => {
      const p=P(),r=p.rooms[0],e=p.engineering[0],svg=allSheets27(p);
      return svg.some(s=>s.svg.includes('data-eng-marker')) && svg.some(s=>s.title.includes('ведомость')) &&
         peSVG28(r).includes('data-eng-marker') && new TextDecoder().decode(planDXF(p)).includes('ENG_WATER');
    }""")
    assert page.evaluate("""async()=>{const T=await loadThree27(),box=new T.Group();eng3d(T,P(),box);return box.children.length===1}""")
    if page.evaluate("!!document.createElement('canvas').getContext('webgl2')"):
        page.click('[data-t="3d"]')
        try:
            page.wait_for_function('Boolean(V3?.kick)')
        except Exception as exc:
            raise AssertionError([errors,page.locator('#v3d27').inner_text()]) from exc
        page.select_option('#scene-floor3',index=1)
        page.wait_for_function('Boolean(V3?.kick)')
        if not page.locator('[data-t=info]').is_visible():
            page.click('[data-a=moretabs]')
    page.click('[data-t=info]')
    with page.expect_download() as download:
        page.click('[data-a=projectZip]')
    archive=download.value.path().read_bytes()
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        saved = json.loads(z.read('project.json'))['projects'][0]
        assert saved['engineering'][0]['markNo']==2 and saved['engineeringNextMark']==4
        assert saved['rooms'][0]['ops'][0]['doorPurpose']=='entry'
        designer=json.loads(z.read('documents/designer/project.json'))['projects'][0]
        assert designer['engineering']==saved['engineering']
        assert designer['rooms'][0]['ops'][0]['doorPurpose']=='entry'
        assert any('И-002' in z.read(n).decode() for n in z.namelist() if n.endswith('.svg'))
        assert 'И-002' in z.read('documents/designer/plan.dxf').decode('cp1251')
        assert 'И-002' in z.read('documents/rooms/room-1.dxf').decode('cp1251')
        assert next(r for r in saved['rooms'] if r['name']=='Мансарда')['surveyTZ']['walls'] == {
            'status': 'measured', 'notes': 'Стена 2: 180 мм с отделкой'}
        assert z.read('source/drawing.pdf')==pdf_fixture()
        assert z.read('media/0-original.png')==orig
        assert z.read('documents/drawings.pdf').startswith(b'%PDF')
        survey=z.read('documents/survey-tz.txt').decode('utf-8-sig')
        assert 'ВЕДОМОСТЬ ОБМЕРА' in survey
        assert 'Мансарда' in survey
        if os.environ.get('ZAMER_VERIFY_CAD'):
            import ezdxf
            import ifcopenshell
            import ifcopenshell.geom
            import ifcopenshell.validate
            with tempfile.TemporaryDirectory() as tmp:
                dxf=Path(tmp)/'plan.dxf'
                dxf.write_bytes(z.read('documents/designer/plan.dxf'))
                drawing=ezdxf.readfile(dxf)
                assert not drawing.audit().errors and 'ENG_WATER' in drawing.layers
            model=ifcopenshell.file.from_string(z.read('documents/designer/model.ifc').decode())
            log=ifcopenshell.validate.json_logger()
            ifcopenshell.validate.validate(model,log)
            assert not log.statements,log.statements
            assert sorted(s.Elevation or 0 for s in model.by_type('IfcBuildingStorey'))==[0,3250]
            assert len(model.by_type('IfcSpace'))==2 and len(model.by_type('IfcWall'))>=9 and model.by_type('IfcDoor')
            for entity in model.by_type('IfcSpace')+model.by_type('IfcWall'):
                shape=ifcopenshell.geom.create_shape(ifcopenshell.geom.settings(),entity)
                assert len(shape.geometry.verts)>=9
        assert any(b'data:image/jpeg;base64' in z.read(x) for x in z.namelist() if x.endswith('.svg'))
    upload(page, archive)
    page.wait_for_function('DB.projects.length===2')
    page.reload()
    enter_app(page)
    assert page.evaluate("DB.projects.every(p=>p.engineering[0].markNo===2 && p.engineeringNextMark===4 && p.rooms[0].ops[0].doorPurpose==='entry')")
    assert page.evaluate("DB.projects.every(p=>p.rooms.find(r=>r.name==='Мансарда').surveyTZ.walls.notes==='Стена 2: 180 мм с отделкой')")
    assert page.evaluate("""async()=>{const [a,b]=DB.projects; const f=b.engMedia.photos[0],r=await PHDB.get(f.id),s=await PHDB.get(b.drawingSource.id);
     return r.original.size>0&&s.source.size===b.drawingSource.size&&a.drawingSource.id!==b.drawingSource.id&&a.engMedia.photos[0].id!==f.id&&Eng.anchor(b,b.engineering[0])?.i===0}""")
    assert page.evaluate("""async()=>{
      const c=document.createElement('canvas');c.width=240;c.height=160;const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,240,160);g.lineWidth=5;g.strokeRect(20,20,180,100);
      for(const [ext,type] of [['jpg','image/jpeg'],['png','image/png']]){
       const blob=await new Promise(r=>c.toBlob(r,type)),reader=await DrawingReader.open(new File([blob],'scan.'+ext)),p=await reader.page(1);
       if(!p.shapes.length||p.scale)return false;
       const scale=DrawingProject.calibration([{a:[20,20],b:[200,20],mm:3600}]);
       const {room}=DrawingProject.roomFrom({points:p.shapes[0].pts,h:2.7,name:'Скан',scale});
       if(!(geo(room).floor>6&&geo(room).floor<8))return false;
      }
      try{DrawingProject.calibration([{a:[0,0],b:[200,0],mm:4000},{a:[0,0],b:[100,0],mm:3000}]);return false}catch{}
      try{DrawingProject.checkShape([[0,0],[2,2],[0,2],[2,0]]);return false}catch{}
      return true;
    }""")
    assert page.evaluate(r"""()=>{
      const text='0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nLWPOLYLINE\n8\nWalls\n70\n1\n10\n0\n20\n0\n10\n3000\n20\n0\n10\n3000\n20\n4000\n10\n0\n20\n4000\n0\nENDSEC\n0\nEOF\n';
      const d=DrawingReader.dxf(text),{room}=DrawingProject.roomFrom({name:'DXF',h:2.7,points:d.shapes[0].pts,scale:d.scale});
      return Math.abs(geo(room).floor-12)<1e-5&&Math.abs(room.walls[0].len-3)<1e-5;
    }""")
    page.click('[data-a=settings]')
    page.click('[data-drawing-start]')
    data='0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n0\nLWPOLYLINE\n8\nWALLS\n70\n1\n10\n0\n20\n0\n10\n3000\n20\n0\n10\n3000\n20\n4000\n10\n0\n20\n4000\n0\nLINE\n8\nDOORS\n10\n400\n20\n0\n11\n1200\n21\n0\n0\nENDSEC\n0\nEOF'
    field('file').set_input_files({'name':'unit-mm.dxf','mimeType':'application/dxf','buffer':data.encode()})
    page.wait_for_function("document.querySelector('[data-el=status]').textContent.includes('готова')")
    field('candidate').select_option('0')
    act('select')
    field('room').fill('Проверка единиц')
    field('height').fill('2800')
    page.locator('summary').filter(has_text='Стены и проёмы').click()
    field('opHint').select_option('0')
    field('wall').select_option('1')
    act('pickOp')
    assert field('offset').input_value()=='400' and field('width').input_value()=='800'
    field('opheight').fill('2000')
    act('addOp')
    act('confirmRoom')
    act('create')
    page.wait_for_selector('.drawing-dialog',state='detached')
    assert page.evaluate('Math.abs(geo(P().rooms[0]).floor-12)<1e-5 && P().rooms[0].ops[0].w===.8')
    ocr=page.evaluate("""async()=>{
      const c=document.createElement('canvas');c.width=480;c.height=160;const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,480,160);g.fillStyle='black';g.font='bold 76px Arial';g.fillText('4000',40,104);
      return (await DrawingReader.digits(c,new AbortController().signal,()=>{})).map(l=>l.value);
    }""")
    assert '4000' in ocr,ocr
    assert not errors,errors


if __name__=='__main__':
    root=Path(__file__).resolve().parents[2]
    with http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(QuietHandler,directory=root)) as server,sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser=(pw.webkit.launch() if os.environ.get('ZAMER_ENGINE')=='webkit' else pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM')))
        try:
            page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,accept_downloads=True)
            page.set_default_timeout(9000)
            run(page,f'http://127.0.0.1:{server.server_port}/sotka/zamer/')
        finally:
            browser.close()
            server.shutdown()
    print('3.0: vector + scanned PDF, JPG/PNG, DXF units, editable floors, engineering CRUD, BLE dispatch, originals, PDF/ZIP round-trip and offline mobile viewport passed.')
