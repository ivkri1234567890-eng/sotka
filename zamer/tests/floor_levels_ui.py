"""Mobile room height workflow, actual PDF/DXF and backup data."""
import functools, os, subprocess, tempfile, threading
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*_): pass

with ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(ROOT))) as srv:
 threading.Thread(target=srv.serve_forever,daemon=True).start()
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM'))
  c=b.new_context(viewport={'width':393,'height':852},has_touch=True,is_mobile=True,service_workers='block',accept_downloads=True)
  c.add_init_script("window.Native={load:()=>localStorage.getItem('zs:db'),save:s=>{localStorage.setItem('zs:db',s);return true}}")
  p=c.new_page();p.set_default_timeout(6000);err=[];p.on('pageerror',lambda e:err.append(str(e)))
  p.goto(f'http://127.0.0.1:{srv.server_port}/zamer/')
  p.evaluate("""()=>{
   const r={id:'a',name:'Тестовая комната',h:2.7,walls:[4,3,4,3].map((len,i)=>({len,t:i?90:0})),ops:[],points:[],fin:{}};
   DB.projects=[{id:'p',name:'Нивелир',rooms:[r],layout:{a:{x:0,y:0,rot:0,status:'confirmed'}},links:[],doorLinks:[]}];
   R={view:'room',pid:'p',rid:'a',tab:'rooms'};UI.step28='height';save();render();
  }""")
  d=p.locator('[data-level-card]')
  assert d.count()==1 and not d.evaluate('(d)=>d.open')
  assert p.evaluate("ProDocs.proPages(P()).every(pg=>pg.meta.kind!=='levels')")
  def inp(selector,key,val):
   el=p.locator(f'[{selector}="{key}"]')
   el.fill(str(val))
   el.dispatch_event('change')
  for key,val in {'c1':2700,'c2':2720,'c3':2705,'mid':2710}.items():
   inp('data-hp',key,val)
  d.locator('summary').click()
  assert p.evaluate('''()=>{
    const r={walls:[{},{},{}],hpts:{c1:2.7,c2:2.72,c3:2.73},levelFloorMm:{c1:1000,c2:1020,c3:1030}},a=ProSheets.levelSurvey(r);
    const b=ProSheets.levelSurvey({...r,levelFloorMm:{c1:1000,c2:1000,c3:1000}});
    return a.floorRange===30&&a.ceilRange===0&&b.floorRange===0&&b.ceilRange===30;
  }''')
  inp('data-level-floor','c1',1000)
  assert d.inner_text().find('нужно 2 точки')>=0
  for key,val in {'c2':1020,'c3':1030,'c4':1010,'mid':1005}.items():
   inp('data-level-floor',key,val)
  assert 'Перепад пола: 30 мм · Потолка: 30 мм' in d.inner_text(),d.inner_text()
  assert p.evaluate("ProSheets.levelSurvey(RM()).rows.map(x=>[x.floor,x.ceil])")==[[0,2700],[-20,2700],[-30,2675],[-10,None],[-5,2705]]
  inp('data-level-floor','c3',3500)
  assert 'Перепроверьте У3' in d.inner_text()
  assert p.evaluate("ProSheets.levelSurvey(RM()).rows[2].ceil") is None
  inp('data-level-floor','c3',-1)
  assert p.locator('[data-level-floor=c3]').input_value()=='3500'
  inp('data-level-floor','c3',1030)
  p.reload()
  p.evaluate("R={view:'room',pid:'p',rid:'a',tab:'rooms'};UI.step28='height';render()")
  assert p.locator('[data-level-floor=mid]').input_value()=='1005'
  assert p.evaluate("""async()=>{
    const pack=await ZamerZip.encode(P(),DB.settings,async()=>null,[]);
    const z=await ZamerZip.decode(new File([pack],'test.zip'));
    validateBackup(z.backup);
    return z.backup.projects[0].rooms[0].levelFloorMm.c3===1030;
  }""")
  assert p.evaluate("""()=>{
    const ps=ProDocs.proPages(P()),l=ps.find(x=>x.meta.kind==='levels');
    return l&&ps.every(x=>x.total===ps.length)&&l.items.some(x=>x.s==='Отм. потолка')
      &&ps.find(x=>x.meta.kind==='plan').items.some(x=>x.layer==='LEVELS'&&x.s==='Ц');
  }""")
  with tempfile.TemporaryDirectory() as td:
   pdf=Path(td)/'test.pdf'
   p.evaluate("R={view:'project',pid:'p',rid:null,tab:'docs'};render()")
   assert p.get_by_role('heading',name='Лист · Перепады пола и потолка').count()==1
   with p.expect_download(timeout=15000) as dl:
    p.locator('[data-a=docs][data-m=pdf]').click()
   dl.value.save_as(pdf)
   result=subprocess.check_output(['pdftotext','-layout',str(pdf),'-'],text=True)
   for label in ('ПЕРЕПАДЫ ПОЛА И ПОТОЛКА','Перепад пола: 30 мм','Перепад потолка: 30 мм','2675','1030'):
    assert label in result, label
   if os.environ.get('ZAMER_LEVEL_PREVIEW'):
    page=result[:result.index('ПЕРЕПАДЫ ПОЛА И ПОТОЛКА')].count('\f')+1
    subprocess.run(['pdftoppm','-png','-scale-to','1150','-f',str(page),'-l',str(page),'-singlefile',str(pdf),os.environ['ZAMER_LEVEL_PREVIEW']],check=True)
   dxf=p.evaluate("new TextDecoder().decode(ProDocs.modelDXF(P()))")
   for label in ('LEVELS','ПЕРЕПАДЫ ПОЛА И ПОТОЛКА','2675','1030'):
    assert label in dxf,label
   p.evaluate("R={view:'room',pid:'p',rid:'a',tab:'rooms'};render()")
   for key in ('c1','c2','c3','c4','mid'): inp('data-level-floor',key,'')
   assert p.evaluate("!RM().levelFloorMm&&ProDocs.proPages(P()).every(pg=>pg.meta.kind!=='levels')")
  assert not err,err
  print('PASS: optional mobile inputs, flat-vs-uneven ceiling, incomplete/invalid, reload, ZIP, visible docs, actual PDF/DXF, clearing.')
