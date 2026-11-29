"""Browser acceptance for linked rooms and detailed surveys; exports real app ZIP.

Requires playwright, PyMuPDF, ezdxf, ifcopenshell and shapely. All fixtures are synthetic.
Set ZAMER_ENGINE=webkit for WebKit; ZAMER_ARTIFACTS for inspected export output.
"""
import base64
import functools
import http.server
import io
import json
import os
from pathlib import Path
import threading
import zipfile
import xml.etree.ElementTree as ET

from playwright.sync_api import sync_playwright
from media_roundtrip import QuietHandler, enter_app, upload


def geometry(page):
    samples = page.evaluate("""()=>{
      const rect=(id,w,d,turn)=>({id,name:id,h:2.7,walls:[{len:w,t:0},{len:d,t:turn},{len:w,t:turn},{len:d,t:turn}],ops:[]});
      const results=[];
      for(const turn of [90,-90])for(const rot of [0,37,90,180,270])for(let wall=1;wall<=4;wall++)for(let targetWall=1;targetWall<=4;targetWall++){
        const a=rect('a',4,5,turn),b=rect('b',2,3,-turn),o={type:'door',wall,offset:.5,w:.8,h:2},v={type:'door',wall:targetWall,offset:.3,w:.8,h:2};a.ops=[o];b.ops=[v];
        const p={rooms:[a,b],layout:{a:{x:10,y:10,rot}}};
        SurveyLinks.join(p,a,o,b,v,{w:.8,h:2},{source:'measured',value:.12,finish:'с отделкой'});
        const point=(r,o)=>{const q=opAt(r,o);return SurveyLinks.world(p,r)(q.s.at((q.t0+q.t1)/2))};
        const A=point(a,o),B=point(b,v);
        if(Math.abs(Math.hypot(A[0]-B[0],A[1]-B[1])-.12)>1e-6)throw Error('Door alignment gap');
        results.push(p.rooms.map(r=>roomShape(r,p.layout[r.id].rot).map(q=>[q[0]+p.layout[r.id].x,q[1]+p.layout[r.id].y])));
      }
      const L=[[0,0],[4,0],[4,1],[1,1],[1,4],[0,4]],inGap=[[2,2],[3,2],[3,3],[2,3]];
      if(SurveyLinks.overlaps(L,inGap)||!SurveyLinks.overlaps(L,L))throw Error('Concave collision');
      const a=rect('a',4,5,90),b=rect('b',2,3,90),o={type:'door',wall:4,offset:1,w:.8,h:2},v={type:'door',wall:2,offset:1,w:.9,h:2};a.ops=[o];b.ops=[v];
      const p={rooms:[a,b],layout:{a:{x:0,y:0,rot:0}}};
      try{SurveyLinks.candidate(p,a,o,b,v,.12);throw Error('mismatch accepted')}catch(e){if(!e.message.includes('Согласуйте'))throw e}
      o.doorPurpose='entry';try{SurveyLinks.candidate(p,a,o,b,{...v,w:.8},.12);throw Error('entry accepted')}catch(e){if(!e.message.includes('межкомнатные'))throw e}
      return results;
    }""")
    from shapely.geometry import Polygon
    assert len(samples) == 160
    for a, b in samples:
        assert Polygon(a).intersection(Polygon(b)).area < 1e-7


def inspect_zip(data, destination):
    import pymupdf
    import ezdxf
    import ifcopenshell
    import ifcopenshell.validate
    destination.mkdir(parents=True, exist_ok=True)
    (destination/'survey-linked-project.zip').write_bytes(data)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        assert z.testzip() is None
        project=json.loads(z.read('project.json'))['projects'][0]
        assert project['name']=='Тестовый обмер — коридор и санузел'
        a,b=project['rooms']
        assert a['ops'][0]['doorPurpose']=='entry'
        assert a['ops'][1]['w']==b['ops'][0]['w']==.9
        assert a['ops'][1]['h']==b['ops'][0]['h']==2.1
        assert a['walls'][3]['surveyThickness']==b['walls'][0]['surveyThickness']
        assert a['walls'][0]['surveyThickness']['source']=='unknown'
        assert a['walls'][0]['surveyThickness']['value'] is None
        assert b['surveyFloor']['thickness']==.06
        assert [e['markNo'] for e in project['engineering']]==[1,2,3,4,5]
        for path in z.namelist():
            if path.endswith('.json'):
                json.loads(z.read(path))
            elif path.endswith('.svg'):
                ET.fromstring(z.read(path))
            elif path.endswith('.pdf'):
                pdf=pymupdf.open(stream=z.read(path),filetype='pdf')
                assert len(pdf)>0
                for i,page in enumerate(pdf):
                    pix=page.get_pixmap(matrix=pymupdf.Matrix(1,1))
                    assert len(set(pix.samples[::100]))>4
                    pix.save(destination/(Path(path).stem+f'-{i+1}.png'))
                if path.endswith('drawings.pdf'):
                    assert len(pdf)>=7
            elif path.endswith('.dxf'):
                drawing=ezdxf.read(io.StringIO(z.read(path).decode('cp1251'),newline=None))
                assert not drawing.audit().errors
                texts=[e.dxf.text for e in drawing.modelspace().query('TEXT')]
                if path.endswith('plan.dxf'):
                    assert any('И-002' in t for t in texts)
                    assert any('t=120' in t for t in texts)
                    assert 'SURVEY_FLOOR' in drawing.layers and 'SURVEY_CEILING' in drawing.layers
            elif path.endswith(('.png','.jpg','.jpeg')):
                pix=pymupdf.Pixmap(z.read(path))
                assert pix.width>1 and pix.height>1
        model=ifcopenshell.file.from_string(z.read('documents/designer/model.ifc').decode())
        log=ifcopenshell.validate.json_logger()
        ifcopenshell.validate.validate(model,log)
        assert not log.statements,log.statements
        assert len(model.by_type('IfcSpace'))==2 and len(model.by_type('IfcDoor'))==3
        statement=z.read('documents/survey-tz.txt').decode('utf-8-sig')
        assert all(t in statement for t in ['Стяжка: есть','60 мм','И-002','Стояк холодной воды','толщина неизвестна','Подиум','Балка','полотно 800'])
        engineering=z.read('documents/engineering.csv').decode('utf-8-sig')
        assert 'выступ 60 мм' in engineering and 'Перекрытие' in engineering
        assert 'И-002' in z.read('documents/photos.csv').decode('utf-8-sig')
        assert any('И-002' in z.read(n).decode() for n in z.namelist() if n.endswith('.svg'))
        assert all(not n.endswith(('.dwg','.pla','.mp4')) for n in z.namelist())
        (destination/'files.txt').write_text('\n'.join(z.namelist()),encoding='utf-8')
        (destination/'project.json').write_bytes(z.read('project.json'))
    return project


def existing_room_flow(page):
    page.evaluate("""()=>{
      const p=DB.projects[1];p.doorLinks=[];save();
      p.rooms[1].ops[0].w=.8;p.rooms[1].ops[0].h=2;
      window.bathLayout={...p.layout[p.rooms[1].id]};p.layout[p.rooms[1].id]={x:7,y:7,rot:90};save();
      R.view='room';R.pid=p.id;R.rid=p.rooms[0].id;UI.step28='door';UI.sel28={rid:R.rid,src:'op',i:1};render();
    }""")
    page.click('[data-survey=join]')
    form=page.locator('.survey-dialog form')
    assert form.locator('[name=pickw]').input_value()==''
    assert form.locator('[name=pickh]').input_value()==''
    before=page.evaluate('JSON.stringify(P())')
    form.locator('[data-preview]').click()
    assert form.locator('.survey-error').inner_text()
    assert page.evaluate('JSON.stringify(P())')==before
    form.locator('[name=pickw]').select_option('a');form.locator('[name=pickh]').select_option('a')
    form.locator('[data-preview]').click()
    assert form.locator('.survey-preview svg').is_visible()
    assert page.evaluate('JSON.stringify(P())')==before
    form.get_by_role('button',name='Подтвердить совмещение').click()
    page.wait_for_selector('.survey-dialog',state='detached')
    assert page.evaluate('P().doorLinks.length===1&&P().rooms[1].ops[0].h===2.1')
    # A temporarily open contour can be measured incrementally, then realigned.
    assert page.evaluate("""()=>{
      const p=P(),r=p.rooms[1];r.walls[1].len+=.1;if(!save()||!p.doorLinks[0].needsAlignment)return false;
      r.walls[3].len+=.1;return save()&&!p.doorLinks[0].needsAlignment;
    }""")
    # Third-room obstruction rejects a proposed join without changing the project.
    page.evaluate("""()=>{
      const p=P();p.doorLinks=[];save();
      const b=p.rooms[1],obstruction=Survey.clone(b);obstruction.id='blocked';obstruction.name='Препятствие';obstruction.ops=[];obstruction.surveyFeatures=[];
      p.rooms.push(obstruction);p.layout.blocked={...p.layout[b.id]};p.layout[b.id]={x:7,y:7,rot:90};save();
      R.rid=p.rooms[0].id;UI.sel28={rid:R.rid,src:'op',i:1};render();
    }""")
    before=page.evaluate('JSON.stringify(P())')
    page.click('[data-survey=join]')
    form=page.locator('.survey-dialog form');form.locator('[data-preview]').click()
    assert 'пересекаются' in form.locator('.survey-error').inner_text()
    assert page.evaluate('JSON.stringify(P())')==before
    form.locator('[data-survey-cancel]').click()
    page.evaluate("""()=>{const p=P();p.rooms=p.rooms.filter(r=>r.id!=='blocked');delete p.layout.blocked;save()}""")


def run(page, url, output):
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('dialog',lambda d:d.accept())
    page.goto(url);enter_app(page)
    page.evaluate('async()=>{await navigator.serviceWorker.ready}')
    page.reload();enter_app(page)
    page.wait_for_function('navigator.serviceWorker.controller')
    page.context.set_offline(True)
    geometry(page)
    page.evaluate("""()=>{
      const p={id:'survey-test',name:'Тестовый обмер — коридор и санузел',ts:Date.now(),rooms:[{id:'hall',name:'Коридор',h:2.7,closed:true,walls:[{len:2,t:0},{len:5,t:90},{len:2,t:90},{len:5,t:90,surveyThickness:{source:'measured',value:.12,finish:'с отделкой'}}],ops:[{type:'door',doorPurpose:'entry',wall:1,offset:.5,w:.9,h:2.1},{type:'door',wall:4,offset:1.5,w:.8,h:2,hinge:'a',swing:'in'}],points:[]}],layout:{hall:{x:0,y:0,rot:0}}};
      DB.projects=[p];save();R.view='project';R.pid=p.id;R.tab='rooms';render();
    }""")
    page.locator('[data-a=room]').filter(has_text='Коридор').click()
    page.locator('.steps28 [data-k=walls]').click()
    page.locator('[data-survey=wall][data-wall="0"]').click()
    form=page.locator('.survey-dialog form')
    assert form.locator('[name=thickness]').input_value()==''
    form.get_by_role('button',name='Сохранить',exact=True).click()
    page.locator('.steps28 [data-k=door]').click()
    page.locator('button[data-a=pesel][data-src=op][data-i="1"]').click()
    page.click('[data-survey=new-room]')
    form=page.locator('.survey-dialog form')
    assert form.locator('[name=draft]').is_checked()
    assert form.locator('[name=roomW]').input_value()==''
    form.locator('[data-preview]').click()
    assert 'Контур новой комнаты условный' in form.locator('.survey-preview').inner_text()
    assert page.evaluate('P().rooms.length')==1
    form.locator('[name=draft]').uncheck()
    form.locator('summary').filter(has_text='Известные').click()
    for k,v in [('roomW','2400'),('roomD','2000'),('roomH','2700'),('offset','600')]:form.locator(f'[name={k}]').fill(v)
    form.locator('[data-preview]').click()
    assert form.locator('.survey-preview svg').is_visible(),form.locator('.survey-error').inner_text()
    page.screenshot(path=str(output/'join-preview.png'))
    form.get_by_role('button',name='Подтвердить совмещение').click()
    page.wait_for_selector('.survey-dialog',state='detached')
    assert page.evaluate('P().rooms.length===2&&P().doorLinks.length===1')
    assert page.evaluate('Math.max(...roomShape(P().rooms[1],P().layout[P().rooms[1].id].rot).map(q=>q[0]+P().layout[P().rooms[1].id].x))<0')
    # Editing through the original doorway card synchronizes the opposite side.
    page.locator('button[data-a=pesel][data-src=op][data-i="1"]').click()
    page.locator('[data-pe=w]').fill('900');page.locator('[data-pe=w]').dispatch_event('change')
    page.locator('[data-pe=h]').fill('2100');page.locator('[data-pe=h]').dispatch_event('change')
    assert page.evaluate('P().rooms[1].ops[0].w===.9 && P().rooms[1].ops[0].h===2.1')
    before=page.evaluate('JSON.stringify(P())')
    page.evaluate("()=>{window.originalSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw Error('storage failure')}}")
    page.locator('[data-pe=w]').fill('1000');page.locator('[data-pe=w]').dispatch_event('change')
    assert page.evaluate('JSON.stringify(P())')==before
    page.evaluate('Storage.prototype.setItem=window.originalSetItem;delete window.originalSetItem')
    page.locator('.survey-extra summary').click()
    page.click('[data-survey=opening]')
    form=page.locator('.survey-dialog form')
    form.locator('[name=leafW]').fill('800');form.locator('[name=leafH]').fill('2000');form.locator('[name=reveal]').fill('120');form.locator('[name=confirmed]').check()
    form.get_by_role('button',name='Сохранить',exact=True).click()
    page.locator('.steps28 [data-k=window]').click()
    page.locator('[data-a=add28][data-k=window]').click()
    page.locator('.survey-extra summary').click();page.click('[data-survey=opening]')
    form=page.locator('.survey-dialog form')
    form.locator('[name=sashes]').fill('2');form.locator('[name=opening]').select_option('tiltTurn')
    form.locator('[name=reach]').fill('500');form.locator('[name=reveal]').fill('180');form.locator('[name=confirmed]').check()
    form.get_by_role('button',name='Сохранить',exact=True).click()
    page.locator('.bar [data-a=back]').click()
    page.locator('[data-a=room]').filter(has_text='Санузел').click()
    page.locator('.steps28 [data-k=height]').click()
    page.click('[data-survey=floor]')
    form=page.locator('.survey-dialog form')
    form.locator('[name=screed]').select_option('yes');form.locator('[name=source]').select_option('measured')
    form.locator('[name=thickness]').focus();page.evaluate('onMeasure(.06)')
    assert form.locator('[name=thickness]').input_value()=='60'
    form.get_by_role('button',name='Сохранить',exact=True).click()
    page.click('[data-survey=feature-floor]')
    form=page.locator('.survey-dialog form')
    form.locator('[name=kind]').select_option('podium')
    for k,v in [('offset','1400'),('width','500'),('depth','400'),('height','120')]:form.locator(f'[name={k}]').fill(v)
    form.locator('[name=confirmed]').check();form.get_by_role('button',name='Сохранить',exact=True).click()
    page.click('[data-survey=feature-ceiling]')
    form=page.locator('.survey-dialog form')
    for k,v in [('offset','100'),('width','800'),('depth','300'),('height','200')]:form.locator(f'[name={k}]').fill(v)
    form.locator('summary').click();form.locator('[name=level]').fill('2500');form.locator('[name=confirmed]').check();form.get_by_role('button',name='Сохранить',exact=True).click()
    # Existing engineering cards: no second electrical/photo subsystem.
    page.evaluate("""()=>{
      const p=P(),r=p.rooms[1];r.walls[1].engKey='survey-wall';
      p.engineering=[['power','Щит','Электрощит'],['water','Стояк','Стояк холодной воды'],['waste','Вывод','Канализационный отвод'],['air','Отверстие','Вентиляционное отверстие'],['power','Автомат квартиры','Автомат в общем коридоре']].map(([group,type,name],i)=>({id:'e'+i,group,type,name,surface:i===4?'Без привязки':'Стена',room:i===4?'':r.id,zone:i===4?'Общий коридор':'',wallKey:'survey-wall',offset:.25+i*.3,height:i===3?2.3:.5,diameter:i===1?.025:i===2?.05:null,width:i===0?.4:.1,sizeH:i===0?.6:.1,projection:i===1?.06:null,status:'Существующий',accuracy:'Измерено',base:i===2?'Перекрытие':'Чистовой',comment:i===1?'Подтверждённый стояк. '+('Длинное описание узла; '.repeat(14)):''}));
      save();R.view='project';R.tab='engineering';R.rid=null;UI.sel28=null;UI.more27=true;render();
    }""")
    photo=base64.b64decode(page.evaluate("""()=>{const c=document.createElement('canvas');c.width=400;c.height=240;const g=c.getContext('2d');g.fillStyle='#eee';g.fillRect(0,0,400,240);g.fillStyle='#1686bc';g.fillRect(170,20,45,200);g.fillStyle='#222';g.font='20px Arial';g.fillText('И-002 · ТЕСТОВОЕ ФОТО',35,225);return c.toDataURL('image/png').split(',')[1]}"""))
    with page.expect_file_chooser() as picker:page.locator('[data-eng=photo][data-id=e1]').click()
    picker.value.set_files({'name':'test-riser.png','mimeType':'image/png','buffer':photo})
    page.wait_for_function('P().engMedia?.photos.length===1')
    page.locator('[data-eng-photo]').click()
    page.locator('.eng-dialog [name=purpose]').select_option('node')
    page.locator('.eng-dialog [name=caption]').fill('Тестовый стояк, привязка и выступ проверены')
    page.locator('.eng-dialog [name=caption]').dispatch_event('change')
    page.locator('.eng-dialog [data-close]').click()
    for width in [320,390]:
        page.set_viewport_size({'width':width,'height':844})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    page.screenshot(path=str(output/'engineering-mobile.png'))
    page.reload();enter_app(page)
    page.evaluate("()=>{R.view='project';R.pid=DB.projects[0].id;R.tab='info';render()}")
    with page.expect_download() as dl:page.click('[data-a=projectZip]')
    data=dl.value.path().read_bytes();project=inspect_zip(data,output)
    upload(page,data);page.wait_for_function('DB.projects.length===2')
    page.reload();enter_app(page)
    assert page.evaluate('DB.projects.every(p=>p.doorLinks.length===1&&p.rooms[1].ops[0].w===.9&&p.engineering[1].markNo===2)')
    assert page.evaluate('async()=>{const p=DB.projects[1],f=await PHDB.get(p.engMedia.photos[0].id);return f.original.size>0}')
    existing_room_flow(page)
    # A deletion removes only the link. Re-imported neighbour and its media survive.
    assert page.evaluate("""()=>{const p=DB.projects[0],bath=Survey.clone(p.rooms[1]);delete bath.ops[0].surveyHideSwing;p.rooms[0].ops.splice(1,1);if(!save())return false;return !p.doorLinks.length&&JSON.stringify(p.rooms[1])===JSON.stringify(bath)}""")
    assert page.evaluate("""async()=>{
      const p=DB.projects[1],a=p.rooms[0],b=p.rooms[1],media=p.engMedia.photos[0].id;
      SurveyLinks.join(p,a,a.ops[1],b,b.ops[0],{w:.9,h:2.1},SurveyLinks.thickness(a.walls[3]));if(!save())return false;
      removeProjectsOrRooms(p,'rooms',[b],[a]);
      return p.rooms.length===1&&!p.doorLinks.length&&b.ops[0].w===.9&&Boolean((await PHDB.get(media)).original);
    }""")
    assert not errors,errors
    print('160 geometry cases, independent polygon checks, UI create/link, sync/rollback, details, originals, real ZIP/PDF/DXF/IFC and restore passed')


if __name__=='__main__':
    root=Path(__file__).resolve().parents[2]
    output=Path(os.environ.get('ZAMER_ARTIFACTS',str(root.parent/'zamer-survey-test-output')))
    output.mkdir(parents=True,exist_ok=True)
    with http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(QuietHandler,directory=root)) as server,sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.webkit.launch() if os.environ.get('ZAMER_ENGINE')=='webkit' else pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM'))
        try:
            page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,accept_downloads=True,color_scheme='dark')
            page.set_default_timeout(12000)
            run(page,f'http://127.0.0.1:{server.server_port}/sotka/zamer/',output)
        finally:browser.close();server.shutdown()
