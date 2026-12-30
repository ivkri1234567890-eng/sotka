import hashlib,pathlib,re,threading,tempfile
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from reportlab.pdfgen import canvas
from PIL import Image
from openpyxl import load_workbook
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path.cwd();PIN='synthetic-test-only';HASH=hashlib.sha256(PIN.encode()).hexdigest()
class Handler(SimpleHTTPRequestHandler):
 def do_GET(self):
  if self.path.split('?')[0]=='/sotka/pomoshnik/':
   text=(ROOT/'pomoshnik/index.html').read_text();text,n=re.subn(r"const want='[0-9a-f]{64}'",f"const want='{HASH}'",text);assert n==1
   b=text.encode();self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b);return
  self.path=self.path.replace('/sotka/','/',1);return super().do_GET()
 def log_message(self,*args):pass
def upload(p,f):
 p.locator('#pxFile').set_input_files(str(f));p.locator('#pxRun').click();p.locator('#pxResult').wait_for(state='visible',timeout=30000)
def get(p):return p.locator('#pxTable textarea').first.input_value()
with tempfile.TemporaryDirectory() as tmp:
 d=pathlib.Path(tmp);pdf=d/'table.pdf';c=canvas.Canvas(str(pdf));c.drawString(70,760,'SOURCE');c.save()
 hybrid=d/'hybrid.pdf';im=d/'scan.png';Image.new('RGB',(200,100),'white').save(im);c=canvas.Canvas(str(hybrid));c.drawString(70,760,'TITLE');c.drawImage(str(im),80,200);c.save()
 serv=ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=serv.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{serv.server_port}/sotka/pomoshnik/'
 with sync_playwright() as pw:
  b=pw.chromium.launch(channel='chrome',headless=True,args=['--no-sandbox'])
  for tag,w,h in [('desktop',1280,900),('mobile',390,844)]:
   ctx=b.new_context(viewport={'width':w,'height':h},is_mobile=tag=='mobile',has_touch=tag=='mobile',accept_downloads=True);p=ctx.new_page()
   errors=[];p.on('pageerror',lambda e:errors.append(str(e)));ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith('http://127.0.0.1:') else r.abort())
   p.goto(url,wait_until='load');p.locator('#pw').fill(PIN);p.locator('#gateForm button').click();p.locator('#app').wait_for(state='visible');p.locator('#pxTab').click()
   upload(p,pdf);assert get(p)=='SOURCE';p.locator('#pxTable textarea').first.fill('MANUAL 0007');p.get_by_text('Настроить столбцы',exact=True).click()
   p.locator('#pxApply').click();assert get(p)=='MANUAL 0007','same boundaries reset user data'
   dialogs=[]
   def cancel(d):dialogs.append(d.message);d.dismiss()
   p.once('dialog',cancel);p.locator('#pxCuts').fill('50');p.locator('#pxApply').click()
   assert len(dialogs)==1 and 'ручные правки' in dialogs[0] and get(p)=='MANUAL 0007' and p.locator('#pxCuts').input_value()==''
   with p.expect_download() as dl:p.locator('#pxSave').click()
   dl.value.save_as(d/(tag+'.xlsx'));assert load_workbook(d/(tag+'.xlsx'))['Стр 1']['A1'].value=='MANUAL 0007'
   p.once('dialog',lambda d:d.accept());p.locator('#pxCuts').fill('50');p.locator('#pxApply').click();assert get(p)=='SOURCE' and p.locator('#pxTable textarea').count()==2
   upload(p,hybrid);assert p.locator('#pxHybrid').is_visible();p.locator('#pxTable textarea').first.fill('CORRECTED TITLE')
   p.once('dialog',cancel);p.locator('#pxHybridOCR').click();assert len(dialogs)==2 and get(p)=='CORRECTED TITLE' and p.locator('#pxMode').input_value()=='auto'
   assert p.locator('#pxSave').is_disabled();p.locator('#pxHybridAccept').check()
   with p.expect_download() as dl:p.locator('#pxSave').click()
   dl.value.save_as(d/(tag+'-hybrid.xlsx'));assert load_workbook(d/(tag+'-hybrid.xlsx'))['Стр 1']['A1'].value=='CORRECTED TITLE'
   assert not errors,errors
   print(tag,'PASS: same bounds, cancel/accept regrid, real XLSX preserves edit, cancel hybrid OCR',flush=True);ctx.close()
  b.close()
