from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import mimetypes,os,tempfile
D=Path(__file__).parent
repo=D.parents[1]
html=repo/'zamer/index.html'
def room(rid,name,w,d,doorOffsets):
 return dict(id=rid,name=name,h=2.7,walls=[dict(len=n,t=t) for n,t in [(w,0),(d,90),(w,90),(d,90)]],closed=True,ops=[dict(type='door',wall=1,w=.8,h=2.05,offset=o,uid=rid+str(i)) for i,o in enumerate(doorOffsets)],points=[dict(type='socket',wall=2,offset=.45,height=.2,id=rid+'p')],fin={})
def layout(x,y): return dict(x=x,y=y,rot=0,status='draft')
p=dict(id='test-apt',name='Объект 11 – тест',v='s',rooms=[room('corr','Коридор',5,1.3,[.45,3.55]),room('bath','Ванная',1.45,2,[.3]),room('wc','Туалет',1.25,1.4,[.15]),room('empty','Кладовая',1.1,1.1,[])],layout={'corr':layout(0,0),'bath':layout(6,0),'wc':layout(6,3),'empty':layout(10,6)},links=[],doorLinks=[])
with tempfile.TemporaryDirectory() as output,sync_playwright() as pw:
 out=Path(output)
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
 page.goto("http://localhost:8765/sotka/zamer/index.html")
 page.on('dialog',lambda dialog:dialog.accept())
 page.evaluate("""p=>{p.rooms.forEach(r=>r.ops=[]);p.links=[{type:'wall',a:{room:'corr',i:1},b:{room:'bath',i:3}}];p.layout={corr:{x:10,y:15,rot:90,status:'confirmed'},bath:{x:18,y:15,rot:90,status:'confirmed'}};for(let i=0;i<8;i++){const r={...p.rooms[2],id:'extra'+i,name:'Extra '+i};p.rooms.push(r);p.layout[r.id]={x:30+i*3,y:18,rot:0,status:'confirmed'}};DB.projects=[p];R.view='project';R.pid=p.id;R.rid=null;R.tab='docs';render()}""",p)
 before=page.evaluate("JSON.stringify(P().layout)")
 assert page.evaluate("""()=>{const p=P(),g=ProDocs.floorModels(p)[0],r=g.entries[0];return JSON.stringify(r.G([0,0]))===JSON.stringify(roomGlobal(p,r.r)([0,0])) && JSON.stringify(r.G([4,0]))===JSON.stringify(roomGlobal(p,r.r)([4,0]))}""")
 assert page.evaluate("""()=>{const pages=ProDocs.proPages(P()),o=pages.find(x=>x.meta.kind==='overall'),title=o.items.find(x=>x.s==='Условные обозначения');return title.y>40+6*12&&!o.items.some(x=>x.s?.includes('(расч.)'))&&pages.slice(2).some(x=>x.items.some(i=>i.s?.includes('(расч.)')))}""")
 for mode in ('pdf','dxf'):
  with page.expect_download() as downloaded:
   page.locator('[data-a=docs][data-m='+mode+']').click()
  downloaded.value.save_as(out/('check.'+mode))
 assert page.evaluate("JSON.stringify(P().layout)")==before
 assert errors==[],errors
 assert (out/'check.pdf').read_bytes().startswith(b'%PDF')
 assert 'EOF' in (out/'check.dxf').read_text(encoding='utf-8')
 print('Browser: PDF/DXF buttons downloaded files; confirmed transformed room positions preserved; overall/room diagonal scope and legend-table spacing verified.')
