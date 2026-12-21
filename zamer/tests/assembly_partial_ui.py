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
 # An unrelated old overlap does not prevent a tested explicit door move.
 p['layout']['corr']['status']='confirmed'
 p['rooms'].append(room('old-conflict','Старое пересечение',1.1,1.1,[]))
 p['layout']['old-conflict']=layout(10,6)
 p['links']=[dict(id='safe',type='door',a=dict(room='corr',kind='door',i=0),
                  b=dict(room='bath',kind='door',i=0),gap=0,status='draft')]
 page.evaluate("""p=>{DoorLink.ensureUids(p);WallThickness.ensureUids(p);DB.projects=[p];writeDB();UI.aptChoice=null;render()}""",p)
 before=measured()
 before_layout=page.evaluate("JSON.stringify([P().layout.corr,P().layout.wc,P().layout.empty,P().layout['old-conflict']])")
 page.locator('[data-a=autoassemble]').click()
 assert 'Собрано частично' in page.locator('body').inner_text()
 assert page.evaluate("aptPoseLinkFits(P(),aptExplicitLinks(P())[0],new Map(P().rooms.map(r=>[r.id,r])))")
 assert measured()==before
 assert page.evaluate("JSON.stringify([P().layout.corr,P().layout.wc,P().layout.empty,P().layout['old-conflict']])")==before_layout
 new_pose=page.evaluate("JSON.stringify(P().layout.bath)")
 page.locator('[data-a=confirmPlan]').click()
 assert 'не подтверждён' in page.locator('#toast').inner_text()
 page.reload()
 page.evaluate("R.view='project';R.pid='test-apt';R.rid=null;R.tab='plan';render()")
 assert page.evaluate("JSON.stringify(P().layout.bath)")==new_pose
 assert page.evaluate("P().layout.bath.status==='draft'")
 assert measured()==before
 assert not errors,errors
 print('PASS: partial safe room move saves and reloads, leaves locked/unrelated rooms and measured data unchanged; old overlap still blocks full confirmation.')
 b.close()
