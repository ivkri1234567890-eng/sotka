import base64, hashlib, io, os, pathlib, re, subprocess, threading, tempfile, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from openpyxl import load_workbook
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path.cwd()
TEST_PIN='synthetic-test-only'
HASH=hashlib.sha256(TEST_PIN.encode()).hexdigest()
# Only substitute the gate hash on a loopback test server, never in repo.
class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split('?')[0]=='/sotka/pomoshnik/':
            content=(ROOT/'pomoshnik/index.html').read_text()
            content,n=re.subn(r"const want='[0-9a-f]{64}'", f"const want='{HASH}'",content)
            assert n==1
            b=content.encode();self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b);return
        self.path=self.path.replace('/sotka/','/',1)
        return super().do_GET()
    def log_message(self,*args): pass
pdfmetrics.registerFont(TTFont('DS','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
def sample(path, mixed=False):
    c=canvas.Canvas(str(path),pagesize=(595,842));c.setFont('DS',12)
    def row(y,*vals):
        for x,v in zip([40,245,440],vals):
            if v:c.drawString(x,y,v)
    row(795,'Артикул','Количество','Цена')
    row(770,'00123','2','1 250,50')
    row(745,'Болт М8','12','19,50')
    row(720,'=2+3','','10')
    c.showPage()
    c.setFont('DS',12)
    if mixed:c.rect(30,250,500,500);c.showPage()
    else:
        row(795,'Код','Наименование','Сумма')
        row(770,'00007','Гайка','25,5')
        c.showPage()
    c.save()
def empty(path):
    c=canvas.Canvas(str(path),pagesize=(595,842));c.rect(20,20,500,700);c.showPage();c.save()
def run(page,path,mixed,empty_pdf,tag,d):
    errs=[];page.on('pageerror',lambda e:errs.append(str(e)))
    external=[];page.route('**/*',lambda route:route.continue_() if route.request.url.startswith('http://127.0.0.1:') else (external.append(route.request.url),route.abort()))
    page.goto(URL,wait_until='load');page.locator('#pw').fill(TEST_PIN);page.locator('#gateForm button').click();page.locator('#app').wait_for(state='visible')
    page.locator('#pxTab').click();assert page.locator('#pxView').is_visible();page.locator('#pxMode').select_option('text')
    page.locator('#pxFile').set_input_files(str(path));page.locator('#pxRun').click()
    page.locator('#pxResult').wait_for(state='visible',timeout=30000)
    print(tag, page.locator('#pxStatus').inner_text(),page.locator('#pxPageInfo').inner_text(),page.locator('#pxCuts').input_value(),flush=True)
    assert page.locator('#pxTable textarea').count()==12
    vals=page.locator('#pxTable textarea').evaluate_all('(es)=>es.map(e=>e.value)')
    assert vals==['Артикул','Количество','Цена','00123','2','1 250,50','Болт М8','12','19,50','=2+3','','10'],vals
    if page.locator('#pxSave').is_disabled():
        print('Flagged pages',page.locator('#pxHybridPages').inner_text(),flush=True)
        print('OP QA',page.evaluate("""async bytes=>{const data=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0));let t=pdfjsLib.getDocument({data,isEvalSupported:false,disableFontFace:true,useSystemFonts:true,disableAutoFetch:true});try{let doc=await t.promise;let page=await doc.getPage(1);let ops=await page.getOperatorList();return {keys:Object.keys(pdfjsLib.OPS||{}).filter(k=>/^paint/.test(k)),funcType:typeof ops.funcArray,func:ops.funcArray,matched:ops.funcArray.filter(op=>Object.entries(pdfjsLib.OPS).some(([k,v])=>/^paint(?:Image|InlineImage|Jpeg)/.test(k)&&v===op))}}catch(e){return {error:e.message,name:e.name}}finally{await t.destroy()}}""",base64.b64encode(path.read_bytes()).decode()),flush=True)
    assert page.locator('#pxSave').is_enabled()
    page.get_by_label('Строка 3, столбец C',exact=True).fill('20,50')
    page.locator('#pxPage').select_option('1');assert page.locator('#pxTable textarea').count()==6
    page.locator('#pxPage').select_option('0');assert page.get_by_label('Строка 3, столбец C',exact=True).input_value()=='20,50'
    with page.expect_download() as dl:page.locator('#pxSave').click()
    target=d/(tag+'-text.xlsx');dl.value.save_as(target)
    w=load_workbook(target);assert w.sheetnames==['Проверка','Стр 1','Стр 2'],w.sheetnames
    s=w['Стр 1'];assert s['A2'].value=='00123' and s['C3'].value=='20,50' and s['A4'].value=='=2+3' and s['A4'].data_type=='s' and s['B4'].value is None
    assert s['B2'].value=='2' and s['B2'].data_type=='s'
    page.locator('#pxNumbers').check()
    with page.expect_download() as dl:page.locator('#pxSave').click()
    target=d/(tag+'-num.xlsx');dl.value.save_as(target);w=load_workbook(target);s=w['Стр 1']
    assert s['A2'].value=='00123' and s['C3'].value==20.5 and s['B2'].value==2 and s['A4'].data_type=='s'
    page.get_by_text('Настроить столбцы',exact=True).click();page.locator('#pxCuts').fill('40; 20');page.locator('#pxApply').click()
    assert 'возрастать' in page.locator('#pxStatus').inner_text()
    assert page.get_by_label('Строка 3, столбец C',exact=True).input_value()=='20,50'
    page.locator('#pxCuts').fill('28; 65');page.locator('#pxApply').click()
    assert page.get_by_label('Строка 3, столбец C',exact=True).input_value()=='19,50'
    page.locator('#pxFile').set_input_files(str(mixed));assert page.locator('#pxResult').is_hidden()
    page.locator('#pxRun').click();page.locator('#pxResult').wait_for(state='visible')
    assert page.locator('#pxSave').is_disabled() and page.locator('#pxConfirm').is_visible()
    page.locator('#pxAccept').check()
    with page.expect_download() as dl:page.locator('#pxSave').click()
    target=d/(tag+'-mixed.xlsx');dl.value.save_as(target);w=load_workbook(target)
    assert 'OCR не выполнен' in w['Проверка']['D3'].value
    page.locator('#pxFile').set_input_files(str(empty_pdf));page.locator('#pxRun').click();page.locator('#pxResult').wait_for(state='visible')
    assert page.locator('#pxSave').is_disabled() and 'Текст не извлечён' in page.locator('#pxStatus').inner_text()
    # Existing feature remains navigable and unchanged.
    page.locator('#diffTab').click();assert page.locator('#diffView').is_visible()
    page.locator('#fmtTab').click();assert page.locator('#fmtView').is_visible()
    page.locator('#pxTab').click();assert page.locator('#pxView').is_visible()
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2'), 'page overflow'
    assert not errs,errs
    # No novel outgoing request during conversion, existing initial CDN fetches were blocked.
    assert all('cdn.jsdelivr.net' in u for u in external),external
    print(tag,'PASS real PDF picker, XLSX downloads, literal types, manual columns, mixed and image-only, old tabs, no overflow',flush=True)
with tempfile.TemporaryDirectory() as tmp:
    d=pathlib.Path(tmp);p=d/'прайс.pdf';m=d/'mixed.pdf';e=d/'scan.pdf';sample(p);sample(m,True);empty(e)
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler);URL=f'http://127.0.0.1:{server.server_port}/sotka/pomoshnik/'
    threading.Thread(target=server.serve_forever,daemon=True).start()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--no-sandbox'])
        for tag,w,h in [('desktop',1280,900),('mobile',390,844)]:
            ctx=browser.new_context(viewport={'width':w,'height':h},accept_downloads=True,is_mobile=tag=='mobile',has_touch=tag=='mobile')
            run(ctx.new_page(),p,m,e,tag,d);ctx.close()
        browser.close()
