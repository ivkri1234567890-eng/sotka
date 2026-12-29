"""Synthetic offline-origin real browser backup/restore; no production login/data."""
import json, mimetypes
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[2]
def route(r):
 path=urlparse(r.request.url).path
 if path in ['/sotka/gate.js','/sotka/hub.js']:r.fulfill(body='',content_type='application/javascript');return
 if not path.startswith('/sotka/'):r.abort();return
 rel=path.removeprefix('/sotka/');rel+='index.html' if rel.endswith('/') else ''
 f=root/rel
 if f.is_file() and f.resolve().is_relative_to(root):r.fulfill(path=f,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
 else:r.abort()

with sync_playwright() as pw:
 browser=pw.chromium.launch()
 for name,width,height,mobile in [('mobile',390,844,True),('desktop',1280,900,False)]:
  c=browser.new_context(viewport={'width':width,'height':height},is_mobile=mobile,has_touch=mobile,service_workers='block')
  c.route('**/*',route);c.add_init_script("if(location.origin==='http://localhost:8765')localStorage.setItem('pr:auth','true')")
  p=c.new_page();p.set_default_timeout(12000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)));p.goto('http://localhost:8765/sotka/priemka/')
  p.locator('[data-a=newobj]').click()
  original=p.evaluate("""async()=>{const o=DB.list.at(-1),canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;let ctx=canvas.getContext('2d');ctx.fillStyle='red';ctx.fillRect(0,0,2,2);const red=canvas.toDataURL('image/png');ctx.fillStyle='blue';ctx.fillRect(0,0,2,2);const blue=canvas.toDataURL('image/png');o.addr='Synthetic original';o.items={flat:{door:{photos:['P']}}};await PH.put({id:'P',data:red});save();return {o:JSON.parse(JSON.stringify(o)),red,blue}}""")
  p.evaluate("S.view='settings';render()")
  def copy(id,photo):
   obj=json.loads(json.dumps(original['o']));obj['id']=id;obj['addr']='Synthetic '+id;obj['items']={'flat':{'door':{'photos':[photo]}}};return obj
  def upload(rows,photos):
   data=json.dumps(dict(app='priemka',v=1,db=dict(list=rows),photos=photos)).encode()
   with p.expect_file_chooser() as picker:p.locator('[data-a=restore]').click()
   picker.value.set_files(dict(name='synthetic.json',mimeType='application/json',buffer=data))
   p.wait_for_function('typeof restoreRunning!=="undefined" && !restoreRunning')
  before=p.evaluate('JSON.stringify(DB)'); ids=lambda:p.evaluate('DB.list.map(o=>o.id)'); photo=lambda key:p.evaluate('async id=>(await PH.get(id))?.data??null',key)
  upload([copy(original['o']['id'],'P')],{'P':original['blue']})
  assert p.evaluate('JSON.stringify(DB)')==before and photo('P')==original['red']
  upload([copy('B','P'),copy('C','Q')],{'P':original['blue'],'Q':original['blue']})
  assert p.evaluate('JSON.stringify(DB)')==before and photo('P')==original['red'] and photo('Q') is None
  print('PASS',name,'real IDB conflicting photo transaction leaves original and DB unchanged',flush=True)
  p.evaluate("()=>{window.qaAdd=IDBObjectStore.prototype.add;IDBObjectStore.prototype.add=function(row,...a){if(row.id==='R')throw new DOMException('synthetic quota','QuotaExceededError');return window.qaAdd.call(this,row,...a)}}")
  upload([copy('B','Q'),copy('C','R')],{'Q':original['blue'],'R':original['blue']})
  p.evaluate('()=>{IDBObjectStore.prototype.add=window.qaAdd}')
  assert p.evaluate('JSON.stringify(DB)')==before and photo('Q') is None and photo('R') is None
  print('PASS',name,'injected quota error aborts actual IDB batch',flush=True)
  p.evaluate("()=>{window.qaSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='pr:db')throw new DOMException('synthetic quota','QuotaExceededError');return window.qaSet.call(this,k,v)}}")
  upload([copy('B','Q')],{'Q':original['blue']})
  p.evaluate('()=>{Storage.prototype.setItem=window.qaSet}')
  assert p.evaluate('JSON.stringify(DB)')==before and p.evaluate("localStorage.getItem('pr:db')")==before and photo('Q')==original['blue'] and photo('P')==original['red']
  print('PASS',name,'localStorage failure preserves original, orphan photo remains for safe retry',flush=True)
  upload([copy('B','Q')],{'Q':original['blue'],'unused':original['blue']})
  assert ids()==[original['o']['id'],'B'] and photo('Q')==original['blue'] and photo('unused') is None
  p.reload();p.locator('[data-a=newobj]').wait_for();assert ids()==[original['o']['id'],'B'] and photo('P')==original['red'] and photo('Q')==original['blue']
  assert not errors,errors
  print('PASS',name,'valid import through file picker, actual storage/reload verified',flush=True);c.close()
 browser.close()
