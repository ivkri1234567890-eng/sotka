import json, mimetypes, base64, tempfile
import fitz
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
 for name,w,h,mobile in [('mobile',390,844,True),('desktop',1280,900,False)]:
  c=browser.new_context(viewport={'width':w,'height':h},is_mobile=mobile,has_touch=mobile,service_workers='block',accept_downloads=True)
  c.route('**/*',route);c.add_init_script("if(location.origin==='http://localhost:8765')localStorage.setItem('pr:auth','true')")
  p=c.new_page();p.set_default_timeout(12000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)));p.goto('http://localhost:8765/sotka/priemka/')
  p.locator('[data-a=newobj]').click();p.locator('[data-o=addr]').fill('Synthetic inspection');p.locator('[data-o=addr]').press('Tab');p.locator('[data-a=addroom][data-t=living]').click();p.locator('[data-r=a]').fill('4');p.locator('[data-r=a]').press('Tab');p.locator('[data-r=b]').fill('3');p.locator('[data-r=b]').press('Tab')
  assert p.evaluate('roomArea(roomById(cur(),S.room))')==12
  print('PASS',name,'new object and room 12m2 through UI',flush=True)
  row=lambda id:p.locator('.check[data-key$="|'+id+'"]')
  row('w-crack').locator('[data-v=def]').click();row('w-crack').locator('textarea').fill('Synthetic crack');row('w-crack').locator('textarea').press('Tab')
  img=p.evaluate("()=>{const cv=document.createElement('canvas');cv.width=3;cv.height=3;cv.getContext('2d').fillRect(0,0,3,3);return cv.toDataURL('image/png').split(',')[1]}")
  with p.expect_file_chooser() as picker:row('w-crack').locator('[data-a=addgal]').click()
  picker.value.set_files(dict(name='synthetic.png',mimeType='image/png',buffer=base64.b64decode(img)))
  p.locator('.modal [data-t=cancel]').click();row('w-crack').locator('img[data-ph]').wait_for();p.wait_for_function("document.querySelector('.check img[data-ph]')?.naturalWidth>0")
  before=p.evaluate('JSON.stringify(DB)');p.once('dialog',lambda d:d.dismiss());p.locator('[data-a=allok]').click();assert p.evaluate('JSON.stringify(DB)')==before
  accepted=[]
  def accept(d):accepted.append(d.message);d.accept()
  p.once('dialog',accept);p.locator('[data-a=allok]').click();assert accepted
  assert p.evaluate("(()=>{const o=cur(),i=o.items[S.room];return i['w-crack'].st==='def'&&i['w-crack'].note==='Synthetic crack'&&i['w-crack'].photos.length===1&&i['o-surf'].st==='ok'&&!i['w-vert']?.st&&!i['e-sock']?.st&&!i['x-moist-w']?.st})()")
  assert p.locator('[data-a=allok]').count()==0
  p.locator('[data-a=nextcheck]').click();assert p.evaluate("document.activeElement?.dataset.key?.endsWith('|w-vert')")
  print('PASS',name,'photo evidence, cancelled bulk unchanged, explicit visual-only bulk, next pending',flush=True)
  p.locator('header [data-a=back]').click();p.locator('header [data-a=act]').click();p.locator('[data-coverage]').wait_for();assert 'Synthetic crack' in p.locator('.act').inner_text();assert 'Без отметки' in p.locator('[data-coverage]').inner_text();p.wait_for_function("document.querySelector('.act img[data-ph]')?.naturalWidth>0")
  p.evaluate("window.print=()=>window.qaPrinted=true");p.locator('header [data-a=print]').click();p.wait_for_function('window.qaPrinted===true')
  with tempfile.TemporaryDirectory() as tmp:
   pdf=Path(tmp)/'act.pdf';p.pdf(path=pdf,format='A4');assert pdf.read_bytes().startswith(b'%PDF-') and pdf.stat().st_size>10000
   with fitz.open(pdf) as doc:
    txt=' '.join(page.get_text() for page in doc);assert 'Synthetic crack' in txt and 'Без отметки' in txt;assert any(page.get_images() for page in doc)
  p.evaluate("Object.defineProperty(navigator,'share',{value:undefined,configurable:true})")
  with p.expect_download() as dl:p.locator('[data-a=sharetxt]').click()
  txt=Path(dl.value.path()).read_text(encoding='utf-8');assert 'Synthetic crack' in txt and 'Без отметки' in txt
  print('PASS',name,'print button + real generated PDF and downloaded TXT with incomplete scope, photo appendix',flush=True)
  saved=p.evaluate("localStorage.getItem('pr:db')");p.reload();p.locator('[data-a=open]').click();p.locator('[data-a=room]').nth(1).click();assert p.evaluate("localStorage.getItem('pr:db')")==saved;assert row('w-crack').locator('textarea').input_value()=='Synthetic crack';p.wait_for_function("document.querySelector('.check img[data-ph]')?.naturalWidth>0")
  p.locator('header [data-a=back]').click();p.locator('header [data-a=home]').click();p.locator('[data-a=settings]').click();
  with p.expect_download() as dl:p.locator('[data-a=backup]').click()
  backup=json.loads(Path(dl.value.path()).read_text(encoding='utf-8'));assert len(backup['db']['list'])==1 and len(backup['photos'])==1
  assert not errors,errors
  print('PASS',name,'reload preserved exact DB/defect/photo; backup file contains actual photo',flush=True)
  p.locator('header [data-a=home]').click();p.locator('[data-a=open]').click();before=p.evaluate('JSON.stringify(DB)');p.once('dialog',lambda d:d.dismiss());p.locator('[data-a=preset][data-p="2"]').click();assert p.evaluate('JSON.stringify(DB)')==before
  p.once('dialog',lambda d:d.accept());p.locator('[data-a=preset][data-p="2"]').click();assert p.evaluate("cur().rooms.map(r=>r.type)")==['living','living','kitchen','hall','bath'];assert p.evaluate("JSON.stringify(cur().rooms[0])")==json.dumps(backup['db']['list'][0]['rooms'][0],ensure_ascii=False,separators=(',',':'))
  assert p.evaluate("JSON.stringify(cur().items)")==json.dumps(backup['db']['list'][0]['items'],ensure_ascii=False,separators=(',',':'))
  before=p.evaluate('JSON.stringify(DB)');p.locator('[data-a=preset][data-p="2"]').click();assert p.evaluate('JSON.stringify(DB)')==before
  p.locator('[data-a=room]').nth(1).click();row('w-vert').locator('summary').click();assert 'миллиметрах' in row('w-vert').locator('details').inner_text();row('e-sock').locator('summary').click();assert 'Не открывайте щит' in row('e-sock').locator('details').inner_text();assert p.locator('.check').count()==p.locator('.check details').count()
  assert p.evaluate("(()=>{let n=0;for(const f of Object.keys(FINISH))for(const t of Object.keys(ROOM_TYPES)){const o={...cur(),finish:f},r={type:t};for(const item of [...checklist(o,r),...checklist(o,null)]){const g=checkGuide(item);if(!g.tool||!g.how||!g.photo)return false;n++}}return n>200})()")
  print('PASS',name,'preset cancel/merge/idempotency preserves room data and photos; specific safe guides for every checklist type',flush=True);c.close()
 browser.close()
