import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import json,mimetypes,sys
D=Path(__file__).parent
repo=Path(sys.argv[1]) if len(sys.argv)>1 else D.parents[1]
html=Path(sys.argv[2]) if len(sys.argv)>2 else repo/'zamer'/'index.html'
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
 before=coords(); dimensions=measured()
 count=page.evaluate("aptAssemblyChoices(P()).length")
 assert count>=2,count
 page.locator('[data-a=autoassemble]').click(); plan1=coords()
 assert plan1!=before and measured()==dimensions
 assert page.evaluate("P().layout.empty.x===10&&P().layout.empty.y===6&&P().links.length===0")
 page.locator('[data-a=autoassemble]').click();plan2=coords()
 assert plan1!=plan2 and measured()==dimensions
 assert page.evaluate("P().layout.empty.x===10&&P().layout.empty.y===6")
 print('PASS: ambiguous same-sized corridor doors cycle through distinct layouts without moving unlinked room or changing measured dimensions', flush=True)
 prior=page.evaluate("JSON.stringify(P().layout.empty)")
 page.evaluate("Object.assign(P().layout.empty,{x:1,y:.1,rot:0});render()")
 page.locator('[data-a=confirmPlan]').click()
 assert 'перекрываются' in page.locator('#toast').text_content()
 assert page.evaluate("P().links.length===0&&P().layout.empty.status==='draft'")
 page.evaluate("(saved)=>{P().layout.empty=JSON.parse(saved);render()}",prior)
 page.locator('[data-a=confirmPlan]').click()
 assert page.evaluate("P().links.length===2&&P().links.every(l=>l.status==='confirmed')")
 assert measured()==dimensions
 page.reload()
 page.evaluate("R.view='project';R.pid='test-apt';R.rid=null;R.tab='plan';render()")
 assert page.evaluate("P().links.length===2&&aptExplicitLinks(P()).length===2")
 print('PASS: overlap blocks approval; accepted suggestions survive reload as door links',flush=True)
 page.evaluate("p=>{DoorLink.ensureUids(p);WallThickness.ensureUids(p);DB.projects=[p];UI.aptChoice=null;render()}",p)
 dimensions=measured()
 page.locator('[data-a=lkroomA][data-id=corr]').click()
 page.locator('[data-a=lkroomB][data-id=bath]').click()
 assert page.locator('[data-a=lkadd]').is_disabled()
 first=page.locator('[data-a=lkitemA]').all_text_contents()
 assert 'Д1' in first[0] and 'Д2' in first[1] and 'стена 1' in first[0]
 page.locator('[data-a=lkitemA][data-i="1"]').click()
 page.locator('[data-a=lkitemB][data-i="0"]').click()
 page.locator('[data-a=lkadd]').click()
 assert page.evaluate("P().links.length===1 && P().links[0].a.i===1") and measured()==dimensions
 assert page.evaluate("linkSummary(P(),P().links[0]).includes('стыкуются')")
 print('PASS: both door choices are explicit, uniquely labeled, and link immediately moves receiving room only as layout data', flush=True)
 page.locator('[data-a=selectRoom][data-id=wc]').click()
 page.locator('#apt').scroll_into_view_if_needed()
 before=coords()
 h=page.locator('#apt g[data-room=wc] circle[r="12"]').bounding_box()
 page.mouse.move(h['x']+h['width']/2,h['y']+h['height']/2);page.mouse.down();page.mouse.move(h['x']+h['width']/2+38,h['y']+h['height']/2+21,steps=6);page.mouse.up()
 assert coords()!=before and measured()==dimensions
 assert page.locator('#apt [data-ed]').count()==0
 before=coords()
 page.locator('[data-a=aptnudge][data-x="1"]').click()
 assert coords()!=before and measured()==dimensions
 print('PASS: small-room handle + nudge position the room; plan has no editable door/outlet targets',flush=True)
 x=page.locator('[data-f="layout.x"]')
 x.fill('1350');x.dispatch_event('change')
 assert page.evaluate('P().layout.wc.x')==1.35
 angle=page.locator('[data-f="layout.rot"]')
 angle.fill('90');angle.dispatch_event('change')
 assert page.evaluate('P().layout.wc.rot')==90 and measured()==dimensions
 print('PASS: layout coordinates accept millimetres, angle remains degrees',flush=True)

 page.evaluate("P().links=[];P().doorLinks=[];P().rooms.forEach(r=>r.ops=[]);UI.aptChoice=null;render()")
 before=coords()
 page.locator('[data-a=autoassemble]').click()
 assert coords()==before
 assert not errors,errors
 print('PASS: no usable doors leaves positions untouched')
 b.close()
