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

 # Different measured face sizes remain separate and no longer require a warning.
 p['rooms'][1]['ops'][1]['w']=.95
 p['rooms'][1]['ops'][1]['offset']=1.05
 p['rooms'][1]['ops'][1]['h']=1.95
 # Keep the second window next to the door on its original side.
 p['rooms'][1]['ops'][0]['offset']=2.0
 seed(p);before=measured();click()
 assert page.locator('[data-assembly-mark="ok"]').count()==1
 assert page.locator('[data-apt-reveal]').count()==1
 assert not page.evaluate("layoutReport(P()).some(x=>x.kind==='width')")
 page.reload()
 page.evaluate("R.view='project';R.pid='balcony-test';R.rid=null;R.tab='plan';render()")
 assert page.locator('[data-apt-reveal]').count()==1
 page.locator('[data-a=confirmPlan]').click()
 assert page.evaluate("P().links.some(l=>l.type==='balcony') && P().layout.l.status==='confirmed'")
 assert measured()==before
 # Different frame/edge openings, with a measured wall gap and unequal jambs.
 a=room('a','Комната',4,3,[])
 z=room('b','Коридор',4,3,[])
 a['ops']=[dict(type='door',wall=1,w=.8,h=2.1,offset=1,passage=True)]
 z['ops']=[dict(type='door',wall=1,w=.9,h=2.0,offset=2.18,passage=True)]
 p=dict(id='reveal-test',name='Синтетический тест',v='s',rooms=[a,z],layout={'a':dict(layout(0,0),status='confirmed'),'b':dict(layout(0,-3.12),rot=180)},links=[dict(id='pair',type='door',a=dict(room='a',kind='door',i=0),b=dict(room='b',kind='door',i=0),gap=120,status='draft')],doorLinks=[])
 seed(p)
 page.evaluate("WallThickness.write(P().rooms[0],0,{mm:120,src:'measured'});render()")
 before=measured()
 assert page.locator('[data-apt-reveal]').count()==1
 v=page.evaluate("aptOpeningTransition(P(),P().links[0])")
 assert v['w1']==800 and v['w2']==900 and v['left']!= -v['right'],v
 assert v['right']-v['left']==100,v
 details=page.evaluate("""(()=>{const g=ProDocs.floorModels(P())[0];const item=g.common[0]?.openings[0];return {n:g.common.length,transition:item?.transition,warnings:g.commonWarnings}})()""")
 assert details['n']==1 and details['transition'] and not details['warnings'],details
 assert measured()==before
 page.locator('[data-a=confirmPlan]').click()
 assert page.evaluate("P().layout.b.status==='confirmed'")
 assert measured()==before
 # A far-apart pair remains a real error; it is not mislabelled as a reveal.
 page.evaluate("P().layout.b.x+=1;P().layout.b.status='draft';UI.aptChoice=null;render()")
 assert page.locator('[data-apt-reveal]').count()==0
 assert page.evaluate("layoutReport(P()).some(x=>x.kind==='pos')")
 assert not errors,errors
 print('PASS: automatic two-sided reveals, asymmetric edges, confirmed link and reload, actual position error retained')
 b.close()
