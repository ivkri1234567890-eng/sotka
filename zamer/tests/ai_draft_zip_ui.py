from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import json,mimetypes,os,sys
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
  if path.endswith('/zamer/pro-docs.js'): f=html.parent/'pro-docs.js'
  if f.is_file(): r.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
  else:r.abort()
 c.route('**/*',route)
 page=c.new_page();page.set_default_timeout(7000)
 errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
 import zipfile
 page.goto('http://localhost:8765/sotka/zamer/index.html')
 fixtures=[p]+([json.loads(Path(sys.argv[1]).read_text())['projects'][0]] if len(sys.argv)>1 else [])
 for proj in fixtures:
  canary='ZZ_PRIVATE_CANARY_75'
  orig=json.dumps(proj)
  proj['name']=proj['client']=proj['address']=proj['comment']=canary
  proj['rooms'][0]['name']=proj['rooms'][0]['comment']=canary
  proj['rooms'][0]['photos']=[canary]
  proj['rooms'][0]['ops'][0]['comment']=canary
  proj['rooms'][0]['ops'][0]['windowSurvey']={'frameW':.8,'comment':canary}
  page.evaluate("""p=>{DB.projects=[p];R.view='project';R.pid=p.id;R.rid=null;R.tab='info';render()}""",proj)
  before=page.evaluate("JSON.stringify(P())")
  with page.expect_download() as downloaded: page.get_by_role('button',name='Выгрузить черновик для ИИ').click()
  d=downloaded.value
  assert d.suggested_filename=='Zamer_AI_Draft.zip'
  assert d.path().stat().st_size<=5*1024*1024
  with zipfile.ZipFile(d.path()) as z:
   assert set(z.namelist())=={'draft.json','README.txt'}
   raw=z.read('draft.json').decode()
   assert canary not in z.read('README.txt').decode()
  assert canary not in raw
  data=json.loads(raw)
  assert len(data['rooms'])==len(proj['rooms'])
  assert data['rooms'][0]['walls'][0]['len']==proj['rooms'][0]['walls'][0]['len']
  assert all(r['label'].startswith('Помещение ') for r in data['rooms'])
  assert not any('msg' in w for w in data['warnings'])
  assert page.evaluate("JSON.stringify(P())")==before
  assert errors==[],errors
  print('PASS rooms',len(data['rooms']),'links',len(data['links']),'warnings',len(data['warnings']),'bytes',d.path().stat().st_size)
