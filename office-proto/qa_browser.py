"""Synthetic QA only. Downloads reopened independently using python-docx/openpyxl."""
import base64, io, json, os, pathlib, subprocess, tempfile, time, urllib.request, urllib.error, zipfile, struct, zlib
from collections import Counter
from datetime import datetime
from docx import Document
from docx.shared import Inches
from docx.oxml import OxmlElement
from openpyxl import Workbook,load_workbook
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
BASE='http://127.0.0.1:8791'
def chunk(t,d):return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
PNG=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',1,1,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b'\x00\xff\x00\x00'))+chunk(b'IEND',b'')
def req(route,body,origin=True):
    h={'Content-Type':'application/json'}
    if origin:h['Origin']=BASE
    r=urllib.request.Request(BASE+'/api/'+route,data=json.dumps(body).encode(),headers=h)
    try:
        with urllib.request.urlopen(r,timeout=5) as a:return a.status,json.load(a)
    except urllib.error.HTTPError as e:return e.code,json.load(e)
def fixtures(p):
    p.mkdir(exist_ok=True)
    d=Document();d.add_heading('Введение.',1);d.add_paragraph('Исходный текст: 000123, 0 и 12,50; A & B < C.');d.add_paragraph('Таблица 1 — Пример.')
    tb=d.add_table(rows=2,cols=2);tb.cell(0,0).text='Артикул';tb.cell(0,1).text='Количество';tb.cell(1,0).text='0001';tb.cell(1,1).text='17'
    d.add_paragraph('Список литературы');d.add_paragraph('1. Иванов И. И. Условный источник. 2026. [демо]');d.add_paragraph('');d.add_paragraph('')
    d.save(p/'article.docx')
    complex=Document();complex.add_heading('Раздел 1.',1);complex.add_paragraph('Содержимое и 01234.')
    complex.add_picture(io.BytesIO(PNG),width=Inches(.3))
    para=complex.add_paragraph();m=OxmlElement('m:oMath');r=OxmlElement('m:r');t=OxmlElement('m:t');t.text='x+2';r.append(t);m.append(r);para._p.append(m)
    complex.add_paragraph('После формулы 15.5');complex.save(p/'media.docx')
    (p/'bad.docx').write_bytes(b'not docx')
    def xlsx(path,rows,hidden=False,extra=False):
        w=Workbook();s=w.active;s.title='Данные';[s.append(r) for r in rows]
        if hidden:
            h=w.create_sheet('Скрыто');h.append(['Артикул','Количество']);h.append(['S',1]);h.sheet_state='hidden'
        if extra:
            h=w.create_sheet('Еще');h.append(['Количество','Артикул','Комментарий']);h.append([8,'0008','второй лист'])
        w.save(path)
    (p/'dir1').mkdir();(p/'dir2').mkdir()
    xlsx(p/'dir1'/'одинаковый.xlsx',[['Артикул','Количество','Комментарий'],['0001',0,'=не формула' if False else 'текст'],['0002',11,'пример'],[None,None,None],['0003',-2,'']])
    xlsx(p/'dir2'/'одинаковый.xlsx',[['Комментарий','Количество','Артикул'],['другой',22,'0002'],['нет',33,'0004']])
    xlsx(p/'multi.xlsx',[['Артикул','Количество','Комментарий'],['0007',7,'лист 1']],extra=True)
    xlsx(p/'incompatible.xlsx',[['Артикул','Количество','Другая колонка'],['0200',1,'x']])
    xlsx(p/'formula.xlsx',[['Артикул','Количество','Комментарий'],['F','=1+2','формула']])
    xlsx(p/'hidden.xlsx',[['Артикул','Количество','Комментарий'],['H',1,'скрытый лист']],hidden=True)
    xlsx(p/'old.xlsx',[['Артикул','Количество','Комментарий'],['0001',10,'a'],['0002',20,'b'],['0003',0,'c']])
    xlsx(p/'new.xlsx',[['Комментарий','Артикул','Количество'],['b','0002',25],['d','0004',0],['c','0003',0]])
    xlsx(p/'dupe.xlsx',[['Артикул','Количество','Комментарий'],['0001',3,'x'],['0001',4,'y']])
    xlsx(p/'blankkey.xlsx',[['Артикул','Количество','Комментарий'],[None,3,'x']])
    xlsx(p/'date.xlsx',[['Артикул','Дата'],['009',datetime(2026,1,2)],['010',datetime(2026,2,3)]])
    xlsx(p/'date2.xlsx',[['Дата','Артикул'],[datetime(2026,3,4),'011']])
    (p/'1.csv').write_text('Артикул;Количество;Комментарий\n0009;0;"строка; с разделителем"\n0010;=2+3;"две\nстроки"\n',encoding='utf-8')
    (p/'2.csv').write_text('Комментарий;Артикул;Количество\n"""кавычки""";0011;00\n',encoding='utf-8')
    (p/'broken.csv').write_text('Артикул;Количество;Комментарий\n008;2;"не закрыто',encoding='utf-8')
    (p/'fake.xlsx').write_bytes(b'bad xlsx')
    for i in range(10):xlsx(p/f'pack{i}.xlsx',[['Артикул','Количество','Комментарий'],[f'00{i:02}',i,'пакет']])
    def pdf(path,multi=1,scan=False,rot=False):
        c=canvas.Canvas(str(path),pagesize=(595,842))
        for page in range(multi):
            if scan:c.drawImage(ImageReader(io.BytesIO(PNG)),100,500,width=100,height=100)
            else:
                if rot:c.rotate(90)
                for r,vals in enumerate([['Article','Qty','Price'],[f'00{page+1:02}','0','12.5'],[f'00{page+2:02}','17','25.00']]):
                    for x,t in zip([50,230,410],vals):c.drawString(x,770-r*35,t)
            c.showPage()
        c.save()
    pdf(p/'table.pdf',2);pdf(p/'scan.pdf',scan=True);pdf(p/'rot.pdf',rot=True)
    return p
def save(page,folder):
    with page.expect_download(timeout=10000) as event:page.locator('#download').click()
    obj=event.value;target=folder/obj.suggested_filename;obj.save_as(target);assert target.stat().st_size>0;return target
def check_prepared(page,kind,paths):
    page.locator(f'[data-kind="{kind}"]').click()
    page.locator('#files').set_input_files([str(x) for x in paths])
    page.locator('#run').click()
    page.wait_for_function("document.querySelector('#status').textContent.startsWith('Результат подготовлен') || document.querySelector('#status').textContent.startsWith('Остановлено:')",timeout=45000)
    val=page.locator('#status').inner_text()
    assert val.startswith('Результат подготовлен'),val
    assert page.locator('#reviewPanel').is_visible() and page.locator('#download').is_disabled() and page.locator('#pay').is_disabled()
def confirm(page):
    page.locator('#reviewed').check();page.locator('#pay').click();page.locator('#resultPanel').wait_for(state='visible',timeout=10000)
    assert 'Реальных списаний 0' in page.locator('#receipt').inner_text()
def run(page,kind,paths,folder):
    check_prepared(page,kind,paths);confirm(page);return save(page,folder)
def refuse(page,kind,paths,expected=None):
    page.locator(f'[data-kind="{kind}"]').click();page.locator('#files').set_input_files([str(x) for x in paths]);page.locator('#run').click()
    page.wait_for_function("document.querySelector('#status').textContent.startsWith('Остановлено:') || document.querySelector('#status').textContent.startsWith('Результат подготовлен')",timeout=45000)
    msg=page.locator('#status').inner_text()
    assert msg.startswith('Остановлено:'),msg
    if expected:assert expected in msg,msg
    assert page.locator('#reviewPanel').is_hidden() and page.locator('#resultPanel').is_hidden() and page.locator('#download').is_disabled()
def doc_content(p):
    d=Document(p)
    return ([x.text for x in d.paragraphs],[[[c.text for c in r.cells] for r in t.rows] for t in d.tables])
def vals(p,s):
    return list(load_workbook(p,data_only=False)[s].values)
def main():
    server=subprocess.Popen(['node',str(ROOT/'office-proto/server.mjs')],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    try:
        for i in range(40):
            try:
                urllib.request.urlopen(BASE,timeout=1).close();break
            except Exception:time.sleep(.25)
        else:raise RuntimeError('QA server not ready')
        h='a'*64;j='b'*64
        valid={'kind':'word','inputHash':h,'outputHash':j,'price':299,'reviewed':True}
        assert req('prepare',valid,False)[0]==403
        assert req('prepare',{**valid,'price':0})[0]==400
        assert req('prepare',{**valid,'reviewed':False})[0]==400
        code,o=req('prepare',valid);assert code==201 and o['mode']=='TEST_ONLY'
        payload={**valid,'id':o['id'],'secret':o['secret']}
        assert req('pay',{**payload,'outputHash':'c'*64})[0]==409
        assert req('pay',{**payload,'secret':'f'*48})[0]==404
        code,result=req('pay',payload);assert code==200 and result['state']=='paid'
        assert req('pay',payload)[1]['receipt']==result['receipt']
        _,o2=req('prepare',valid);assert req('cancel',{'id':o2['id'],'secret':o2['secret']})[0]==200
        assert req('pay',{**valid,'id':o2['id'],'secret':o2['secret']})[0]==409
        print('PASS mock checkout: origin, price, preview, hash, wrong token, replays, cancellation')
        with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
            p=fixtures(pathlib.Path(tmp)/'data');folder=pathlib.Path(tmp)/'downloads';folder.mkdir()
            browser=pw.chromium.launch(channel='chrome',headless=True,args=['--no-sandbox'])
            for mobile in [False,True]:
                context=browser.new_context(viewport={'width':390 if mobile else 1366,'height':844 if mobile else 900},is_mobile=mobile,has_touch=mobile,accept_downloads=True)
                page=context.new_page();errors=[];external=[]
                page.on('pageerror',lambda e:errors.append(str(e)))
                page.on('request',lambda r:external.append(r.url) if not r.url.startswith(BASE) and not r.url.startswith('blob:') else None)
                page.goto(BASE)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
                for src in ['article.docx','media.docx']:
                    out=run(page,'word',[p/src],folder)
                    assert doc_content(p/src)==doc_content(out),(src,'text or table changed')
                    with zipfile.ZipFile(p/src) as a,zipfile.ZipFile(out) as b:
                        for n in a.namelist():
                            if n.startswith('word/media/') or n.startswith('word/numbering') or n.startswith('word/_rels/'):assert a.read(n)==b.read(n),n
                    assert abs(Document(out).sections[0].left_margin.mm-20)<.1
                # repeat the same original after another case, and change profile
                page.locator('[data-kind=word]').click();page.locator('#profile').select_option('gost732');page.locator('#files').set_input_files(str(p/'article.docx'));page.locator('#run').click()
                page.wait_for_function("document.querySelector('#status').textContent.startsWith('Результат подготовлен') || document.querySelector('#status').textContent.startsWith('Остановлено:')",timeout=45000)
                assert page.locator('#reviewPanel').is_visible(),page.locator('#status').inner_text()
                confirm(page);out=save(page,folder);assert doc_content(out)==doc_content(p/'article.docx');assert abs(Document(out).sections[0].left_margin.mm-30)<.1
                refuse(page,'word',[p/'bad.docx'])
                print('PASS Word 3 real DOCX runs, text/table/math/media preserved, profiles and corrupt refusal',mobile)
                out=run(page,'merge',[p/'dir1'/'одинаковый.xlsx',p/'dir2'/'одинаковый.xlsx',p/'multi.xlsx'],folder);rows=vals(out,'Свод')
                assert rows[0][:3]==('Артикул','Количество','Комментарий')
                assert [(r[0],r[1]) for r in rows[1:]]==[('0001',0),('0002',11),('0003',-2),('0002',22),('0004',33),('0007',7),('0008',8)],rows
                assert len({r[3] for r in rows[1:]})==4
                out=run(page,'merge',[p/'1.csv',p/'2.csv'],folder);rows=vals(out,'Свод');assert [r[:3] for r in rows[1:]]==[('0009','0','строка; с разделителем'),('0010','=2+3','две\nстроки'),('0011','00','"кавычки"')],rows
                assert load_workbook(out)['Свод']['B3'].data_type=='s'
                out=run(page,'merge',[p/'date.xlsx',p/'date2.xlsx'],folder);assert [r[1] for r in vals(out,'Свод')[1:]]==[datetime(2026,1,2),datetime(2026,2,3),datetime(2026,3,4)]
                out=run(page,'merge',[p/f'pack{i}.xlsx' for i in range(10)],folder);rows=vals(out,'Свод');assert len(rows)==11 and sum(r[1] for r in rows[1:])==45
                for bad,reason in [('incompatible.xlsx','Колонки'),('formula.xlsx','Формула'),('hidden.xlsx','Скрытый'),('broken.csv','кавычки'),('fake.xlsx',None)]:refuse(page,'merge',[p/'old.xlsx',p/bad],reason)
                print('PASS merge: repeated file names, reordered columns, 2 sheets, blank rows, duplicates, CSV zero/text/multiline, dates, 10-file pack and 5 refusals',mobile)
                out=run(page,'reconcile',[p/'old.xlsx',p/'new.xlsx'],folder)
                counts=dict(vals(out,'Контроль')[1:]);assert counts=={'Добавлено':1,'Удалено':1,'Изменено':1,'Совпадает':1},counts
                dif=vals(out,'Расхождения');assert any(r[:5]==('0002','Изменено','Количество',20,25) for r in dif)
                refuse(page,'reconcile',[p/'old.xlsx',p/'dupe.xlsx'],'Дублирующийся')
                refuse(page,'reconcile',[p/'old.xlsx',p/'blankkey.xlsx'],'Пустой ключ')
                print('PASS reconciliation exact keys, new/removed/changed/same, duplicate and blank-key rejection',mobile)
                out=run(page,'pdf',[p/'table.pdf'],folder)
                assert vals(out,'Стр 1')==[('Article','Qty','Price'),('0001','0','12.5'),('0002','17','25.00')]
                assert vals(out,'Стр 2')[1]==('0002','0','12.5')
                refuse(page,'pdf',[p/'scan.pdf'])
                refuse(page,'pdf',[p/'rot.pdf'])
                print('PASS PDF real multipage extraction exact, scanned/rotated refusal',mobile)
                check_prepared(page,'word',[p/'article.docx']);confirm(page);page.locator('#files').set_input_files(str(p/'media.docx'))
                assert page.locator('#resultPanel').is_hidden() and page.locator('#download').is_disabled()
                page.locator('#run').click();page.wait_for_function("document.querySelector('#status').textContent.startsWith('Результат подготовлен')",timeout=45000)
                assert page.locator('#download').is_disabled();confirm(page);out=save(page,folder);assert doc_content(out)==doc_content(p/'media.docx')
                assert not external,external;assert not errors,errors;assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
                print('PASS stale-result protection, no external requests, no pageerrors, layout',mobile)
                context.close()
            browser.close()
        print('ALL QA GROUPS PASS, desktop + mobile; synthetic fixtures only')
    finally:
        server.terminate()
        try:server.wait(5)
        except subprocess.TimeoutExpired:server.kill()
        print(server.stdout.read().decode(errors='replace')[-1000:])
if __name__=='__main__':main()
