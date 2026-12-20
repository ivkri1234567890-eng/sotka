"""Integration check for WEB 3D leaves, arched openings and measured columns."""
import functools
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
import os, threading, subprocess
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*_): pass
with ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(ROOT))) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{server.server_port}/zamer/'
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM'),args=['--no-sandbox'])
        context=browser.new_context(viewport={'width':393,'height':852},has_touch=True,is_mobile=True,service_workers='block')
        context.add_init_script("""window.Native={load:()=>localStorage.getItem('zs:db'),save:s=>{localStorage.setItem('zs:db',s);return true}};""")
        page=context.new_page()
        page.set_default_timeout(10000)
        err=[]
        page.on('pageerror',lambda e:err.append(str(e)))
        page.goto(url)
        page.evaluate("""() => {
            const r={id:'test-room',name:'Тестовая комната',h:2.7,walls:[4,3,4,3].map((len,i)=>({len,t:i?90:0})),ops:[
                {type:'door',wall:1,w:.8,h:2.1,offset:.3,hinge:'a',swing:'in',leafW:.74},
                {type:'door',wall:2,w:.9,h:2.05,offset:.7,passage:true}
            ], points:[],fin:{}};
            DB.projects=[{id:'test',name:'Тестовый объект',v:'s',rooms:[r],layout:{[r.id]:{x:0,y:0,rot:0,status:'confirmed'}}}];
            R={view:'room',pid:'test',rid:r.id,tab:'rooms'}; UI.step28='door';save();render();
        }""")
        page.get_by_role('button',name='+ Арка',exact=True).click()
        page.locator('[data-pe=fl]').fill('500')
        page.locator('[data-pe=fl]').dispatch_event('change')
        # Whichever wall was offered by the editor, let the two recorded ends define width.
        right=page.evaluate("Math.round((wlen(RM(),RM().ops.at(-1).wall-1)-.5-1.0)*1000)")
        page.locator('[data-pe=fr]').fill(str(right))
        page.locator('[data-pe=fr]').dispatch_event('change')
        page.locator('[data-pe=archRise]').fill('350')
        page.locator('[data-pe=archRise]').dispatch_event('change')
        assert page.evaluate("RM().ops.at(-1).arch && RM().ops.at(-1).passage && RM().ops.at(-1).archRise===.35")
        page.get_by_role('button',name='Готово',exact=True).click()
        for kind,n in [('Квадратная',450),('Круглая',350)]:
            page.get_by_role('button',name=f'+ {kind} колонна',exact=True).click()
            dialog=page.locator('[data-survey-column-dialog]')
            for name,val in [('x',1400 if n==450 else 2400),('y',800),('w',n),('h',2650)]:
                dialog.locator(f'[name={name}]').fill(str(val))
            dialog.get_by_role('button',name='Сохранить',exact=True).click()
            dialog.wait_for(state='detached')
        page.get_by_role('button',name='К1 · 450 × 2650 мм',exact=True).click()
        dialog=page.locator('[data-survey-column-dialog]')
        assert dialog.locator('[name=x]').input_value()=='1400'
        dialog.locator('[name=x]').fill('3950')
        dialog.get_by_role('button',name='Сохранить',exact=True).click()
        assert 'выходит' in dialog.locator('[role=status]').inner_text()
        dialog.get_by_role('button',name='Отмена',exact=True).click()
        test=page.evaluate("""async() => {
            const p=P(),r=RM(),T=await loadThree27(),grp=new T.Group();
            UI.v3fin=true;build3d27(T,p,grp);
            const leaves=grp.children.filter(m=>m.userData.surveyDoor==='leaf');
            const columns=grp.children.filter(m=>m.userData.surveyColumn);
            validateBackup(JSON.parse(localStorage.getItem('zs:db')));
            const pr=ProDocs.proRoomInput(r,p),items=[];
            ProSheets.columnPlan(pr,x=>x.map(v=>v*1000),items,85);
            const ez=ProSheets.openingElevation(pr.openings.at(-1),0,0,1000,2000,1000);
            const dxf=new TextDecoder().decode(ProDocs.modelDXF(p));
            const arch=ProSheets.elevSheet({room:pr,project:{name:'Тест'},wallIndices:[pr.openings.at(-1).edge]});
            return {leaf:leaves.map(x=>x.geometry.parameters.width),columns:columns.map(x=>x.geometry.type),
              arch:ez.t, arcTop:Math.min(...ez.pts.map(q=>q[1])),
              columnShapes:items.filter(i=>i.t!=='text').map(i=>i.t),dxf:dxf.includes('К1 450')&&dxf.includes('К2 Ø350'),
              named:arch.items.some(v=>v.s?.startsWith('Арка')),area:geo(r).openA};
        }""")
        assert test['leaf']==[.74],test
        assert test['columns']==['BoxGeometry','CylinderGeometry'],test
        assert test['arch']=='poly' and test['arcTop']==-2000 and test['named'],test
        assert test['columnShapes']==['poly','circle'] and test['dxf'],test
        import math
        assert abs(test['area']-(.8*2.1+.9*2.05+2-(1-math.pi/4)*.35))<1e-8,test
        assert not err,err
        print('PASS: arch from UI, distinct 3D door leaf, measured columns and DXF/PDF drawing models, geometric area and invalid position')
        plan_text=page.evaluate("""() => ProDocs.proPages(P()).find(p=>p.meta.kind==='overall').items.map(i=>i.s).filter(Boolean).join(' ')""")
        assert 'Не является документом БТИ или ЕГРН' in plan_text
        pdf=bytes(page.evaluate("""async() => [...await ProDocs.proPdfBytes(P())]"""))
        assert pdf.startswith(b'%PDF')
        pdftotext=subprocess.run(['pdftotext','-f','1','-l','1','-','-'],input=pdf,stdout=subprocess.PIPE,check=True).stdout.decode()
        assert '218-ФЗ' in pdftotext and 'ст. 26 ЖК РФ' in pdftotext and 'контрольный замер' in pdftotext
        print('PASS: actual first PDF sheet and general plan include purpose, legal references and verification note')

        browser.close()
