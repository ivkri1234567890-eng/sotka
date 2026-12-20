"""Mobile UI regression: switch every room, 5D, floors, concavity and dimensions."""
import functools, os, threading
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*_): pass
with ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(ROOT))) as srv:
 threading.Thread(target=srv.serve_forever,daemon=True).start()
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM'),args=['--enable-unsafe-swiftshader'])
  c=b.new_context(viewport={'width':393,'height':852},has_touch=True,is_mobile=True,service_workers='block')
  c.add_init_script("window.Native={load:()=>localStorage.getItem('zs:db'),save:s=>{localStorage.setItem('zs:db',s);return true}}")
  p=c.new_page();p.set_default_timeout(6000);err=[];p.on('pageerror',lambda e:err.append(str(e)))
  p.goto(f'http://127.0.0.1:{srv.server_port}/zamer/')
  p.evaluate("""async()=>{
   const T=await loadThree27(),Original=T.WebGLRenderer;
   window.renders=0;
   T.WebGLRenderer=class extends Original{
    constructor(...args){super(...args);const orig=this.render;
     this.render=(s,c)=>{orig.call(this,s,c);window.cam=c;window.renders++;}
    }
   };
   const rect=(id,name,w,d,h=2.7,floor='f1')=>({id,name,h,floor,walls:[w,d,w,d].map((len,i)=>({len,t:i?90:0})),ops:[],points:[],fin:{walls:'paint',floor:'tile',ceil:'stretch'}});
   const bath=rect('b','Ванная',1.4,1.3,1.15),wc=rect('c','Санузел',.9,1.25),corr=rect('a','Коридор',4,1.3);
   const upper=rect('upper','Комната наверху',4,4,2.7,'f2'),open=rect('open','Незамкнутая',3,2,'2','f2');open.walls.pop();
   const odd=rect('odd','П-образная',4,4,2.7,'f2');
   odd.walls=[[4,0],[4,90],[1,90],[3,90],[2,-90],[3,-90],[1,90],[4,90]].map(([len,t])=>({len,t}));
   const place=(x,y,rot=0)=>({x,y,rot,status:'confirmed'});
   const project={id:'flat',name:'Тест',kind:'house',rooms:[corr,bath,wc,upper,odd,open],v:'s',
    floors:[{id:'f1',name:'Первый этаж'},{id:'f2',name:'Второй этаж'}],
    layout:{a:place(0,0),b:place(1,2),c:place(7,4,50),upper:place(30,0),odd:place(40,0),open:place(60,0)},links:[],doorLinks:[]};
   DB.projects=[project];R={view:'project',pid:'flat',rid:null,tab:'rooms'};save();render();
   window.measured=()=>JSON.stringify([P().layout,P().links,P().rooms.map(r=>[r.walls,r.ops,r.points,r.h])]);
   window.before=window.measured();
   window.cameraIn=id=>{const r=P().rooms.find(r=>r.id===id),G=roomGlobal(P(),r),o=G([0,0]),u=G([1,0]),v=G([0,1]),d=[cam.position.x-o[0],cam.position.z-o[1]];
    return pointInside23(r,[d[0]*(u[0]-o[0])+d[1]*(u[1]-o[1]),d[0]*(v[0]-o[0])+d[1]*(v[1]-o[1])])&&cam.position.y<r.h;
   };
  }""")
  p.locator('[data-t="3d"]').click()
  p.locator('[data-a=v3view][data-v=in]').click()
  p.wait_for_function("cameraIn('a')")
  sel=p.locator('#scene-room3')
  assert sel.locator('option').all_text_contents()==['Коридор','Ванная','Санузел']
  for rid in ('b','c','a','c'):
   sel.select_option(rid)
   p.wait_for_function('id=>cameraIn(id)',arg=rid)
  p.locator('[data-a=v3mode][data-v=finished]').click()
  p.wait_for_function("UI.v3fin&&cameraIn('c')")
  assert sel.input_value()=='c'
  sel.select_option('b');p.wait_for_function("cameraIn('b')")
  p.locator('[data-a=v3mode][data-v=schedule]').click()
  assert sel.input_value()=='b'
  p.wait_for_function("!UI.v3fin&&cameraIn('b')")
  day=p.locator('[data-d5=day]')
  assert int(day.get_attribute('max'))>0
  before=p.evaluate("renders")
  day.evaluate("(e)=>{e.value=e.max;e.dispatchEvent(new Event('input',{bubbles:true}))}")
  p.wait_for_function("n=>renders>n&&cameraIn('b')",arg=before)
  assert sel.input_value()=='b'
  p.locator('#scene-floor3').select_option('f2')
  assert sel.locator('option').all_text_contents()==['Комната наверху','П-образная']
  p.wait_for_function("cameraIn('upper')")
  assert p.evaluate("()=>{const r=P().rooms.find(r=>r.id==='odd');return !pointInside23(r,roomCentroid(geo(r).contour.slice(0,-1)))}")
  sel.select_option('odd');p.wait_for_function("cameraIn('odd')")
  p.locator('[data-a=v3view][data-v=top]').click();assert sel.count()==0
  p.locator('[data-a=v3view][data-v=in]').click();p.wait_for_function("cameraIn('odd')")
  p.locator('#scene-floor3').select_option('f1');p.wait_for_function("cameraIn('b')")
  assert p.evaluate('window.before===window.measured()') and not err,err
  print('PASS: 3 rooms, low ceiling, rotated room, finished and 5D slider, floor switch, open-room exclusion, concave room, no changes to dimensions/links.')
  b.close()
