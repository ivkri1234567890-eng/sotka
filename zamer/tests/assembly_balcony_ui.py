from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import mimetypes,os
D=Path(__file__).parent
repo=D.parents[1]
html=repo/'zamer/index.html'
def room(rid,name,w,d,doorOffsets):
 return dict(id=rid,name=name,h=2.7,walls=[dict(len=n,t=t) for n,t in [(w,0),(d,90),(w,90),(d,90)]],closed=True,ops=[dict(type='door',wall=1,w=.8,h=2.05,offset=o,uid=rid+str(i)) for i,o in enumerate(doorOffsets)],points=[dict(type='socket',wall=2,offset=.45,height=.2,id=rid+'p')],fin={})
def layout(x,y): return dict(x=x,y=y,rot=0,status='draft')
p=dict(id='test-apt',name='Объект 11 – тест',v='s',rooms=[room('corr','Коридор',5,1.3,[.45,3.55]),room('bath','Ванная',1.45,2,[.3]),room('wc','Туалет',1.25,1.4,[.15]),room('empty','Кладовая',1.1,1.1,[])],layout={'corr':layout(0,0),'bath':layout(6,0),'wc':layout(6,3),'empty':layout(10,6)},links=[],doorLinks=[])
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM'))
 c=b.new_context(viewport={'width':393,'height':852},has_touch=True,is_mobile=True,service_workers='block')
 def route(r):
  path=urlparse(r.request.url).path
  if path in ['/sotka/gate.js','/sotka/hub.js']: r.fulfill(body='',content_type='application/javascript');return
  if not path.startswith('/sotka/'): r.abort();return
  f=(repo / path.removeprefix('/sotka/'))
  if path.endswith('/zamer/index.html'): f=html
  if f.is_file(): r.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
  else:r.abort()
 c.route('**/*',route)
 page=c.new_page();page.set_default_timeout(7000)
 errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 page.goto('http://localhost:8765/sotka/zamer/index.html')
 page.evaluate("""p=>{DoorLink.ensureUids(p);WallThickness.ensureUids(p);DB.projects=[p];R.view='project';R.pid=p.id;R.rid=null;R.tab='plan';render()}""",p)
 assert not errors,errors
 coords=lambda:page.evaluate("JSON.stringify(P().layout)")
 measured=lambda:page.evaluate("JSON.stringify(P().rooms.map(x=>[x.walls,x.ops,x.points]))")

 group=lambda k,w,h,o,g,**kw:dict(type=k,wall=1,w=w,h=h,offset=o,grp=g,blk=1,**kw)
 kitchen=room('k','Кухня',4,2,[])
 lod=room('l','Лоджия',4,2,[])
 kitchen['ops']=[group('window',1.2,1.3,.8,'ka',sill=.8),group('door',.9,2.1,2.0,'ka')]
 lod['ops']=[group('window',1.2,1.3,2,'lb',sill=.8),group('door',.9,2.1,1.1,'lb')]
 p=dict(id='balcony-test',name='Синтетический тест',v='s',rooms=[kitchen,lod],layout={'k':dict(layout(0,0),status='confirmed'),'l':dict(layout(0,-2.2),rot=180)},links=[],doorLinks=[])
 def seed(obj):
  page.evaluate("""p=>{DoorLink.ensureUids(p);WallThickness.ensureUids(p);DB.projects=[p];R.view='project';R.pid=p.id;R.rid=null;R.tab='plan';UI.aptChoice=null;writeDB();render()}""",obj)
 def click():page.locator('[data-a=autoassemble]').click()
 seed(p);before=measured();click()
 assert page.locator('[data-assembly-mark="ok"]').count()==1
 assert page.evaluate("aptCurrentChoice(P()).moved.join(',')")== 'l'
 assert page.evaluate("P().layout.k.status==='confirmed' && P().layout.k.y===0 && !aptHasOverlap(P())")
 assert measured()==before
 page.locator('[data-a=confirmPlan]').click()
 assert page.evaluate("P().links[0].type==='balcony' && aptExplicitLinks(P()).length===1")
 assert measured()==before
 # Same two endpoints but conflicting height: placement only, confirmation blocked even after reload.
 p['rooms'][1]['ops'][1]['h']=.7
 seed(p);before=measured();click()
 assert page.locator('[data-assembly-mark="check"]').count()==1
 assert 'высота отличается на 1400 мм' in page.locator('[aria-label="Результат сборки"]').inner_text()
 page.reload()
 page.evaluate("R.view='project';R.pid='balcony-test';R.rid=null;R.tab='plan';render()")
 page.locator('[data-a=confirmPlan]').click()
 assert 'сверьте размеры балконных проёмов' in page.locator('#toast').inner_text()
 assert measured()==before
 # Fixed balcony must not move.
 p['layout']['l']['status']='confirmed'
 seed(p);start=coords();click()
 assert coords()==start
 assert not errors,errors
 print('PASS: grouped balcony, protected anchor, draft dimensions and reload gate, fixed room unchanged')
 b.close()
