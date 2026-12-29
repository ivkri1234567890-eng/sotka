"""Synthetic browser regression: act text is local, system share never opens."""
import hashlib,mimetypes,re
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2]
testhash=hashlib.sha256(b'123456').hexdigest()
base='http://localhost:8765/sotka/'
def route(r):
 path=urlparse(r.request.url).path
 if not path.startswith('/sotka/'):r.abort();return
 rel=path.removeprefix('/sotka/');rel+='index.html' if rel.endswith('/') else ''
 if rel=='hub.js':r.fulfill(body='',content_type='application/javascript');return
 f=root/rel
 if not f.is_file():r.abort();return
 body=f.read_bytes()
 if rel=='gate.js':body=re.sub(rb"H='[a-f0-9]{64}'",b"H='"+testhash.encode()+b"'",body)
 r.fulfill(body=body,content_type=mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
with sync_playwright() as pw:
 browser=pw.chromium.launch(channel='chrome')
 for name,width,height,mobile in [('desktop',1280,900,False),('mobile',390,844,True)]:
  c=browser.new_context(viewport={'width':width,'height':height},is_mobile=mobile,has_touch=mobile,accept_downloads=True,service_workers='block',permissions=['clipboard-read','clipboard-write'])
  c.route('**/*',route)
  c.add_init_script(f"if(location.hostname==='localhost'){{localStorage.setItem('pr:auth','true');sessionStorage.setItem('sotka-gate','{testhash}');window.shareCalls=0;Object.defineProperty(navigator,'share',{{value:()=>{{window.shareCalls++;throw Error('system share must not open')}},configurable:true}})}}")
  p=c.new_page();p.set_default_timeout(12000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)));p.goto(base+'priemka/')
  p.locator('[data-a=newobj]').click();p.locator('[data-o=addr]').fill('Synthetic address');p.locator('[data-o=addr]').press('Tab')
  p.locator('[data-a=room][data-id=flat]').click();check=p.locator('.check').first
  check.locator('[data-v=def]').click();note='Тест: трещина <script> & 2 мм';check.locator('textarea').fill(note);check.locator('textarea').press('Tab')
  p.locator('header [data-a=back]').click();p.locator('header [data-a=act]').click()
  before=p.evaluate("localStorage.getItem('pr:db')");expected=p.evaluate('actText(cur())');assert note in expected
  assert p.locator('#actTextPanel').is_hidden()
  p.locator('[data-a=sharetxt]').click();assert p.locator('#actTextPanel').is_visible();assert p.locator('#actTextValue').input_value()==expected;assert p.locator('#actTextValue').get_attribute('readonly') is not None
  assert p.evaluate('window.shareCalls')==0;assert p.locator('[data-a=sharetxt]').get_attribute('aria-expanded')=='true';assert p.evaluate('document.activeElement.id')=='actTextHeading'
  p.locator('[data-a=copyact]').click();p.wait_for_function("document.querySelector('#actTextStatus').textContent.includes('скопирован')");assert p.evaluate('navigator.clipboard.readText()')==expected
  with p.expect_download() as dl:p.locator('[data-a=downloadact]').click()
  assert dl.value.suggested_filename=='Акт осмотра.txt';assert Path(dl.value.path()).read_text(encoding='utf-8')==expected
  p.emulate_media(media='print');assert p.locator('#actTextPanel').is_hidden();assert p.locator('.act').is_visible();p.emulate_media(media='screen')
  p.locator('[data-a=closeacttext]').click();assert p.locator('#actTextPanel').is_hidden();assert p.locator('[data-a=sharetxt]').get_attribute('aria-expanded')=='false'
  p.locator('[data-a=sharetxt]').click()
  p.evaluate("()=>{Object.defineProperty(navigator.clipboard,'writeText',{value:()=>Promise.reject(Error('denied')),configurable:true});document.execCommand=()=>false}")
  p.locator('[data-a=copyact]').click();p.wait_for_function("document.querySelector('#actTextStatus').textContent.includes('выделен')")
  assert p.evaluate("(()=>{const t=document.querySelector('#actTextValue');return t.selectionStart===0&&t.selectionEnd===t.value.length})()")
  assert p.evaluate('window.shareCalls')==0 and p.evaluate("localStorage.getItem('pr:db')")==before and not errors,errors
  assert p.evaluate("document.querySelector('#actTextPanel').getBoundingClientRect().right<=innerWidth+1")
  print('PASS',name,'local preview, real Cyrillic clipboard, TXT exact, print hidden, close/reopen, denied clipboard manual selection, no share or data changes',flush=True)
  c.close()
 browser.close()
