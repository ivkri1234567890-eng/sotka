import hashlib, pathlib, re, threading, tempfile, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from reportlab.pdfgen import canvas
from PIL import Image, ImageDraw, ImageFont
from openpyxl import load_workbook
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path.cwd();PIN='synthetic-test-only';HASH=hashlib.sha256(PIN.encode()).hexdigest()
class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split('?')[0]=='/sotka/pomoshnik/':
            text=(ROOT/'pomoshnik/index.html').read_text();text,n=re.subn(r"const want='[0-9a-f]{64}'",f"const want='{HASH}'",text);assert n==1
            b=text.encode();self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b);return
        self.path=self.path.replace('/sotka/','/',1)
        return super().do_GET()
    def log_message(self,*args):pass
def fixtures(d):
    im=Image.new('RGB',(1700,1000),'white');dr=ImageDraw.Draw(im);font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',52)
    for y,row in zip([100,260,420,580],[['КОД','ШТУКИ','ЦЕНА'],['00123','2','1250'],['00007','12','1950'],['44444','1','100']]):
        for x,s in zip([75,650,1190],row):dr.text((x,y),s,fill='black',font=font)
    img=d/'scan.png';im.save(img)
    pdf=d/'hybrid.pdf';c=canvas.Canvas(str(pdf),pagesize=(595,842));c.setFont('Helvetica',18);c.drawString(26,790,'PRICE LIST');c.drawImage(str(img),0,240,width=595,height=350);c.save()
    digital=d/'digital.pdf';c=canvas.Canvas(str(digital),pagesize=(595,842));c.drawString(60,760,'EXACT TEXT');c.showPage();c.save()
    return pdf,digital
def load(page,path):
    page.locator('#pxFile').set_input_files(str(path));page.locator('#pxRun').click()
    page.locator('#pxResult').wait_for(state='visible',timeout=70000)
def save(page,target):
    with page.expect_download(timeout=20000) as dl:page.locator('#pxSave').click()
    dl.value.save_as(target);return load_workbook(target)
with tempfile.TemporaryDirectory() as tmp:
    d=pathlib.Path(tmp);pdf,digital=fixtures(d)
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler);url=f'http://127.0.0.1:{server.server_port}/sotka/pomoshnik/'
    threading.Thread(target=server.serve_forever,daemon=True).start()
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',headless=True,args=['--no-sandbox'])
        for tag,w,h in [('desktop',1280,900),('mobile',390,844)]:
            c=b.new_context(viewport={'width':w,'height':h},accept_downloads=True,is_mobile=tag=='mobile',has_touch=tag=='mobile');page=c.new_page()
            errors=[];requests=[];page.on('pageerror',lambda e:errors.append(str(e)));c.on('request',lambda r:requests.append((r.method,r.url)))
            c.route('**/*',lambda route:route.continue_() if route.request.url.startswith('http://127.0.0.1:') else route.abort())
            page.goto(url,wait_until='load');page.locator('#pw').fill(PIN);page.locator('#gateForm button').click();page.locator('#app').wait_for(state='visible');page.locator('#pxTab').click()
            load(page,digital);assert page.locator('#pxTable textarea').first.input_value()=='EXACT TEXT'
            assert page.locator('#pxHybrid').is_hidden() and page.locator('#pxSave').is_enabled()
            load(page,pdf)
            assert page.locator('#pxHybrid').is_visible() and page.locator('#pxHybridPages').inner_text()=='1'
            assert 'пропуск' in page.locator('#pxStatus').inner_text() and 'пропуск' in page.locator('#pxWarning').inner_text()
            vals=page.locator('#pxTable textarea').evaluate_all('(es)=>es.map(e=>e.value)')
            assert vals==['PRICE LIST'],vals
            assert page.locator('#pxSave').is_disabled() and not page.locator('#pxHybridAccept').is_checked()
            page.locator('#pxHybridAccept').check();assert page.locator('#pxSave').is_enabled()
            wb=save(page,d/(tag+'-text.xlsx'));assert wb['Стр 1']['A1'].value=='PRICE LIST'
            assert 'обнаружено изображение' in wb['Проверка']['D2'].value and 'пропуск' in wb['Проверка']['D2'].value
            # New upload must not inherit the acknowledgement.
            load(page,pdf);assert page.locator('#pxSave').is_disabled() and not page.locator('#pxHybridAccept').is_checked()
            page.locator('#pxHybridOCR').click();page.locator('#pxResult').wait_for(state='visible',timeout=90000)
            assert page.locator('#pxMode').input_value()=='ocr'
            assert page.locator('#pxHybrid').is_hidden() and page.locator('#pxReviewBox').is_visible()
            assert page.locator('#pxSave').is_disabled()
            vals=page.locator('#pxTable textarea').evaluate_all('(es)=>es.map(e=>e.value)')
            print(tag,'OCR cells',vals,flush=True)
            for v in ['00123','00007','44444','1250','1950','100']:
                assert v in vals,(v,vals)
            page.locator('#pxReviewed').check();wb=save(page,d/(tag+'-ocr.xlsx'))
            flattened=[cell for row in wb['Стр 1'].values for cell in row]
            assert '00123' in flattened and '00007' in flattened and '1950' in flattened
            assert 'OCR' in wb['Проверка']['D2'].value
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
            assert not errors,errors
            ocrreq=[(m,u) for m,u in requests if '/ocr-vendor/' in u]
            assert ocrreq and all(m=='GET' and u.startswith('http://127.0.0.1:') for m,u in ocrreq)
            print(tag,'PASS digital, hybrid gate, explicit text partial XLSX, reload clears gate, actual OCR and XLSX, no external OCR upload',flush=True)
            c.close()
        b.close()
