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
 base=dict(id='test-apt',name='Коридор и санузел — синтетический тест',v='s',rooms=[room('corr','Коридор',5,1.3,[.45,3.55]),room('bath','Санузел',1.45,2,[.3]),room('bed','Спальня',1.2,2,[])],layout={'corr':dict(layout(0,0),status='confirmed'),'bath':dict(layout(6,0),status='confirmed'),'bed':dict(layout(4.65,-2),status='confirmed')},links=[],doorLinks=[])
 def seed(obj):
  page.evaluate("""p=>{DoorLink.ensureUids(p);WallThickness.ensureUids(p);DB.projects=[p];R.view='project';R.pid=p.id;R.rid=null;R.tab='plan';UI.aptChoice=null;render()}""",obj)
 def fixed():
  return page.evaluate("JSON.stringify([P().layout.corr,P().layout.bed])")
 seed(base)
 original=coords(); dimensions=measured(); anchors=fixed()
 auto=page.locator('[data-a=autoassemble]')
 auto.click()
 assert coords()==original
 page.locator('[data-a=selectRoom][data-id=bath]').click()
 page.locator('[data-a=aptunlock]').click()
 assert fixed()==anchors and measured()==dimensions
 assert page.evaluate("P().layout.bath.status==='draft' && P().layout.bath.x===6 && P().layout.bath.y===0")
 assert auto.inner_text()=='Собрать квартиру'
 auto.click()
 assert fixed()==anchors and measured()==dimensions
 assert page.evaluate("Math.abs(P().layout.bath.x-3.20)<.001")
 assert page.evaluate("UI.aptChoice.choices.length>=2&&aptCurrentChoice(P()).straight>=1900&&aptCurrentChoice(P()).assumed.every(l=>l.gap===0)")
 assert page.evaluate("P().links.length===0")
 auto.click()
 assert page.evaluate("Math.abs(P().layout.bath.x-.10)<.001")
 assert fixed()==anchors and measured()==dimensions
 print('PASS: selected-only unlock preserves geometry, one button prefers parallel bedroom wall, alternative cycles without moving fixed rooms',flush=True)
 auto.click()
 page.locator('[data-a=confirmPlan]').click()
 assert page.evaluate("P().links.length===1 && P().links[0].gap===0 && P().layout.bath.status==='confirmed'")
 assert fixed()==anchors and measured()==dimensions
 print('PASS: confirmed choice preserves a zero display gap without storing a measured thickness',flush=True)
 # A room without any doors can still block both inferred and explicit placements.
 blocker=room('bed','Спальня',5.7,2.4,[])
 base['rooms'][2]=blocker
 base['layout']['bed']=dict(layout(-.2,-2.5),status='confirmed')
 base['layout']['bath']['status']='draft'
 seed(base)
 original=coords(); dimensions=measured(); anchors=fixed()
 auto.click()
 assert coords()==original and measured()==dimensions and fixed()==anchors
 assert 'без наложений' in page.locator('#toast').inner_text()
 el=page.locator('#apt-links')
 el.locator('[data-f=lk-roomA]').select_option('corr')
 el.locator('[data-f=lk-itemA]').select_option('1')
 el.locator('[data-f=lk-roomB]').select_option('bath')
 el.locator('[data-a=lkadd]').click()
 assert coords()==original and measured()==dimensions and fixed()==anchors
 assert page.evaluate("P().links.length===0")
 print('PASS: no collision-free alternative leaves every room and links unchanged, even for an explicit door pair',flush=True)
 assert not errors,errors
 b.close()
