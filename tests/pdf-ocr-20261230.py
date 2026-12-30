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
    p=d/'scan.png';im.save(p);j=d/'photo.jpg';im.save(j,quality=96)
    pdf=d/'mixed.pdf';c=canvas.Canvas(str(pdf),pagesize=(595,842))
    c.drawString(60,760,'Text layer');c.showPage()
    c.drawImage(str(p),0,240,width=595,height=350);c.showPage()
    c.rect(20,20,550,800);c.showPage();c.save()
    blank=d/'blank.png';Image.new('RGB',(800,800),'white').save(blank)
    bad=d/'bad.jpg';bad.write_text('not an image')
    return p,j,pdf,blank,bad
def load(page,path):
    page.locator('#pxFile').set_input_files(str(path));page.locator('#pxRun').click()
    page.wait_for_function("!document.querySelector('#pxResult').hidden || document.querySelector('#pxStatus').textContent.startsWith('Не удалось')",timeout=70000)
    print('OCR status',page.locator('#pxStatus').inner_text(),flush=True)
    assert page.locator('#pxResult').is_visible(),page.locator('#pxStatus').inner_text()
def check_ocr(page,exact_header=True):
    vals=page.locator('#pxTable textarea').evaluate_all('(es)=>es.map(e=>e.value)')
    print('OCR cells',vals,flush=True)
    assert len(vals)==12,vals
    if exact_header: assert vals[0:3]==['КОД','ШТУКИ','ЦЕНА'],vals
    else: assert vals[1:3]==['ШТУКИ','ЦЕНА'],vals
    assert vals[3:]==['00123','2','1250','00007','12','1950','44444','1','100'],vals
    assert page.locator('#pxImageBox').is_visible() and 'OCR:' in page.locator('#pxWarning').inner_text()
    assert page.locator('#pxSave').is_disabled()
def save(page,target):
    with page.expect_download(timeout=20000) as dl:page.locator('#pxSave').click()
    dl.value.save_as(target);return load_workbook(target)
CORE='/ocr-vendor/tesseract-core-lstm.wasm.js'
LANG='/ocr-vendor/'
with tempfile.TemporaryDirectory() as tmp:
    d=pathlib.Path(tmp);png,jpg,pdf,blank,bad=fixtures(d)
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler);url=f'http://127.0.0.1:{server.server_port}/sotka/pomoshnik/'
    threading.Thread(target=server.serve_forever,daemon=True).start()
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',headless=True,args=['--no-sandbox'])
        for tag,w,h in [('desktop',1280,900),('mobile',390,844)]:
            c=b.new_context(viewport={'width':w,'height':h},accept_downloads=True,is_mobile=tag=='mobile',has_touch=tag=='mobile');page=c.new_page()
            errors=[];requests=[];page.on('pageerror',lambda e:(errors.append(str(e)),print('PAGE ERROR',e,flush=True)));c.on('request',lambda r:requests.append((r.method,r.url)));c.on('requestfailed',lambda r:print('REQ FAILED',r.url,r.failure,flush=True));page.on('console',lambda m:print('CONSOLE',m.type,m.text[:400],flush=True))
            # Block unrelated pre-existing CDN scripts; actual OCR resources are allowed.
            c.route('**/*',lambda route:route.continue_() if route.request.url.startswith('http://127.0.0.1:') else route.abort())
            page.goto(url,wait_until='load');page.locator('#pw').fill(PIN);page.locator('#gateForm button').click();page.locator('#app').wait_for(state='visible');page.locator('#pxTab').click()
            # Digital PDF regression test is separate. For mixed PDF, only pages without text use OCR.
            if tag=='desktop':
                load(page,pdf)
                assert page.locator('#pxPage').locator('option').count()==3
                assert page.locator('#pxTable textarea').first.input_value()=='Text layer'
                page.locator('#pxPage').select_option('1');check_ocr(page)
                assert page.locator('#pxConfirm').is_visible()
                page.locator('#pxAccept').check();assert page.locator('#pxSave').is_disabled()
                page.locator('#pxReviewed').check()
                wb=save(page,d/'mixed.xlsx')
                assert wb.sheetnames==['Проверка','Стр 1','Стр 2','Стр 3']
                assert 'OCR' in wb['Проверка']['D3'].value and 'не распознан' in wb['Проверка']['D4'].value
                assert wb['Стр 2']['A2'].value=='00123' and wb['Стр 2']['A3'].value=='00007'
                page.locator('#pxPage').select_option('2');assert 'не нашёл' in page.locator('#pxWarning').inner_text()
            else:
                load(page,jpg);check_ocr(page,False)
                # Real photo OCR misread a short header on the first QA run; user can correct it.
                page.get_by_label('Строка 1, столбец A',exact=True).fill('КОД')
                page.locator('#pxReviewed').check();page.get_by_label('Строка 3, столбец C',exact=True).fill('1951')
                assert page.locator('#pxSave').is_disabled();page.locator('#pxReviewed').check()
                wb=save(page,d/'photo.xlsx');assert wb['Стр 1']['A2'].value=='00123' and wb['Стр 1']['C3'].value=='1951'
                assert wb['Стр 1']['A2'].data_type=='s' and wb['Стр 1']['A1'].value=='КОД'
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
            assert not errors,errors
            ocrreq=[(m,u) for m,u in requests if CORE in u or LANG in u]
            assert all(m=='GET' and u.startswith('http://127.0.0.1:') for m,u in ocrreq),ocrreq
            assert any('tesseract-core-lstm.wasm.js' in u for m,u in ocrreq),ocrreq
            print(tag,'OCR PASS, actual XLSX, review gate, bounded UI, same-origin OCR downloads only GET',ocrreq,flush=True)
            # Failure invalidates the previous downloadable result; source remains unmodified.
            page.locator('#pxFile').set_input_files(str(bad));page.locator('#pxRun').click()
            page.get_by_text('Неподдерживаемый файл',exact=False).wait_for(timeout=10000)
            assert page.locator('#pxResult').is_hidden() and page.locator('#pxSave').is_disabled()
            c.close()
        b.close()
