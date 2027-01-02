"""Synthetic QA only. Downloads reopened independently using python-docx/openpyxl."""
import hashlib, base64, io, csv, json, os, pathlib, subprocess, tempfile, time, urllib.request, urllib.error, zipfile, struct, zlib, re, random, secrets
from collections import Counter
from datetime import datetime
from decimal import Decimal,InvalidOperation
from docx import Document
from docx.shared import Inches,RGBColor,Mm,Pt
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.text import WD_COLOR_INDEX
from docx.oxml import OxmlElement
from openpyxl import Workbook,load_workbook
from openpyxl.styles import PatternFill,Font
import xlsxwriter
from xml.etree import ElementTree as ET
from openpyxl.utils.datetime import CALENDAR_MAC_1904
from pypdf import PdfReader,PdfWriter
from pptx import Presentation
from PIL import Image,ImageDraw,ImageFont
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from playwright.sync_api import sync_playwright,expect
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
    semantic=Document();semantic.sections[0].page_width=Inches(8.5);semantic.sections[0].page_height=Inches(11)
    semantic.sections[0].header_distance=Inches(.75);semantic.sections[0].gutter=Inches(.2)
    para=semantic.add_heading('Смысловое выделение.',1);para.paragraph_format.page_break_before=True
    r=para.runs[0];r.font.color.rgb=RGBColor(255,0,0);r.font.highlight_color=WD_COLOR_INDEX.YELLOW;r.underline=True
    semantic.sections[0].header.paragraphs[0].text='Не менять колонтитул'
    semantic.add_paragraph('Число 000123.');semantic.save(p/'semantic.docx')

    # Journal-specific read-only diagnostic; synthetic structure and hidden metadata.
    def journal(path,missing=False,wrong=False):
        d=Document();section=d.sections[0]
        for prop in ['top_margin','bottom_margin','left_margin','right_margin']:setattr(section,prop,Mm(20))
        if wrong:section.left_margin=Mm(30)
        d.core_properties.author='Synthetic QA Identity'
        d.add_paragraph('УДК 81.1');d.add_paragraph('ДЕМО МАТЕРИАЛ')
        d.add_paragraph('Аннотация: '+'пример '*260)
        d.add_paragraph('Ключевые слова: один; два; три; четыре; пять')
        if not missing:d.add_paragraph('Abstract: '+'example '*260)
        d.add_paragraph('Key words: one; two; three; four; five')
        for label in ['1. Введение','2. Материалы и методы','3. Результаты','4. Заключение']:
            d.add_paragraph(label)
            para=d.add_paragraph();f=para.paragraph_format;f.alignment=WD_ALIGN_PARAGRAPH.JUSTIFY;f.first_line_indent=Mm(12.5);f.line_spacing=1.5;f.space_before=Pt(0);f.space_after=Pt(0)
            r=para.add_run('условный тестовый материал. '*250 if not missing else 'коротко');r.font.name='Times New Roman';r.font.size=Pt(14)
            if wrong:r.font.size=Pt(12)
        tb=d.add_table(rows=1,cols=1);tb.cell(0,0).text='Контроль таблицы'
        d.add_picture(io.BytesIO(PNG),width=Inches(.3))
        para=d.add_paragraph();m=OxmlElement('m:oMath');r=OxmlElement('m:r');t=OxmlElement('m:t');t.text='x+2';r.append(t);m.append(r);para._p.append(m)
        d.add_paragraph('Список литературы / References')
        d.add_paragraph('Условная библиография')
        d.save(path)
    journal(p/'journal.docx');journal(p/'journal-missing.docx',missing=True,wrong=True)

    # Scoped actual journal-body formatting: unrelated metadata, media and special cases preserved.
    for variant in (1,2):
        d=Document(p/'journal.docx');s=d.sections[0];s.left_margin=Mm(30);s.top_margin=Mm(25)
        s.header_distance=Mm(15);s.gutter=Mm(3)
        d.paragraphs[1].runs[0].font.size=Pt(18)
        for para in d.paragraphs:
            if para.text.startswith('условный тестовый материал'):
                pp=para._p.pPr
                if variant==2 and pp is not None:para._p.remove(pp)
                else:
                    para.paragraph_format.alignment=WD_ALIGN_PARAGRAPH.LEFT
                    para.paragraph_format.first_line_indent=Mm(5);para.paragraph_format.line_spacing=1
                    para.paragraph_format.space_before=Pt(6);para.paragraph_format.space_after=Pt(9)
                r=para.runs[0]
                if variant==2:
                    if r._r.rPr is not None:r._r.remove(r._r.rPr)
                r.bold=True;r.italic=True;r.font.color.rgb=RGBColor(20,40,80)
                if variant==1:r.font.name='Arial';r.font.size=Pt(11)
        # a short caption immediately before bibliography must not be treated as prose
        ref=next(x for x in d.paragraphs if x.text=='Список литературы / References')
        cap=ref.insert_paragraph_before('Рисунок 1 — Демо подпись');cap.runs[0].font.size=Pt(10)
        d.save(p/f'journal-body{variant}.docx')
    d=Document(p/'journal-body1.docx');d.paragraphs[1].insert_paragraph_before('1. Введение');d.save(p/'journal-duplicate.docx')



    # Word active content fixtures, never rendered by Word: inert test-only URLs and field codes.
    WREL='http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
    def hyper(doc,target):
        para=doc.add_paragraph('Источник: ')
        rid=doc.part.relate_to(target,WREL+'hyperlink',is_external=True)
        a=OxmlElement('w:hyperlink');a.set('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id',rid)
        r=OxmlElement('w:r');t=OxmlElement('w:t');t.text='Учебная ссылка';r.append(t);a.append(r);para._p.append(a)
    def field(para,parts):
        def marker(typ):
            r=OxmlElement('w:r');fc=OxmlElement('w:fldChar');fc.set('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}fldCharType',typ);r.append(fc);para._p.append(r)
        marker('begin')
        for part in parts:
            r=OxmlElement('w:r');f=OxmlElement('w:instrText');f.set('{http://www.w3.org/XML/1998/namespace}space','preserve');f.text=part;r.append(f);para._p.append(r)
        marker('separate');para.add_run('1');marker('end')
    d=Document();d.add_paragraph('Нейтральный готовый текст.');hyper(d,'https://example.invalid/qa-source')
    field(d.sections[0].header.paragraphs[0],[' PA','GE '])
    d.save(p/'safe-link-page.docx')
    d=Document();d.add_paragraph('Текст');d.part.relate_to('https://example.invalid/image.png',WREL+'image',is_external=True);d.save(p/'unsafe-image.docx')
    d=Document();d.add_paragraph('Текст');tag=OxmlElement('w:attachedTemplate');tag.set('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id','rIdQA');d.settings.element.append(tag);d.save(p/'template-base.docx')
    with zipfile.ZipFile(p/'template-base.docx') as a,zipfile.ZipFile(p/'unsafe-template.docx','w',zipfile.ZIP_DEFLATED) as b:
        for n in a.namelist():b.writestr(n,a.read(n))
        assert 'word/_rels/settings.xml.rels' not in a.namelist()
        b.writestr('word/_rels/settings.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdQA" Type="'+WREL+'attachedTemplate" Target="https://example.invalid/template.dotx" TargetMode="External"/></Relationships>')
    d=Document();d.add_paragraph('Текст');hyper(d,'javascript:demo');d.save(p/'unsafe-link.docx')
    d=Document();field(d.add_paragraph(),['INCLUDE','PICTURE https://example.invalid/a.png']);d.save(p/'unsafe-split-field.docx')
    d=Document();d.add_paragraph('Текст');field(d.sections[0].header.paragraphs[0],['DDE','AUTO DEMO']);d.save(p/'unsafe-header-field.docx')
    d=Document();para=d.add_paragraph('Текст');f=OxmlElement('w:fldSimple');f.set('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}instr','INCLUDETEXT https://example.invalid/dummy');para._p.append(f);d.save(p/'unsafe-simple-field.docx')
    with zipfile.ZipFile(p/'article.docx') as a,zipfile.ZipFile(p/'unsafe-dtd.docx','w',zipfile.ZIP_DEFLATED) as b:
        for n in a.namelist():
            raw=a.read(n)
            if n=='word/document.xml':
                end=raw.find(b'?>')+2;raw=raw[:end]+b'<!DOCTYPE w:document [<!ENTITY demo "demo">]>'+raw[end:]
            b.writestr(n,raw)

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
    xlsx(p/'key-format-old.xlsx',[['Артикул','Количество'],[1,5]])
    xlsx(p/'key-format-new.xlsx',[['Артикул','Количество'],[1,5]])
    wb=load_workbook(p/'key-format-old.xlsx');wb.active['A2'].number_format='0000';wb.save(p/'key-format-old.xlsx')
    xlsx(p/'blankkey.xlsx',[['Артикул','Количество','Комментарий'],[None,3,'x']])
    xlsx(p/'date.xlsx',[['Артикул','Дата'],['009',datetime(2026,1,2)],['010',datetime(2026,2,3)]])
    xlsx(p/'date2.xlsx',[['Дата','Артикул'],[datetime(2026,3,4),'011']])
    # Simple editable PowerPoint tables: multiple slides, leading zero IDs, exact punctuation, negatives and booleans.
    xlsx(p/'slides.xlsx',[['Артикул','Количество','Доля','Проверка','Примечание']]+[[f'{i:04}',i-6,12.5 if i%2 else 0, bool(i%2), 'A & B < C' if i==1 else f'Строка {i}'] for i in range(1,14)])
    xlsx(p/'slides-max.xlsx',[['Код','Данные']]+[[f'{i:04}','Тест '+str(i)] for i in range(1,25)])
    xlsx(p/'slides-long.xlsx',[['Код','Данные'],['0001','x'*33]])
    xlsx(p/'slides-too-many.xlsx',[['Код','Данные']]+[[str(i),i] for i in range(1,26)])
    w=load_workbook(p/'slides.xlsx');w.active.row_dimensions[2].hidden=True;w.save(p/'slides-hidden-row.xlsx')
    w=load_workbook(p/'slides.xlsx');w.active.column_dimensions['C'].hidden=True;w.save(p/'slides-hidden-col.xlsx')
    w=load_workbook(p/'slides.xlsx');w.active['B2'].number_format='0000';w.save(p/'slides-format.xlsx')


    # Read-only report audit: zero/FALSE are present, exact text/numeric keys differ,
    # blank physical rows keep their coordinates, and every repeated row is reported.
    xlsx(p/'audit-mixed.xlsx',[
        ['Код','Количество','Согласовано','Комментарий'],
        ['0001',0,False,'нормально'],['0001',None,True,'повтор'],
        ['   ',1,None,'нет ключа'],[None,None,None,None],
        [1,-1,False,'число'],['1',0,False,'текст'],
        ['0002',None,'  ','пусто'],['0003',1,True,'нормально']])
    for tag, rows in [
        ('ok',[['0001',0.1],['0002',0.2],['0003',-0.0001],['Итого',0.2999]]),
        ('bad',[['A',12.3456],['B',-0.3456],['Итого',11.99]]),
        ('text',[['A',12],['B','0'],['Итого',12]]),
        ('duplicate',[['Итого',2],['B',1],['Итого',3]]),
        ('nonlast',[['Итого',2],['B',1]]),
        ('missing',[['A',2],['B',1]]),
        ('blank',[['A',2],[None,None],['Итого',2]]),
        ('many',[[str(i),0.0001] for i in range(499)]+[['Итого',0.0499]])]:
        xlsx(p/('audit-total-'+tag+'.xlsx'),[['Код','Сумма']]+rows)
    xlsx(p/'audit-suggest.xlsx',[['Код','Кол-во','Цена за единицу','Сумма'],['0001',2,3,6],['0002',3,2.5,7.49],['0003','2',4,8],['0004',0,8,0],['0005',0.3333,3,1]])
    xlsx(p/'audit-ambiguous.xlsx',[['Код','Количество','Кол-во','Цена','Сумма'],['0001',1,2,3,6]])
    xlsx(p/'audit-duplicate-header.xlsx',[['Код','Количество','Цена','цена','Сумма'],['0001',1,2,3,6]])
    xlsx(p/'audit-unknown-header.xlsx',[['Код','Количество','Цена с НДС','Сумма'],['0001',1,2,3]])
    xlsx(p/'audit-clean.xlsx',[['Код','Количество','Согласовано'],['0001',0,False],['0002',2,True]])
    # Numeric and logical rule fixtures: exact decimal arithmetic, negative, overpaid,
    # unverified mixed types/missing/out-of-range and conditional true/false paths.
    headers=['Код','Количество','Цена','Сумма','Оплата','Скидка','Итого','Статус','Документ','Резерв']
    samples=[
      [2,3,6,6,1,5,'Оплачено','Чек',7],
      [0.1,0.2,0.02,0,0.01,0.01,'Ожидает',None,0.03],
      [0.1,0.2,0.03,0.04,0,0.03,'Оплачено',None,0.03],
      [0.1,0.2,0.0301,0.01,0,0.0301,'Оплачено','  ',0.0301],
      [-2,3,-6,-7,0,-6,'Ожидает',None,-6],
      [0,9,0,0,0,0,'Оплачено',False,0],
      ['2',4,8,9,0,8,'Оплачено','A',8],
      [None,4,8,8,0,8,'Ожидает',None,8],
      [True,2,2,1,1,1,42,None,3],
      [1.00001,2,2,2,0,2,'Ожидает',None,2],
      [1000000001,1,1,0,0,1,'Ожидает',None,1],
      [2,4,9,9,1,9,'Оплачено','B',8],
      [2,3,6,3,1,5,'оплачено',None,7],
    ]
    xlsx(p/'audit-rules.xlsx',[headers]+[[f'{i:04}']+v for i,v in enumerate(samples,1)])
    xlsx(p/'audit-rules-max.xlsx',[headers]+[[f'{i:04}']+samples[i%len(samples)] for i in range(500)])
    w=Workbook();s=w.active;s.title='Данные';s.append(['Код','Количество','Согласовано']);s.append(['=1+1',None,False]);s['A2'].data_type='s';s.append(['=1+1',0,False]);s['A3'].data_type='s';s.append(['+SUM(A1)',None,True]);s['A4'].data_type='s';s.append(['@test',0,None]);s['A5'].data_type='s';w.save(p/'audit-literal.xlsx')
    xlsx(p/'audit-many.xlsx',[['Код','Количество','Согласовано']]+[[f'{i:04}',None,False] for i in range(1,61)])
    xlsx(p/'dedup-mixed.xlsx',[['Код','Количество','Готово'],['001',0,False],['001',0,False],['001',2,False],[1,0,False],['1',0,False],[None,None,None],['001 ',0,False],['001',0,False],['x',1,True],['x',1,True],['x',1,1]])
    xlsx(p/'dedup-max.xlsx',[['Код','Количество']]+[[f'{i%100:04}',i%100] for i in range(500)])
    xlsx(p/'audit-oversize.xlsx',[['Код','Количество','Согласовано']]+[[f'{i:04}',1,False] for i in range(1,502)])
    w=load_workbook(p/'audit-clean.xlsx');w.active['A2'].number_format='0000';w.active['A2']=123;w.save(p/'audit-formatted-key.xlsx')

    # Synthetic UPD-like forms. Only three ordinary text addresses are authorized.
    (p/'batch').mkdir()
    def form(path,i=0,master=False,missing=False,formula_edit=False,multi=False):
        w=Workbook();s=w.active;s.title='Форма';s.merge_cells('A1:B1');s['A1']='Синтетический документ'
        for r,label in [(2,'VIN'),(3,'Номер'),(4,'Сумма'),(5,'Подписант'),(6,'Должность'),(7,'Примечание'),(8,'Формула')]:s.cell(r,1,label)
        s['B2']=f'XTEST000000{i:06}';s['B3']=f'{i:06}';s['B4']=10000+i
        s['B5']='Тестов Аркадий Примерович' if master else '=SUM(B4)' if formula_edit else 'Старый подписант'
        if not missing:s['B6']='Уполномоченное лицо' if master else 'Другая должность'
        s['B7']='Без изменения' if master or i%2==0 else 'Старое примечание'
        s['B8']='=B4*2';s['B5'].fill=PatternFill('solid',fgColor='FFF0AA');s['B6'].font=Font(bold=True)
        if missing:del s['B6']
        if multi:w.create_sheet('Ещё')['A1']='Дополнительный лист'
        w.save(path)
    def shared_form(path,i=0,master=False):
        with xlsxwriter.Workbook(path) as w:
            s=w.add_worksheet('Форма')
            fmt=w.add_format({'bg_color':'#FFF0AA'});bold=w.add_format({'bold':True})
            s.merge_range('A1:B1','Синтетический документ')
            for r,label in [(2,'VIN'),(3,'Номер'),(4,'Сумма'),(5,'Подписант'),(6,'Должность'),(7,'Примечание'),(8,'Формула')]:s.write(f'A{r}',label)
            s.write_string('B2',f'XTEST000000{i:06}');s.write_string('B3',f'{i:06}');s.write_number('B4',10000+i)
            s.write_string('B5','Тестов Аркадий Примерович' if master else 'Старый подписант',fmt)
            s.write_string('B6','Уполномоченное лицо' if master else 'Другая должность',bold)
            s.write_string('B7','Без изменения');s.write_formula('B8','=B4*2',None,(10000+i)*2)
    form(p/'reference.xlsx',master=True)
    shared_form(p/'shared-reference.xlsx',master=True)
    shared_form(p/'shared-target1.xlsx',100);shared_form(p/'shared-target2.xlsx',101)
    for i in range(1,25):
        d=p/'batch'/f'{i:02}';d.mkdir();form(d/'одинаковый.xlsx',i)
    form(p/'missing-cell.xlsx',25,missing=True);form(p/'formula-edit.xlsx',26,formula_edit=True);form(p/'multi-form.xlsx',27,multi=True)

    # A legitimate ZIP with data descriptors, independently generated by a non-seekable writer.
    class Sink(io.BytesIO):
        def seekable(self):return False
        def seek(self,*args):raise io.UnsupportedOperation('seek')
    def descriptor_copy(src,dest):
        sink=Sink()
        with zipfile.ZipFile(src) as z,zipfile.ZipFile(sink,'w',zipfile.ZIP_DEFLATED) as out:
            for n in z.namelist():out.writestr(n,z.read(n))
        dest.write_bytes(sink.getvalue())
    descriptor_copy(p/'article.docx',p/'descriptor.docx');descriptor_copy(p/'old.xlsx',p/'descriptor.xlsx')
    # Deliberately deceitful but harmless small fixture: real 2 MB deflate output, both headers claim 16 bytes.
    # No harmful payload, no huge allocation, and every malformed case must fail before JSZip parsing.
    def forge_size(src,dest):
        extra='qa-guard.bin'
        buf=io.BytesIO()
        with zipfile.ZipFile(src) as a,zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as b:
            for n in a.namelist():b.writestr(n,a.read(n))
            b.writestr(extra,b'Z'*2_000_000)
        raw=bytearray(buf.getvalue())
        with zipfile.ZipFile(io.BytesIO(raw)) as z:off=z.getinfo(extra).header_offset
        struct.pack_into('<I',raw,off+22,16)
        e=raw.rfind(b'PK\x05\x06');i=struct.unpack_from('<I',raw,e+16)[0]
        while i<e:
            n,x,c=struct.unpack_from('<HHH',raw,i+28)
            if raw[i+46:i+46+n]==extra.encode():
                struct.pack_into('<I',raw,i+24,16);break
            i+=46+n+x+c
        else:raise AssertionError('missing central fixture')
        dest.write_bytes(raw)
    forge_size(p/'article.docx',p/'lie.docx');forge_size(p/'old.xlsx',p/'lie.xlsx')
    forge_size(p/'reference.xlsx',p/'lie-form.xlsx')
    # Local names and method, descriptor CRC and overlapping offset mismatch.
    raw=bytearray((p/'old.xlsx').read_bytes());raw[30]^=1;(p/'local-name.xlsx').write_bytes(raw)
    raw=bytearray((p/'old.xlsx').read_bytes());struct.pack_into('<H',raw,8,0);(p/'local-method.xlsx').write_bytes(raw)
    raw=bytearray((p/'descriptor.xlsx').read_bytes())
    # Use first entry's actual compressed size from the independent reader.
    with zipfile.ZipFile(io.BytesIO(raw)) as z:info=z.infolist()[0]
    off=info.header_offset;n,x=struct.unpack_from('<HH',raw,off+26);stop=off+30+n+x+info.compress_size
    assert raw[stop:stop+4]==b'PK\x07\x08';raw[stop+4]^=1;(p/'bad-descriptor.xlsx').write_bytes(raw)

    # Two distinct Excel date systems; a 1904 serial must not silently become a 1900 date.
    w=Workbook();w.epoch=CALENDAR_MAC_1904;s=w.active;s.append(['Артикул','Дата']);s.append(['012',datetime(2026,4,5)]);w.save(p/'date1904.xlsx')
    # Wrong declared dimension: nonempty cells outside !ref must never be discarded.
    xlsx(p/'narrow-source.xlsx',[['Артикул','Количество','Комментарий'],['N1',1,'inside'],['N2',2,'outside']])
    with zipfile.ZipFile(p/'narrow-source.xlsx') as a,zipfile.ZipFile(p/'narrow.xlsx','w',zipfile.ZIP_DEFLATED) as b:
        for n in a.namelist():
            d=a.read(n)
            if n=='xl/worksheets/sheet1.xml':d=d.replace(b'<dimension ref="A1:C3"',b'<dimension ref="A1:C2"')
            b.writestr(n,d)
    # Corrupt only the stored checksum for a worksheet, not the content itself.
    raw=bytearray((p/'old.xlsx').read_bytes());i=raw.find(b'PK\x01\x02')
    while i>=0:
        n,x,c=struct.unpack_from('<HHH',raw,i+28)
        if raw[i+46:i+46+n]==b'xl/worksheets/sheet1.xml':
            raw[i+16]^=0xff;break
        i=i+46+n+x+c
        if raw[i:i+4]!=b'PK\x01\x02':raise AssertionError('fixture central directory')
    assert i>=0;(p/'badcrc.xlsx').write_bytes(raw)
    (p/'oversize.csv').write_text('Артикул;Количество;Комментарий\nABC;0;'+('x'*32768),encoding='utf-8')
    (p/'control.csv').write_text('Артикул;Количество;Комментарий\nABC;0;bad\x01text',encoding='utf-8')
    # Reproducible but distinct workbooks; vary columns, row orders, types, dates, zeros and special text.
    expected={}
    for seed in (17,901):
        rng=random.Random(seed);d=p/f'stress{seed}';d.mkdir();allrows=[]
        for f in range(10):
            w=Workbook();s=w.active;s.title=f'Лист {f+1}'
            keys=['Артикул','Количество','Комментарий','Активен','Дата']
            order=list(range(5))
            if f:rng.shuffle(order)
            s.append([keys[j] for j in order])
            for n in range(200):
                vals=[f'{n:05}',rng.choice([0,-5,1.25,12345]),rng.choice(['текст','A&B <C>', 'число 001', 'строка\n2',None]),bool(rng.getrandbits(1)),datetime(2026,1+n%12,1+n%27)]
                s.append([vals[j] for j in order]);allrows.append(tuple(vals))
                if n%49==0:s.append([None]*5)
            if f%2:s.auto_filter.ref=s.dimensions;s.row_dimensions[3].hidden=True
            w.save(d/f'пакет{f:02}.xlsx')
        expected[seed]=allrows
    (p/'stress.json').write_text(json.dumps(expected,default=str,ensure_ascii=False),encoding='utf-8')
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

    # Real front-on photographic table and two-page scanned PDF (no text layer).
    gold_ocr=[['Артикул','Qty','Price'],['0001','0','125'],['0002','17','250'],['0042','9','380']]
    im=Image.new('RGB',(1600,640),'white');draw=ImageDraw.Draw(im)
    font=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',52)
    for i,row in enumerate(gold_ocr):
        for j,v in enumerate(row):draw.text((95+j*500,65+i*140),v,font=font,fill='black')
    im.save(p/'ocr-photo.jpg',quality=97,subsampling=0);im.save(p/'ocr-table.png')
    c=canvas.Canvas(str(p/'ocr-scan.pdf'),pagesize=(800,320))
    for _ in range(2):
        c.drawImage(str(p/'ocr-table.png'),0,0,width=800,height=320);c.showPage()
    c.save()
    (p/'ocr-truth.json').write_text(json.dumps(gold_ocr,ensure_ascii=False),encoding='utf-8')
    Image.new('RGB',(400,200),'white').save(p/'ocr-blank.png')
    # Corrupt dimensions before any image decode.
    b=bytearray((p/'ocr-table.png').read_bytes());b[16:20]=struct.pack('>I',1000000);(p/'ocr-oversize.png').write_bytes(b)

    c=canvas.Canvas(str(p/'wrap.pdf'),pagesize=(595,842))
    for y,vals in [(770,['Article','Qty','Price']),(735,['Model A','1','100']),(718,['blue color','','']),(700,['Model B','2','200'])]:
        for x,t in zip([50,230,410],vals):c.drawString(x,y,t)
    c.showPage();c.save()

    # Separate PDF files with deliberately different pages, dimensions, graphics and one rotation.
    def paged(path,prefix,count):
        c=canvas.Canvas(str(path),pagesize=(595,842))
        for i in range(count):
            if i==1:c.setPageSize((420,595));c.setPageRotation(90)
            else:c.setPageSize((595,842));c.setPageRotation(0)
            c.drawString(55,250,prefix+str(i+1))
            c.setFillColorRGB(.15+i*.2,.2,.3);c.rect(70,80,40+i*25,30,fill=1)
            if i==2:c.drawImage(ImageReader(io.BytesIO(PNG)),100,150,width=50,height=50)
            c.showPage()
        c.save()
    paged(p/'pdf-a.pdf','A',3);paged(p/'pdf-b.pdf','B',2)
    c=canvas.Canvas(str(p/'pdf-link.pdf'));c.drawString(50,600,'QA link');c.linkURL('https://example.invalid/demo',(50,590,160,620));c.save()
    w=PdfWriter();w.append(p/'pdf-a.pdf');w.encrypt('qa-demo');w.write(p/'pdf-encrypted.pdf')

    return p
def save(page,folder):
    with page.expect_download(timeout=10000) as event:page.locator('#download').click()
    obj=event.value;target=folder/obj.suggested_filename;obj.save_as(target);assert target.stat().st_size>0;return target
def set_inputs(page,kind,paths):
    page.locator(f'[data-kind="{kind}"]').click()
    if kind=='reconcile':
        assert len(paths)==2
        page.locator('#oldFile').set_input_files(str(paths[0]))
        assert page.locator('#run').is_disabled()
        page.locator('#newFile').set_input_files(str(paths[1]))
        assert page.locator('#run').is_disabled()
        page.locator('#key').fill('Артикул')
        assert page.locator('#run').is_disabled()
        page.locator('#keyConfirm').check()
    else:page.locator('#files').set_input_files([str(x) for x in paths])
def check_prepared(page,kind,paths):
    set_inputs(page,kind,paths)
    page.locator('#run').click()
    expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
    val=page.locator('#status').inner_text()
    assert val.startswith('Результат подготовлен'),val
    assert page.locator('#reviewPanel').is_visible() and page.locator('#download').is_disabled() and page.locator('#pay').is_disabled()
def confirm(page):
    page.locator('#reviewed').check();page.locator('#pay').click();page.locator('#resultPanel').wait_for(state='visible',timeout=10000)
    assert 'Реальных списаний 0' in page.locator('#receipt').inner_text()
def run(page,kind,paths,folder):
    check_prepared(page,kind,paths);confirm(page);return save(page,folder)
def refuse(page,kind,paths,expected=None):
    set_inputs(page,kind,paths);page.locator('#run').click()
    expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
    msg=page.locator('#status').inner_text()
    assert msg.startswith('Остановлено:'),(kind,[x.name for x in paths],msg)
    if expected:assert expected in msg,msg
    assert page.locator('#reviewPanel').is_hidden() and page.locator('#resultPanel').is_hidden() and page.locator('#download').is_disabled()
def doc_content(p):
    d=Document(p)
    return ([x.text for x in d.paragraphs],[[[c.text for c in r.cells] for r in t.rows] for t in d.tables])
def vals(p,s):
    return list(load_workbook(p,data_only=False)[s].values)
def set_batch(page,reference,paths,edit='B5, B6, B7',protect='B2 B3 B4 B8'):
    page.locator('[data-kind=batch]').click();page.locator('#referenceFile').set_input_files(str(reference))
    assert page.locator('#run').is_disabled()
    page.locator('#targetFiles').set_input_files([str(x) for x in paths]);page.locator('#editCells').fill(edit);page.locator('#protectCells').fill(protect)
    assert page.locator('#run').is_disabled()
    page.locator('#batchConfirm').check()
def batch_refuse(page,reference,paths,edit='B5 B6 B7',protect='B2 B3 B4 B8',reason=None):
    set_batch(page,reference,paths,edit,protect);page.locator('#run').click()
    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
    if reason:assert reason in page.locator('#status').inner_text(),page.locator('#status').inner_text()
    assert page.locator('#reviewPanel').is_hidden() and page.locator('#download').is_disabled()
def verify_batch(out,targets,reference):
    master=load_workbook(reference).active;coords=['B5','B6','B7']
    with zipfile.ZipFile(out) as z:
        assert z.testzip() is None
        proto=json.loads(z.read('protocol.json'));assert proto['total']==len(targets)*3 and len(proto['files'])==len(targets)
        assert proto['changed']==sum(load_workbook(x).active[a].value!=master[a].value for x in targets for a in coords)
        assert len(set(m['output'] for m in proto['files']))==len(targets)
        for x,m in zip(targets,proto['files']):
            old=load_workbook(x).active;data=z.read(m['output']);new=load_workbook(io.BytesIO(data)).active
            assert new.title==old.title and new.merged_cells.ranges==old.merged_cells.ranges
            for row in old:
                for cell in row:
                    if cell.coordinate in coords:assert new[cell.coordinate].value==master[cell.coordinate].value
                    else:assert new[cell.coordinate].value==cell.value,(x,cell.coordinate)
                    assert new[cell.coordinate].style_id==cell.style_id,(x,cell.coordinate,'style')
            with zipfile.ZipFile(x) as before,zipfile.ZipFile(io.BytesIO(data)) as after:
                assert set(before.namelist())==set(after.namelist()),(set(before.namelist())-set(after.namelist()),set(after.namelist())-set(before.namelist()))
                for name in before.namelist():
                    if name=='xl/sharedStrings.xml':
                        b=before.read(name);a=after.read(name)
                        if b!=a:
                            br=ET.fromstring(b);ar=ET.fromstring(a);oldCount=int(br.attrib.pop('count'));newCount=int(ar.attrib.pop('count'))
                            assert oldCount-newCount==m['changed']
                            assert ET.tostring(br)==ET.tostring(ar),'Shared string content changed'
                    elif name!='xl/worksheets/sheet1.xml':assert before.read(name)==after.read(name),(x,name)
            assert new['B8'].value=='=B4*2'
def business_fixtures(p):
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    pdfmetrics.registerFont(TTFont('BusinessTest','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
    d=Document();tab=d.add_table(rows=0,cols=2)
    for k,v in [('Наименование','ООО Тест & Снабжение'),('ИНН','0123456789'),('КПП','012345678'),('БИК','012345678'),('Расчетный счет','00001234567890123456'),('Юридический адрес','Тестовый адрес 1')]:
        row=tab.add_row();row.cells[0].text=k;row.cells[1].text=v
    d.save(p/'seller-card.docx')
    c=canvas.Canvas(str(p/'buyer-card.pdf'));c.setFont('BusinessTest',12)
    for i,line in enumerate(['Наименование: ООО Покупатель <Тест>','ИНН: 9876543210','Юридический адрес: Тестовый адрес 2']):
        c.drawString(50,750-i*24,line)
    c.save()
    w=Workbook();s=w.active
    for row in [('Наименование','ООО Тестовый покупатель'),('ИНН','9876543210'),('ИНН','1111111111'),('КПП','987654321')]:s.append(row)
    w.save(p/'buyer-card.xlsx')
    d=Document();d.add_paragraph('Договор № {{number}}')
    d.add_paragraph('Продавец: {{seller.name}}, ИНН {{seller.inn}}')
    d.add_paragraph('Покупатель: {{buyer.name}}, ИНН {{buyer.inn}}')
    d.add_paragraph('Стороны сверяют условия самостоятельно.').runs[0].bold=True
    t=d.add_table(rows=1,cols=2);t.cell(0,0).text='{{product}}';t.cell(0,1).text='{{total}}'
    d.save(p/'contract-template.docx')
    w=Workbook();s=w.active;s.title='Счёт'
    for row in [('СЧЁТ №','{{number}}'),('Продавец','{{seller.name}}'),('ИНН','{{seller.inn}}'),('Расчётный счёт','{{seller.account}}'),('Покупатель','{{buyer.name}}'),('ИНН','{{buyer.inn}}'),('Товар','{{product}}'),('Стоимость','{{total}}'),('Не изменять',7)]:s.append(row)
    s['B4'].fill=PatternFill('solid',fgColor='FFFF00');s.column_dimensions['B'].width=40
    w.save(p/'invoice-template.xlsx')
    d=Document();pp=d.add_paragraph();pp.add_run('{{seller.');pp.add_run('name}}');d.save(p/'split-business.docx')
    d=Document();d.add_paragraph('{{unknown}}');d.save(p/'unknown-business.docx')
    d=Document();d.add_paragraph('{{seller.name}}');d.sections[0].header.paragraphs[0].text='{{buyer.name}}';d.save(p/'header-business.docx')
    w=Workbook();s=w.active;s['A1']='{{seller.name}}';s['B1']='=1+1';w.save(p/'formula-invoice.xlsx')
    d=Document();d.add_paragraph('Договор {{number}}')
    for i in range(1,101):d.add_paragraph(f'Строка {i}: {{'+'{seller.name}}')
    d.save(p/'long-business.docx')
    d=Document();d.add_paragraph('{{seller.name}}');d.sections[0].header.paragraphs[0].text='Служебный колонтитул';d.save(p/'plain-header-business.docx')
    d=Document();d.add_paragraph('Договор без маркеров').runs[0].bold=True
    t=d.add_table(rows=5,cols=2);t.style='Table Grid'
    for i,label in enumerate(['Продавец','Расчётный счёт','Покупатель','Товар','Занято']):
        t.cell(i,0).text=label
    r=t.cell(0,1).paragraphs[0].add_run();r.bold=True
    t.cell(4,1).text='Не менять'
    d.save(p/'plain-mapping.docx')
    t.cell(3,0).merge(t.cell(3,1));d.save(p/'merged-mapping.docx')
    d=Document(p/'plain-mapping.docx');d.tables[0].cell(1,1).add_table(rows=1,cols=1);d.save(p/'nested-mapping.docx')
    d=Document(p/'plain-mapping.docx');d.settings._element.append(OxmlElement('w:documentProtection'));d.save(p/'protected-mapping.docx')
    d=Document()
    d.add_paragraph('Продавец:').runs[0].bold=True
    d.add_paragraph('Покупатель: уже заполнено')
    d.add_paragraph()
    d.add_paragraph('Расчётный счёт:').runs[0].italic=True
    d.add_paragraph('Неизвестная метка:')
    pp=d.add_paragraph();pp.add_run('ИН');pp.add_run('Н:')
    d.add_paragraph('Условия неизменны.')
    d.save(p/'paragraph-mapping.docx')
    w=Workbook();s=w.active;s.title='Счёт без меток'
    for i,label in enumerate(['Продавец','Расчётный счёт','Покупатель','Товар','Постоянный номер'],1):
        s.cell(i,1,label);s.cell(i,2).fill=PatternFill('solid',fgColor='FFFF00')
    s['B5']=7;s['B5'].fill=PatternFill('solid',fgColor='FFFF00');s.column_dimensions['B'].width=48
    w.save(p/'blank-business.xlsx')
    s.merge_cells('C1:D1');w.save(p/'merged-business.xlsx')
    s.unmerge_cells('C1:D1');s.row_dimensions[1].hidden=True;w.save(p/'hidden-business.xlsx')
    w=Workbook();s=w.active
    for i,key in enumerate(['net','vat','total'],1):
        s.cell(i,1,key);s.cell(i,2,'{{'+key+'}}')
    w.save(p/'calc-business.xlsx')
    w=Workbook();s=w.active;s.title='Позиции'
    keys=['name','qty','price','rate','net','vat','total']
    for i in range(1,21):
        s.cell(i,1,i)
        for j,key in enumerate(keys,2):
            c=s.cell(i,j,'{{item'+str(i)+'.'+key+'}}');c.fill=PatternFill('solid',fgColor='FFFF00');c.number_format='@'
    s.column_dimensions['B'].width=40
    for i,key in enumerate(['net','vat','total'],22):
        s.cell(i,1,key);s.cell(i,2,'{{'+key+'}}')
    s['A25']='Не менять';s['B25']=123
    w.save(p/'items-business.xlsx')
    s['H20']='Нет маркера';w.save(p/'items-missing.xlsx')
    s['H20']='{{item20.total}}';s['H19']='{{item20.total}}';w.save(p/'items-duplicate.xlsx')
    s['H19']='{{item19.total}}';s['C20'],s['D20']=s['D20'].value,s['C20'].value;w.save(p/'items-columns.xlsx')
    s['C20'],s['D20']=s['D20'].value,s['C20'].value;s.row_dimensions[20].hidden=True;w.save(p/'items-hidden.xlsx')




def business_test(page,context,p,folder,mobile):
    source={f:hashlib.sha256((p/f).read_bytes()).hexdigest() for f in ['seller-card.docx','buyer-card.pdf','buyer-card.xlsx','contract-template.docx','invoice-template.xlsx']}
    api=[]
    def track(r):
        if '/api/' in r.url:api.append(r.url)
    context.on('request',track)
    page.locator('a[data-business=contract]').click()
    page.locator('#sellerCard').set_input_files(str(p/'seller-card.docx'))
    page.locator('#buyerCard').set_input_files(str(p/'buyer-card.pdf'))
    page.locator('#businessRead').click()
    expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Реквизиты предложены'),timeout=45000)
    def f(key):return page.locator('[data-business-field="'+key+'"]')
    expect(f('seller.name')).to_have_value('ООО Тест & Снабжение')
    expect(f('seller.inn')).to_have_value('0123456789')
    expect(f('seller.account')).to_have_value('00001234567890123456')
    expect(f('buyer.name')).to_have_value('ООО Покупатель <Тест>')
    expect(f('buyer.inn')).to_have_value('9876543210')
    page.locator('#business summary').last.click()
    for k,v in [('number','TEST-001'),('product','Товар & услуга'),('total','123,45')]:f(k).fill(v)
    page.locator('#businessTemplate').set_input_files(str(p/'contract-template.docx'))
    page.locator('#businessBuild').click()
    expect(page.locator('#businessReview')).to_be_visible(timeout=45000)
    assert page.locator('#businessDownload').is_disabled()
    page.locator('#businessReviewed').check()
    with page.expect_download() as dl:page.locator('#businessDownload').click()
    out=folder/('business-contract-'+str(mobile)+'.docx');dl.value.save_as(str(out))
    doc=Document(out)
    assert [x.text for x in doc.paragraphs]==['Договор № TEST-001','Продавец: ООО Тест & Снабжение, ИНН 0123456789','Покупатель: ООО Покупатель <Тест>, ИНН 9876543210','Стороны сверяют условия самостоятельно.']
    assert doc.paragraphs[3].runs[0].bold is True
    assert [x.text for x in doc.tables[0].rows[0].cells]==['Товар & услуга','123,45']
    with zipfile.ZipFile(p/'contract-template.docx') as a,zipfile.ZipFile(out) as b:
        assert {n for n in a.namelist() if not n.endswith('/')}=={n for n in b.namelist() if not n.endswith('/')}
        for n in a.namelist():
            if n!='word/document.xml':assert a.read(n)==b.read(n),n
    def download_pdf(name,expected):
        with page.expect_download(timeout=45000) as dl:page.locator('#businessPDF').click()
        dest=folder/(name+str(mobile)+'.pdf');dl.value.save_as(str(dest))
        pdf=PdfReader(dest)
        assert all(abs(float(x.mediabox.width)-595.28)<0.01 and abs(float(x.mediabox.height)-841.89)<0.01 for x in pdf.pages)
        lines=[line for x in pdf.pages for line in x.extract_text().splitlines() if line]
        assert lines==['Текстовая копия заполненного документа']+expected,(lines,expected)
        assert 'Bitstream Vera' in pdf.metadata.subject
        return len(pdf.pages)
    assert download_pdf('contract-copy-', ['Договор № TEST-001','Продавец: ООО Тест & Снабжение, ИНН 0123456789','Покупатель: ООО Покупатель <Тест>, ИНН 9876543210','Стороны сверяют условия самостоятельно.','Товар & услуга | 123,45'])==1
    print('PASS business PDF contract Cyrillic exact 5 lines, geometry and license',mobile)
    f('total').fill('246,90');assert page.locator('#businessReview').is_hidden() and page.locator('#businessDownload').is_disabled()
    print('PASS business DOCX + Russian text PDF cards, exact text and protected ZIP, manual fields, review and stale guard',mobile)
    page.locator('a[data-business=invoice]').click()
    page.locator('#buyerCard').set_input_files(str(p/'buyer-card.xlsx'));page.locator('#businessRead').click()
    expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Реквизиты предложены'),timeout=45000)
    expect(f('buyer.name')).to_have_value('ООО Тестовый покупатель')
    expect(f('buyer.inn')).to_have_value('')
    assert 'Два разных значения' in page.locator('#buyerNotice').inner_text()
    page.locator('#businessTemplate').set_input_files(str(p/'invoice-template.xlsx'))
    page.locator('#businessBuild').click();expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Документ не создан:.*buyer.inn'),timeout=45000)
    assert page.locator('#businessReview').is_hidden()
    f('buyer.inn').fill('9876543210')
    f('product').fill('=1+1')
    page.locator('#businessBuild').click();expect(page.locator('#businessReview')).to_be_visible(timeout=45000)
    page.locator('#businessReviewed').check()
    with page.expect_download() as dl:page.locator('#businessDownload').click()
    out=folder/('business-invoice-'+str(mobile)+'.xlsx');dl.value.save_as(str(out))
    w=load_workbook(out,data_only=False);s=w['Счёт']
    assert [s[f'B{i}'].value for i in range(1,10)]==['TEST-001','ООО Тест & Снабжение','0123456789','00001234567890123456','ООО Тестовый покупатель','9876543210','=1+1','246,90',7]
    assert s['B7'].data_type=='s' and s['B4'].fill.fgColor.rgb.endswith('FFFF00') and s.column_dimensions['B'].width==40
    with zipfile.ZipFile(p/'invoice-template.xlsx') as a,zipfile.ZipFile(out) as b:
        for n in a.namelist():
            if n!='xl/worksheets/sheet1.xml':assert a.read(n)==b.read(n),n
    assert download_pdf('invoice-copy-', ['СЧЁТ № | TEST-001','Продавец | ООО Тест & Снабжение','ИНН | 0123456789','Расчётный счёт | 00001234567890123456','Покупатель | ООО Тестовый покупатель','ИНН | 9876543210','Товар | =1+1','Стоимость | 246,90','Не изменять | 7'])==1
    page.locator('#businessTemplate').set_input_files(str(p/'long-business.docx'));page.locator('#businessBuild').click()
    expect(page.locator('#businessReview')).to_be_visible(timeout=45000);page.locator('#businessReviewed').check()
    assert download_pdf('long-copy-', ['Договор TEST-001']+[f'Строка {i}: ООО Тест & Снабжение' for i in range(1,101)])>=3
    page.locator('#businessTemplate').set_input_files(str(p/'plain-header-business.docx'));page.locator('#businessBuild').click()
    expect(page.locator('#businessReview')).to_be_visible(timeout=45000);page.locator('#businessReviewed').check();page.locator('#businessPDF').click()
    expect(page.locator('#businessPDFStatus')).to_have_text(re.compile(r'^PDF не создан:'),timeout=45000)
    assert page.locator('#businessDownload').is_enabled()
    f('total').fill('246,91');assert page.locator('#businessPDF').is_disabled()
    print('PASS business PDF invoice 20-digit identifier, multipage 101 lines, complex layout refusal keeps native and stale guard',mobile)
    for bad in ['split-business.docx','unknown-business.docx','header-business.docx','formula-invoice.xlsx']:
        page.locator('#businessTemplate').set_input_files(str(p/bad));page.locator('#businessBuild').click()
        print('business refusal fixture',bad,flush=True)
        expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Документ не создан:'),timeout=45000)
        assert page.locator('#businessReview').is_hidden()
    original=(p/'blank-business.xlsx').read_bytes()
    page.locator('#businessTemplate').set_input_files(str(p/'blank-business.xlsx'))
    page.locator('#businessMode').select_option('cells')
    def set_mapping(i,addr,key):
        page.locator('[data-map-addr]').nth(i).fill(addr)
        page.locator('[data-map-key]').nth(i).select_option(key)
    for i,(addr,key) in enumerate([('B1','seller.name'),('B2','seller.account'),('B3','buyer.name'),('B4','product')]):
        if i:page.locator('#businessAddMapping').click()
        set_mapping(i,addr,key)
    page.locator('#businessBuild').click()
    expect(page.locator('#businessReview')).to_be_visible(timeout=45000)
    assert page.locator('#businessPreview li').count()==4 and page.locator('#businessDownload').is_disabled()
    page.locator('#businessReviewed').check()
    with page.expect_download() as dl:page.locator('#businessDownload').click()
    dest=folder/('mapped-'+str(mobile)+'.xlsx');dl.value.save_as(str(dest))
    a=load_workbook(p/'blank-business.xlsx').active;b=load_workbook(dest).active
    vals=['ООО Тест & Снабжение','00001234567890123456','ООО Тестовый покупатель','=1+1',7]
    assert [b[f'B{i}'].value for i in range(1,6)]==vals
    assert b['B4'].data_type=='s' and b.column_dimensions['B'].width==48
    for i in range(1,6):
        assert a[f'A{i}'].value==b[f'A{i}'].value and a[f'B{i}'].style_id==b[f'B{i}'].style_id
    with zipfile.ZipFile(p/'blank-business.xlsx') as a,zipfile.ZipFile(dest) as b:
        for n in a.namelist():
            if n!='xl/worksheets/sheet1.xml':assert a.read(n)==b.read(n),n
    assert original==(p/'blank-business.xlsx').read_bytes()
    print('PASS business mapping ordinary styled blank XLSX manual field selection exact values and style, original unchanged',mobile)
    for addr in ['B5','A1','Z99','B2']:
        set_mapping(0,addr,'seller.name')
        assert page.locator('#businessReview').is_hidden() and page.locator('#businessDownload').is_disabled()
        page.locator('#businessBuild').click()
        expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Документ не создан:'),timeout=45000)
    for bad in ['merged-business.xlsx','hidden-business.xlsx','contract-template.docx']:
        page.locator('#businessTemplate').set_input_files(str(p/bad));set_mapping(0,'B1','seller.name')
        page.locator('#businessBuild').click()
        expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Документ не создан:'),timeout=45000)
    print('PASS business mapping occupied, absent, repeated, merged, hidden and DOCX targets refused; stale downloads disabled',mobile)
    # Ordinary DOCX: explicit existing empty table addresses, neighboring context, confirmation.
    source_doc=p/'plain-mapping.docx';source_bytes=source_doc.read_bytes()
    page.locator('#businessMode').select_option('wordcells')
    page.locator('#businessTemplate').set_input_files(str(source_doc))
    assert page.locator('#businessBuild').is_disabled()
    page.locator('#inspectWord').click()
    expect(page.locator('#wordMappingStatus')).to_have_text(re.compile(r'^Найдено подходящих полей: 4'),timeout=45000)
    assert page.locator('#wordMappingList li').count()==4
    assert 'Расчётный счёт' in page.locator('#wordMappingList li').nth(1).inner_text()
    targets=[('T1:R1:C2','seller.name'),('T1:R2:C2','seller.account'),('T1:R3:C2','buyer.name'),('T1:R4:C2','product')]
    for i,(addr,key) in enumerate(targets):
        if i:page.locator('#businessAddMapping').click()
        set_mapping(i,addr,key)
    assert page.locator('#businessBuild').is_disabled()
    page.locator('#wordMappingConfirmed').check();page.locator('#businessBuild').click()
    expect(page.locator('#businessReview')).to_be_visible(timeout=45000)
    assert page.locator('#businessDownload').is_disabled() and page.locator('#businessPreview li').count()==4
    page.locator('#businessReviewed').check()
    with page.expect_download() as dl:page.locator('#businessDownload').click()
    dest=folder/('word-mapped-'+str(mobile)+'.docx');dl.value.save_as(str(dest))
    doc=Document(dest);assert [c.cells[1].text for c in doc.tables[0].rows]==vals[:4]+['Не менять']
    assert doc.tables[0].style.name=='Table Grid' and doc.paragraphs[0].runs[0].bold and doc.tables[0].cell(0,1).paragraphs[0].runs[0].bold
    ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
    with zipfile.ZipFile(source_doc) as a,zipfile.ZipFile(dest) as b:
        for n in a.namelist():
            if n!='word/document.xml':assert a.read(n)==b.read(n),n
        old=ET.fromstring(a.read('word/document.xml'));new=ET.fromstring(b.read('word/document.xml'))
        rows=new.findall('./w:body/w:tbl/w:tr',ns)
        for j in range(4):
            pp=rows[j].findall('w:tc',ns)[1].find('w:p',ns);rr=pp.find('w:r',ns)
            if j==0:rr.remove(rr.find('w:t',ns))
            else:pp.remove(rr)
        assert ET.tostring(old)==ET.tostring(new)
    assert source_bytes==source_doc.read_bytes()
    print('PASS ordinary DOCX explicit empty table cells, context and confirmation, python-docx exact values and styles, reverse XML and unchanged source',mobile)
    for addr in ['T1:R5:C2','T1:R99:C2','T1:R2:C2']:
        set_mapping(0,addr,'seller.name')
        assert page.locator('#businessDownload').is_disabled() and page.locator('#businessBuild').is_disabled()
        page.locator('#wordMappingConfirmed').check();page.locator('#businessBuild').click()
        expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Документ не создан:'),timeout=45000)
        assert page.locator('#businessReview').is_hidden()
    for bad in ['merged-mapping.docx','nested-mapping.docx','protected-mapping.docx','contract-template.docx','blank-business.xlsx']:
        page.locator('#businessTemplate').set_input_files(str(p/bad));page.locator('#inspectWord').click()
        expect(page.locator('#wordMappingStatus')).to_have_text(re.compile(r'^Шаблон не принят:'),timeout=45000)
        assert page.locator('#businessBuild').is_disabled() and page.locator('#businessDownload').is_disabled()
    print('PASS ordinary DOCX mapping rejects occupied, absent, duplicate, merged, nested, protected, marked and XLSX, stale results disabled',mobile)
    # Ordinary Word outside tables: only exact known label ending in colon or empty paragraph.
    src=p/'paragraph-mapping.docx';before=src.read_bytes()
    page.locator('#businessTemplate').set_input_files(str(src));page.locator('#inspectWord').click()
    expect(page.locator('#wordMappingStatus')).to_have_text(re.compile(r'^Найдено подходящих полей: 3'),timeout=45000)
    options=page.locator('#wordMappingList li').all_inner_texts()
    assert [x.split(' — ')[0] for x in options]==['P1','P3','P4']
    assert 'Продавец:' in options[0] and 'уже заполнено' in options[1] and 'Расчётный счёт:' in options[2]
    for j,(addr,key) in enumerate([('P1','seller.name'),('P3','buyer.name'),('P4','seller.account')]):
        if j:page.locator('#businessAddMapping').click()
        set_mapping(j,addr,key)
    assert page.locator('#businessBuild').is_disabled();page.locator('#wordMappingConfirmed').check()
    page.locator('#businessBuild').click();expect(page.locator('#businessReview')).to_be_visible(timeout=45000)
    page.locator('#businessReviewed').check()
    with page.expect_download() as dl:page.locator('#businessDownload').click()
    dest=folder/('paragraph-mapped-'+str(mobile)+'.docx');dl.value.save_as(str(dest))
    doc=Document(dest)
    assert [x.text for x in doc.paragraphs]==['Продавец: ООО Тест & Снабжение','Покупатель: уже заполнено','ООО Тестовый покупатель','Расчётный счёт: 00001234567890123456','Неизвестная метка:','ИНН:','Условия неизменны.']
    assert doc.paragraphs[0].runs[0].bold and doc.paragraphs[3].runs[0].italic
    with zipfile.ZipFile(src) as a,zipfile.ZipFile(dest) as b:
        for n in a.namelist():
            if n!='word/document.xml':assert a.read(n)==b.read(n),n
        old=ET.fromstring(a.read('word/document.xml'));new=ET.fromstring(b.read('word/document.xml'));ps=new.findall('./w:body/w:p',ns)
        for j in (0,3):
            rr=ps[j].find('w:r',ns);rr.remove(rr.findall('w:t',ns)[-1])
        ps[2].remove(ps[2].find('w:r',ns))
        assert ET.tostring(old)==ET.tostring(new)
    assert before==src.read_bytes()
    print('PASS Word plain paragraph mapping exact label append/empty paragraph, source ZIP and formatting preserved, independent python-docx and reversed XML',mobile)
    for bad in ('P2','P5','P6','P99','P3'):
        set_mapping(0,bad,'seller.name');assert page.locator('#businessBuild').is_disabled() and page.locator('#businessDownload').is_disabled()
        page.locator('#wordMappingConfirmed').check();page.locator('#businessBuild').click()
        expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Документ не создан:'),timeout=45000)
        assert page.locator('#businessReview').is_hidden()
    print('PASS Word paragraph refusals occupied/unknown/split/absent/duplicate, confirmation reset and stale guard',mobile)
    page.locator('#businessReset').click()
    assert page.locator('#businessBuild').is_disabled() and page.locator('#businessDownload').is_disabled()
    # Separate exact arithmetic preview and explicitly transferred totals.
    from decimal import Decimal, ROUND_HALF_UP
    def money(n):return str(n.quantize(Decimal('0.01'),rounding=ROUND_HALF_UP)).replace('.',',')
    rows=[('Товар 1','1.005','1.00','20'),('Товар 2','0.333','99.99','10.25'),('Товар 3','3','0.01','0')]
    rows += [(f'Позиция {i}','0.5',str(i)+'.01',str(i%100)+'.50') for i in range(4,21)]
    exp=[]
    for name,qty,price,rate in rows:
        n=(Decimal(qty)*Decimal(price)).quantize(Decimal('.01'),rounding=ROUND_HALF_UP)
        v=(n*Decimal(rate)/100).quantize(Decimal('.01'),rounding=ROUND_HALF_UP)
        exp.append((n,v,n+v))
    totals=[money(sum(x[i] for x in exp)) for i in range(3)]
    page.locator('#invoiceCalc summary').click()
    def line(i,key):return page.locator('[data-invoice="'+key+'"]').nth(i)
    for i,row in enumerate(rows):
        if i:page.locator('#invoiceAdd').click()
        for k,v in zip(['name','qty','price','rate'],row):line(i,k).fill(v)
    page.locator('#invoiceAdd').click()
    assert page.locator('[data-invoice="name"]').count()==20
    page.locator('#invoiceCompute').click()
    expect(page.locator('#invoiceCheck')).to_be_visible()
    assert page.locator('#invoiceApply').is_disabled() and f('total').input_value()==''
    for i,(n,v,t) in enumerate(exp):
        assert page.locator('#invoicePreview li').nth(i).inner_text()==rows[i][0]+' · Без НДС '+money(n)+' · НДС '+money(v)+' · Итого '+money(t)
    assert page.locator('#invoiceTotals').inner_text()=='Без НДС: '+totals[0]+' · НДС: '+totals[1]+' · К оплате: '+totals[2]
    page.locator('#invoiceConfirmed').check();page.locator('#invoiceApply').click()
    assert [f(k).input_value() for k in ['net','vat','total']]==totals
    page.locator('#businessTemplate').set_input_files(str(p/'calc-business.xlsx'))
    page.locator('#businessBuild').click();expect(page.locator('#businessReview')).to_be_visible(timeout=45000)
    page.locator('#businessReviewed').check()
    with page.expect_download() as dl:page.locator('#businessDownload').click()
    dest=folder/('invoice-calc-'+str(mobile)+'.xlsx');dl.value.save_as(str(dest))
    assert [load_workbook(dest).active[f'B{i}'].value for i in range(1,4)]==totals
    assert [load_workbook(p/'calc-business.xlsx').active[f'B{i}'].value for i in range(1,4)]==['{{net}}','{{vat}}','{{total}}']
    print('PASS invoice 20 lines exact Python Decimal half-up net/VAT/total, explicit review, XLSX readback',mobile)
    # Every calculated line is mapped by exact explicit marker, no inferred rows.
    page.locator('#businessTemplate').set_input_files(str(p/'items-business.xlsx'))
    page.locator('#businessBuild').click()
    expect(page.locator('#businessStatus')).to_have_text(re.compile('^Документ не создан:.*item1'),timeout=45000)
    line(0,'name').fill('=1+1')
    page.locator('#invoiceCompute').click()
    page.locator('#invoiceIncludeItems').check()
    assert page.locator('#invoiceApply').is_disabled()
    page.locator('#invoiceConfirmed').check();page.locator('#invoiceApply').click()
    page.locator('#businessBuild').click()
    expect(page.locator('#businessReview')).to_be_visible(timeout=45000)
    assert page.locator('#businessPreview li').count()==143 and page.locator('#businessDownload').is_disabled()
    page.locator('#businessReviewed').check()
    with page.expect_download() as dl:page.locator('#businessDownload').click()
    dest=folder/('invoice-items-'+str(mobile)+'.xlsx');dl.value.save_as(str(dest))
    original=load_workbook(p/'items-business.xlsx').active;out=load_workbook(dest).active
    for i,(name,qty,price,rate) in enumerate(rows,1):
        n,v,t=exp[i-1]
        expected=['=1+1' if i==1 else name,qty.replace('.',','),money(Decimal(price)),rate.replace('.',','),money(n),money(v),money(t)]
        assert [out.cell(i,j).value for j in range(2,9)]==expected
        assert all(out.cell(i,j).style_id==original.cell(i,j).style_id and out.cell(i,j).data_type=='s' for j in range(2,9))
        assert out.cell(i,1).value==i
    assert [out.cell(i,2).value for i in range(22,25)]==totals
    assert out['B25'].value==123 and out['A25'].value=='Не менять' and out.column_dimensions['B'].width==40
    with zipfile.ZipFile(p/'items-business.xlsx') as a,zipfile.ZipFile(dest) as b:
        for name in a.namelist():
            if name!='xl/worksheets/sheet1.xml':assert a.read(name)==b.read(name)
    print('PASS invoice 20 marked rows, 140 literal fields and three totals exact independently, styles and untouched ZIP preserved',mobile)
    for bad in ['items-missing.xlsx','items-duplicate.xlsx','items-columns.xlsx','items-hidden.xlsx','contract-template.docx','calc-business.xlsx']:
        page.locator('#businessTemplate').set_input_files(str(p/bad));page.locator('#businessBuild').click()
        expect(page.locator('#businessStatus')).to_have_text(re.compile('^Документ не создан:'),timeout=45000)
        assert page.locator('#businessDownload').is_disabled()
    page.locator('#businessTemplate').set_input_files(str(p/'items-business.xlsx'))
    page.locator('#invoiceIncludeItems').uncheck();assert page.locator('#businessDownload').is_disabled() and page.locator('#invoiceApply').is_disabled()
    page.locator('#invoiceConfirmed').check();page.locator('#invoiceApply').click()
    page.locator('#businessBuild').click()
    expect(page.locator('#businessStatus')).to_have_text(re.compile('^Документ не создан:.*item1'),timeout=45000)
    page.locator('#businessTemplate').set_input_files(str(p/'calc-business.xlsx'))
    print('PASS invoice items unconfirmed, missing, duplicate, misaligned, hidden, unsupported DOCX and insufficient marker templates refused',mobile)

    line(0,'rate').fill('')
    assert page.locator('#businessDownload').is_disabled() and page.locator('#invoiceApply').is_disabled()
    assert [f(k).input_value() for k in ['net','vat','total']]==['','','']
    for key,bad,restore in [('rate','','20'),('rate','101','20'),('price','1e3','1.00'),('qty','0','1.005'),('qty','1.0001','1.005'),('price','-1','1.00')]:
        line(0,key).fill(bad);page.locator('#invoiceCompute').click()
        expect(page.locator('#invoiceCalcStatus')).to_have_text(re.compile('^Расчёт не выполнен:'))
        assert page.locator('#invoiceCheck').is_hidden()
        line(0,key).fill(restore)
    page.locator('#invoiceCompute').click();page.locator('#invoiceConfirmed').check();page.locator('#invoiceApply').click()
    page.locator('#manualFields').locator('..').evaluate('(el)=>el.open=true')
    f('total').fill('1')
    page.locator('#businessBuild').click()
    expect(page.locator('#businessStatus')).to_have_text(re.compile('^Документ не создан: Итоги изменены'))
    page.locator('#invoiceClear').click()
    assert page.locator('[data-invoice="name"]').count()==1 and page.locator('#invoiceCheck').is_hidden()
    page.locator('#businessReset').click()
    print('PASS invoice empty/invalid rate, precision/sign/zero quantity refusal, edited total rejected, reset and stale output guard',mobile)
    assert all(hashlib.sha256((p/f).read_bytes()).hexdigest()==h for f,h in source.items())
    assert not api,api
    context.remove_listener('request',track)
    print('PASS business XLSX card conflict explicit manual correction, invoice exact 9 values and style, literal formula text, unknown/split/header markers and formula template refused, no API, source SHA',mobile)


def business_excel_guide_test(page,p,folder,mobile):
    def make(name,variant=''):
        w=Workbook();sh=w.active;sh.title='Счёт'
        labels=['Наименование продавца','ИНН продавца:','Расчётный счёт покупателя','Номер документа','ИНН','Примечание']
        for i,label in enumerate(labels,1):
            sh.cell(i,1,label);sh.cell(i,2).fill=PatternFill('solid',fgColor='E0F1B2')
        sh['B6']='оставить';sh['D1']=123;sh.column_dimensions['B'].width=44
        if variant=='duplicate':sh['A5']='ИНН продавца'
        if variant=='filled':sh['B2']='занято'
        if variant=='unstyled':sh['B2']._style=None;sh['B2']=None
        if variant=='hidden':sh.row_dimensions[2].hidden=True
        if variant=='hidden_col':sh.column_dimensions['B'].hidden=True
        if variant=='formula':sh['D1']='=1+1'
        if variant=='marker':sh['D1']='{{seller.name}}'
        if variant=='merged':sh.merge_cells('C2:D2')
        if variant=='ambiguous':
            for i in range(1,5):sh.cell(i,1,'ИНН')
        w.save(p/name);return p/name
    good=make('guided-business.xlsx');before=good.read_bytes()
    page.locator('a[data-business=contract]').click();page.locator('#businessReset').click()
    page.get_by_text('Номер, дата, товар и стоимость (необязательно)',exact=True).click()
    fields={'seller.name':'ООО Альфа & Бета','seller.inn':'0000001234','buyer.account':'00001234567890123456','number':'Д-002'}
    for k,v in fields.items():page.locator('[data-business-field="'+k+'"]').fill(v)
    page.locator('#businessMode').select_option('excelguide');page.locator('#businessTemplate').set_input_files(str(good))
    assert page.locator('#businessBuild').is_disabled()
    page.locator('#inspectWord').click()
    expect(page.locator('#wordMappingStatus')).to_have_text('Найдено подходящих полей: 4.',timeout=45000)
    rows=page.locator('#businessMappings > div');assert rows.count()==4
    assert page.locator('#businessAddMapping').is_hidden()
    for i,(k,v) in enumerate(fields.items(),1):
        expect(rows.nth(i-1).locator('[data-map-addr]')).to_have_value('B'+str(i))
        expect(rows.nth(i-1).locator('[data-map-key]')).to_have_value(k)
        assert rows.nth(i-1).locator('[data-map-key]').is_disabled()
    assert page.locator('#businessBuild').is_disabled()
    page.locator('#wordMappingConfirmed').check();page.locator('#businessBuild').click()
    expect(page.locator('#businessReview')).to_be_visible(timeout=45000)
    assert page.locator('#businessPreview li').count()==4 and page.locator('#businessDownload').is_disabled()
    page.locator('#businessReviewed').check()
    with page.expect_download() as dl:page.locator('#businessDownload').click()
    dest=folder/('guided-excel-'+str(mobile)+'.xlsx');dl.value.save_as(str(dest))
    a=load_workbook(good).active;b=load_workbook(dest).active
    for i,v in enumerate(fields.values(),1):
        assert b.cell(i,2).value==v and b.cell(i,2).data_type=='s'
    for i in range(1,7):
        assert a.cell(i,1).value==b.cell(i,1).value and a.cell(i,2).style_id==b.cell(i,2).style_id
    assert b['B5'].value is None and b['B6'].value=='оставить' and b['D1'].value==123 and b.column_dimensions['B'].width==44
    with zipfile.ZipFile(good) as za,zipfile.ZipFile(dest) as zb:
        # JSZip may add empty directory entries; every actual part must match.
        an={i.filename for i in za.infolist() if not i.is_dir()};bn={i.filename for i in zb.infolist() if not i.is_dir()}
        assert an==bn,(an-bn,bn-an)
        for n in an:
            if n!='xl/worksheets/sheet1.xml':assert za.read(n)==zb.read(n),n
    assert before==good.read_bytes()
    print('PASS guided XLSX exact party-labelled suggestions, confirmation, four text values/styles and source ZIP preservation, no inference of generic INN',mobile)
    page.locator('[data-business-field="number"]').fill('Д-003')
    assert page.locator('#businessDownload').is_disabled()
    for variant in ['duplicate','filled','unstyled','hidden','hidden_col','formula','marker','merged','ambiguous']:
        bad=make('guided-'+variant+'.xlsx',variant)
        page.locator('#businessTemplate').set_input_files(str(bad))
        assert rows.count()==0 and page.locator('#businessBuild').is_disabled()
        page.locator('#inspectWord').click()
        expect(page.locator('#wordMappingStatus')).to_have_text(re.compile('^(Шаблон не принят:|Нет подходящих)'),timeout=45000)
        assert rows.count()==0 and page.locator('#businessBuild').is_disabled() and page.locator('#businessDownload').is_disabled(),variant
    page.locator('#businessTemplate').set_input_files(str(good));page.locator('#inspectWord').click()
    expect(page.locator('#wordMappingStatus')).to_have_text('Найдено подходящих полей: 4.',timeout=45000)
    # Simulate a stale/tampered mapping; backend function itself must re-check exact labels.
    page.locator('#wordMappingConfirmed').check();rows.nth(0).locator('[data-map-key]').evaluate("(el)=>el.value='buyer.name'")
    page.locator('#businessBuild').click()
    expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Документ не создан: Карта подсказок'),timeout=45000)
    assert page.locator('#businessDownload').is_disabled()
    page.locator('#businessReset').click()
    print('PASS guided XLSX refuses duplicated, occupied, missing style, hidden, formula, marker, merged, ambiguous and tampered map; stale invalidation',mobile)

def business_invalid_card_test(page,p,mobile):
    d=Document();t=d.add_table(rows=0,cols=2)
    for label,value in [('Наименование','ООО Тест'),('ИНН','0123456789'),('ИНН','987 654 3210'),('Расчетный счет','00001234567890123456'),('Расчетный счет','0000123456789012345')]:
        cells=t.add_row().cells;cells[0].text=label;cells[1].text=value
    word=p/'invalid-competing.docx';d.save(word)
    b=Workbook();w=b.active
    for row in [('Наименование','ООО Тест'),('ИНН','0123456789'),('ИНН',9876543210),('Расчетный счет','00001234567890123456'),('Расчетный счет',12345678901234567890)]:w.append(row)
    excel=p/'invalid-competing.xlsx';b.save(excel)
    page.locator('a[data-business=contract]').click()
    page.locator('#buyerCard').set_input_files(str(p/'buyer-card.pdf'))
    for path in (word,excel):
        page.locator('#sellerCard').set_input_files(str(path));page.locator('#businessRead').click()
        expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Реквизиты предложены'),timeout=45000)
        expect(page.locator('[data-business-field="seller.name"]')).to_have_value('ООО Тест')
        expect(page.locator('[data-business-field="seller.inn"]')).to_have_value('')
        expect(page.locator('[data-business-field="seller.account"]')).to_have_value('')
        notices=page.locator('#sellerNotice').inner_text()
        assert 'ИНН' in notices and 'Поле оставлено пустым' in notices and 'запись' in notices
    page.locator('#businessReset').click()
    print('PASS conflicting malformed and numeric XLSX/DOCX requisites stay empty; unrelated name preserved',mobile)


def business_form_pdf_test(page,context,p,folder,mobile):
    # Independent ReportLab fixtures and pypdf verification after browser download.
    def form(name,fields):
        path=p/name;c=canvas.Canvas(str(path))
        c.drawString(50,770,'Existing contract heading - unchanged')
        for i,(key,value,width) in enumerate(fields):
            y=710-i*50;c.drawString(50,y+25,key)
            c.acroForm.textfield(name=key,value=value,x=50,y=y,width=width,height=25,borderWidth=1,fontSize=10,fieldFlags='')
        c.showPage();c.save();return path
    good=form('form-ok.pdf',[('number','',250),('product','',250),('seller.inn','',250)])
    unknown=form('form-unknown.pdf',[('no_such_field','',250)])
    occupied=form('form-occupied.pdf',[('number','OLD',250)])
    small=form('form-small.pdf',[('product','',35)])
    source_sha=hashlib.sha256(good.read_bytes()).hexdigest()
    page.locator('a[data-business=contract]').click()
    page.locator('#businessReset').click()
    page.locator('#manualFields').locator('..').evaluate('(el)=>el.open=true')
    def f(k):
        return page.locator('[data-business-field="'+k+'"]')
    f('number').fill('DOC-001');f('product').fill('Товар и услуга');f('seller.inn').fill('0123456789')
    page.locator('#businessTemplate').set_input_files(str(good));page.locator('#businessBuild').click()
    expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^(Заполнено полей:|Документ не создан:)'),timeout=45000)
    assert page.locator('#businessReview').is_visible(),page.locator('#businessStatus').inner_text()
    assert page.locator('#businessPreview li').count()==3 and page.locator('#businessDownload').is_disabled()
    page.locator('#businessReviewed').check();assert page.locator('#businessPDF').is_disabled()
    with page.expect_download(timeout=45000) as dl:page.locator('#businessDownload').click()
    out=folder/('filled-form-'+str(mobile)+'.pdf');dl.value.save_as(str(out))
    old,new=PdfReader(good),PdfReader(out)
    assert len(new.pages)==len(old.pages)==1
    assert new.pages[0].extract_text()==old.pages[0].extract_text()
    assert new.pages[0].get_contents().get_data()==old.pages[0].get_contents().get_data()
    assert list(new.pages[0].mediabox)==list(old.pages[0].mediabox)
    assert {k:v.get('/V') for k,v in new.get_fields().items()}=={'number':'DOC-001','product':'Товар и услуга','seller.inn':'0123456789'}
    assert all(v.get('/V','')=='' for v in old.get_fields().values())
    assert hashlib.sha256(good.read_bytes()).hexdigest()==source_sha
    print('PASS PDF AcroForm Cyrillic and leading zero fields, unaltered background and exact independent pypdf values',mobile)
    f('number').fill('DOC-002');assert page.locator('#businessDownload').is_disabled()
    for path in (unknown,occupied,small,p/'buyer-card.pdf'):
        page.locator('#businessTemplate').set_input_files(str(path));page.locator('#businessBuild').click()
        expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Документ не создан:'),timeout=45000)
        assert page.locator('#businessReview').is_hidden() and page.locator('#businessDownload').is_disabled()
    page.locator('#businessReset').click()
    print('PASS PDF AcroForm unknown/occupied/overflow/static refused, review and stale guards',mobile)

    # Existing customer's arbitrary names must not be inferred or silently omitted.
    generic=form('form-generic.pdf',[('Field_01','',250),('OrderRef','',250),('PaymentText','',250)])
    src=hashlib.sha256(generic.read_bytes()).hexdigest()
    page.locator('#manualFields').locator('..').evaluate('(el)=>el.open=true')
    f('number').fill('ORDER-2027');f('product').fill('Оплата товара');f('seller.inn').fill('0123456789')
    page.locator('#businessMode').select_option('pdfcells')
    page.locator('#businessTemplate').set_input_files(str(generic))
    assert page.locator('#businessBuild').is_disabled()
    page.locator('#inspectWord').click()
    expect(page.locator('#wordMappingStatus')).to_have_text(re.compile(r'^Найдено подходящих полей: 3'),timeout=45000)
    rows=page.locator('#businessMappings > div')
    assert rows.count()==3 and page.locator('#businessAddMapping').is_hidden()
    names=page.locator('#wordMappingList li').all_inner_texts()
    assert all(any(name in x for x in names) for name in ['Field_01','OrderRef','PaymentText'])
    assert all('Стр. 1' in x for x in names)
    page.locator('#wordMappingConfirmed').check()
    assert page.locator('#businessBuild').is_disabled()
    selections=['seller.inn','number','product']
    for i,key in enumerate(selections):
        expect(rows.nth(i).locator('[data-map-addr]')).to_have_value('F'+str(i+1))
        rows.nth(i).locator('[data-map-key]').select_option(key)
    assert not page.locator('#wordMappingConfirmed').is_checked()
    assert page.locator('#businessBuild').is_disabled()
    page.locator('#wordMappingConfirmed').check();page.locator('#businessBuild').click()
    expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^(Заполнено полей:|Документ не создан:)'),timeout=45000)
    assert page.locator('#businessReview').is_visible(),page.locator('#businessStatus').inner_text()
    assert page.locator('#businessDownload').is_disabled()
    page.locator('#businessReviewed').check()
    with page.expect_download(timeout=45000) as dl:page.locator('#businessDownload').click()
    out=folder/('mapped-form-'+str(mobile)+'.pdf');dl.value.save_as(str(out))
    old,new=PdfReader(generic),PdfReader(out)
    assert {k:v.get('/V') for k,v in new.get_fields().items()}=={'Field_01':'0123456789','OrderRef':'ORDER-2027','PaymentText':'Оплата товара'}
    assert old.pages[0].get_contents().get_data()==new.pages[0].get_contents().get_data()
    assert hashlib.sha256(generic.read_bytes()).hexdigest()==src
    rows.nth(0).locator('[data-map-key]').select_option('buyer.inn')
    assert page.locator('#businessDownload').is_disabled() and page.locator('#businessBuild').is_disabled()
    page.locator('#wordMappingConfirmed').check();page.locator('#businessBuild').click()
    expect(page.locator('#businessStatus')).to_have_text(re.compile(r'^Документ не создан:'),timeout=45000)
    assert page.locator('#businessDownload').is_disabled()
    page.locator('#businessTemplate').set_input_files(str(occupied))
    assert rows.count()==0 and page.locator('#businessBuild').is_disabled()
    page.locator('#inspectWord').click()
    expect(page.locator('#wordMappingStatus')).to_have_text(re.compile(r'^Шаблон не принят:'),timeout=45000)
    assert rows.count()==0 and page.locator('#businessBuild').is_disabled()
    page.locator('#businessReset').click()
    print('PASS ordinary PDF field names explicit complete mapping, preserved background and exact values, rejected missing value/occupied and stale mappings',mobile)


def main():
    state_tmp=tempfile.TemporaryDirectory()
    state_dir=pathlib.Path(state_tmp.name)
    state_file=state_dir/'office-test-orders-8791.json'
    def start_server():
        proc=subprocess.Popen(['node',str(ROOT/'office-proto/server.mjs')],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env={**os.environ,'OFFICE_QA_STATE_DIR':state_tmp.name})
        for i in range(40):
            if proc.poll() is not None:raise RuntimeError(proc.stdout.read().decode(errors='replace'))
            try:
                urllib.request.urlopen(BASE,timeout=1).close();return proc
            except Exception:time.sleep(.25)
        proc.terminate();raise RuntimeError('QA server not ready')
    server=start_server()
    def restart_server():
        nonlocal server
        server.terminate();server.wait(10);server.stdout.close()
        server=start_server()
    try:
        h='a'*64;j='b'*64
        valid={'intent':secrets.token_hex(24),'kind':'word','inputHash':h,'outputHash':j,'price':299,'reviewed':True}
        assert req('prepare',valid,False)[0]==403
        assert req('prepare',{**valid,'price':0})[0]==400
        assert req('prepare',{**valid,'kind':'audit','price':0})[0]==400
        assert req('prepare',{**valid,'kind':'dedup','price':0})[0]==400
        assert req('prepare',{**valid,'reviewed':False})[0]==400
        code,o=req('prepare',valid);assert code==201 and o['mode']=='TEST_ONLY'
        replay,dup=req('prepare',valid);assert replay==200 and dup['id']==o['id'] and dup['secret']==o['secret']
        assert req('prepare',{**valid,'outputHash':'c'*64})[0]==409
        payload={**valid,'id':o['id'],'secret':o['secret']}
        assert req('pay',{**payload,'outputHash':'c'*64})[0]==409
        assert req('pay',{**payload,'secret':'f'*48})[0]==404
        code,result=req('pay',payload);assert code==200 and result['state']=='paid'
        assert req('pay',payload)[1]['receipt']==result['receipt']
        cval={**valid,'intent':secrets.token_hex(24)};_,o2=req('prepare',cval);assert req('cancel',{'id':o2['id'],'secret':o2['secret']})[0]==200
        assert req('pay',{**cval,'id':o2['id'],'secret':o2['secret']})[0]==409
        assert req('prepare',cval)[0]==409
        # 100 consecutive independent successful orders and retained replay after that.
        receipts=set()
        for i in range(100):
            v={**valid,'intent':secrets.token_hex(24)};code,x=req('prepare',v);assert code==201
            code,y=req('pay',{**v,'id':x['id'],'secret':x['secret']});assert code==200 and y['state']=='paid';receipts.add(y['receipt'])
        assert len(receipts)==100 and req('pay',payload)[1]['receipt']==result['receipt']
        queue=[]
        for i in range(32):
            code,x=req('prepare',{**valid,'intent':secrets.token_hex(24)});assert code==201;queue.append(x)
        assert req('prepare',{**valid,'intent':secrets.token_hex(24)})[0]==429
        for x in queue:assert req('cancel',{'id':x['id'],'secret':x['secret']})[0]==200
        assert req('prepare',{**valid,'intent':secrets.token_hex(24)})[0]==201
        print('PASS 100 sequential TEST orders, pending cap, prepare replay/id mismatch, old receipt retained')
        print('PASS mock checkout: origin, price, preview, hash, wrong token, replays, cancellation')

        # Persist only the mock receipt state (no file contents), and recover across a real Node process restart.
        pending={**valid,'intent':secrets.token_hex(24)};code,pending_order=req('prepare',pending);assert code==201
        disk_before=json.loads(state_file.read_text(encoding='utf-8'));assert disk_before['mode']=='TEST_ONLY'
        assert (state_file.stat().st_mode & 0o777)==0o600
        restart_server()
        assert req('prepare',valid)[1]['id']==o['id'] and req('pay',payload)[1]['receipt']==result['receipt']
        assert req('prepare',pending)[1]['id']==pending_order['id']
        ppay={**pending,'id':pending_order['id'],'secret':pending_order['secret']}
        code,paid_after=req('pay',ppay);assert code==200
        assert req('pay',ppay)[1]['receipt']==paid_after['receipt']
        # A failed durable write must not fabricate a successful ID/receipt.
        failed={**valid,'intent':secrets.token_hex(24)}
        backup=state_file.with_suffix('.bak');state_file.rename(backup);state_file.mkdir()
        try:
            assert req('prepare',failed)[0]==503
        finally:
            state_file.rmdir();backup.rename(state_file)
        assert failed['intent'] not in [j['intent'] for _,j in json.loads(state_file.read_text())['records']]
        code,fo=req('prepare',failed);assert code==201
        fp={**failed,'id':fo['id'],'secret':fo['secret']}
        state_file.rename(backup);state_file.mkdir()
        try:
            assert req('pay',fp)[0]==503
        finally:
            state_file.rmdir();backup.rename(state_file)
        stored=dict(json.loads(state_file.read_text())['records'])[fo['id']]
        assert stored['state']=='prepared' and 'receipt' not in stored
        code,fr=req('pay',fp);assert code==200 and req('pay',fp)[1]['receipt']==fr['receipt']
        assert req('prepare',{**valid,'intent':[valid['intent']]})[0]==400
        assert not list(state_dir.glob('*.tmp'))
        # A malformed state refuses startup without resetting existing records or serving checkout.
        with tempfile.TemporaryDirectory() as broken:
            (pathlib.Path(broken)/'office-test-orders-8791.json').write_text('{"mode":"TEST_ONLY","version":1,"records":[["invalid",{}]]}')
            bad=subprocess.run(['node',str(ROOT/'office-proto/server.mjs')],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,env={**os.environ,'OFFICE_QA_STATE_DIR':broken},timeout=10)
            assert bad.returncode==2 and b'state invalid' in bad.stdout
        print('PASS durable TEST orders, actual process restart, same receipt, failed writes fail closed, malformed persisted state refuses startup')

        with tempfile.TemporaryDirectory() as tmp,sync_playwright() as pw:
            p=fixtures(pathlib.Path(tmp)/'data');business_fixtures(p);folder=pathlib.Path(tmp)/'downloads';folder.mkdir()
            browser=pw.chromium.launch(channel='chrome',headless=True,args=['--no-sandbox'])
            for mobile in [False,True]:
                context=browser.new_context(viewport={'width':390 if mobile else 1366,'height':844 if mobile else 900},is_mobile=mobile,has_touch=mobile,accept_downloads=True)
                page=context.new_page();errors=[];external=[]
                page.on('pageerror',lambda e:errors.append(str(e)))
                context.on('request',lambda r:external.append(r.url) if not r.url.startswith(BASE) and not r.url.startswith('blob:') else None)
                page.goto(BASE)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
                business_test(page,context,p,folder,mobile)
                page.goto(BASE)
                business_excel_guide_test(page,p,folder,mobile)
                page.goto(BASE)
                business_invalid_card_test(page,p,mobile)
                page.goto(BASE)
                business_form_pdf_test(page,context,p,folder,mobile)
                page.goto(BASE)
                for src in ['article.docx','media.docx']:
                    out=run(page,'word',[p/src],folder)
                    assert doc_content(p/src)==doc_content(out),(src,'text or table changed')
                    with zipfile.ZipFile(p/src) as a,zipfile.ZipFile(out) as b:
                        for n in a.namelist():
                            if n.startswith('word/media/') or n.startswith('word/numbering') or n.startswith('word/_rels/'):assert a.read(n)==b.read(n),n
                    assert abs(Document(out).sections[0].left_margin.mm-20)<.1
                # repeat the same original after another case, and change profile
                page.locator('[data-kind=word]').click();page.locator('#profile').select_option('gost732');page.locator('#files').set_input_files(str(p/'article.docx'));page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
                assert page.locator('#reviewPanel').is_visible(),page.locator('#status').inner_text()
                confirm(page);out=save(page,folder);assert doc_content(out)==doc_content(p/'article.docx');assert abs(Document(out).sections[0].left_margin.mm-30)<.1
                out=run(page,'word',[p/'semantic.docx'],folder);a=Document(p/'semantic.docx');b=Document(out)
                assert doc_content(p/'semantic.docx')==doc_content(out)
                r=b.paragraphs[0].runs[0];assert r.font.color.rgb==RGBColor(255,0,0) and r.font.highlight_color==WD_COLOR_INDEX.YELLOW and r.underline
                assert b.paragraphs[0].paragraph_format.page_break_before
                for prop in ['page_width','page_height','header_distance','gutter']:assert getattr(a.sections[0],prop)==getattr(b.sections[0],prop),prop
                assert b.sections[0].header.paragraphs[0].text=='Не менять колонтитул'
                print('PASS Word semantic highlighting, manual page break, page size and header/gutter',mobile)
                refuse(page,'word',[p/'bad.docx'])
                # Unsupported and missing IDs must not fall through to generic VAK.
                for unsupported in ('nntu-ie','unknown-journal',''):
                    page.locator('[data-kind=word]').click()
                    page.locator('#profile').evaluate("(e,v)=>{ e.append(new Option('QA unsupported',v)); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true})); }",unsupported)
                    page.locator('#files').set_input_files(str(p/'article.docx'));page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^(Остановлено:|Результат подготовлен)'),timeout=45000)
                    assert page.locator('#status').inner_text().startswith('Остановлено:'),('unsupported',repr(unsupported),page.locator('#status').inner_text())
                    assert 'профиль' in page.locator('#status').inner_text().lower()
                    assert page.locator('#reviewPanel').is_hidden() and page.locator('#download').is_disabled()
                page.locator('#profile').select_option('vak')

                # No checkout even by forced DOM events; report independently read, input SHA preserved.
                api=[]
                def track_api(r):
                    if '/api/' in r.url:api.append(r.url)
                context.on('request',track_api)
                for fname in ['journal.docx','journal-missing.docx']:
                    src=p/fname;original=hashlib.sha256(src.read_bytes()).hexdigest()
                    page.locator('[data-kind=word]').click()
                    page.locator('#profile').select_option('lunn-diagnostic')
                    page.locator('#files').set_input_files(str(src));page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Диагностика подготовлена'),timeout=45000)
                    assert page.locator('#checkoutControls').is_hidden() and page.locator('#pay').is_disabled()
                    assert page.locator('#resultPanel').is_hidden() and page.locator('#download').is_disabled()
                    page.locator('#reviewed').evaluate("(e)=>{e.checked=true;e.dispatchEvent(new Event('change'));}")
                    page.locator('#pay').evaluate("(e)=>{e.disabled=false;e.click();}")
                    assert page.locator('#resultPanel').is_hidden()
                    with page.expect_download() as ev:page.locator('#freeDiagnostic').click()
                    target=folder/ev.value.suggested_filename;ev.value.save_as(target);report=target.read_text(encoding='utf-8')
                    assert original in report and hashlib.sha256(src.read_bytes()).hexdigest()==original
                    assert 'Synthetic QA Identity' not in report and 'Метаданные автора: есть' in report
                    assert '1 / 1 / 1 объектов' in report and 'не подтверждает анонимность' in report
                    assert 'Русская аннотация: 260 слов' in report
                    assert '4 из 4 ожидаемых' in report and '5 элемента' in report
                    if fname=='journal.docx':
                        assert 'Английская аннотация: 260 слов' in report
                        assert 'в диапазоне по оценке' in report and 'совпадает по XML' in report
                        assert '4 совпали по явным параметрам' in report,report
                    else:
                        assert 'Английская аннотация: Не найдена' in report
                        assert 'вне диапазона по оценке' in report and 'Не удалось подтвердить 20 мм' in report
                        assert '4 имеют явные отличия' in report,report
                page.locator('#profile').select_option('vak')
                assert page.locator('#freeDiagnostic').is_hidden() and page.locator('#reviewPanel').is_hidden()
                assert not api,api
                context.remove_listener('request',track_api)
                print('PASS journal-specific free diagnostics, actual DOCX counts/margins/media/metadata, missing abstract/format warnings, no checkout/API, input hash unchanged',mobile)


                # Actual NGLU scoped formatting: independent python-docx checks, exact untouched parts.
                for fname in ['journal-body1.docx','journal-body2.docx']:
                    src=p/fname;before=src.read_bytes();original=Document(src)
                    page.locator('[data-kind=word]').click();page.locator('#profile').select_option('lunn-body')
                    page.locator('#files').set_input_files(str(src));page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
                    assert page.locator('#reviewPanel').is_visible(),page.locator('#status').inner_text()
                    assert 'Обработано 4 обычных абзацев' in page.locator('#report').inner_text()
                    assert 'Пропущено 1' in page.locator('#report').inner_text()
                    confirm(page);out=save(page,folder);doc=Document(out)
                    assert doc_content(src)==doc_content(out) and src.read_bytes()==before
                    for prop in ['left_margin','right_margin','top_margin','bottom_margin']:
                        assert abs(getattr(doc.sections[0],prop).mm-20)<.1,prop
                    for prop in ['page_width','page_height','gutter','header_distance','footer_distance']:
                        assert getattr(original.sections[0],prop)==getattr(doc.sections[0],prop),prop
                    count=0
                    for a,b in zip(original.paragraphs,doc.paragraphs):
                        if a.text.startswith('условный тестовый материал'):
                            count+=1;f=b.paragraph_format
                            assert f.alignment==WD_ALIGN_PARAGRAPH.JUSTIFY and f.line_spacing==1.5
                            assert abs(f.first_line_indent.mm-12.5)<.1 and f.space_before.pt==0 and f.space_after.pt==0
                            r=b.runs[0];assert r.font.name=='Times New Roman' and r.font.size.pt==14
                            assert r.bold and r.italic and r.font.color.rgb==RGBColor(20,40,80)
                        else:assert a._p.xml==b._p.xml,('protected paragraph',a.text[:40])
                    assert count==4
                    with zipfile.ZipFile(src) as a,zipfile.ZipFile(out) as b:
                        assert set(n for n in a.namelist() if not n.endswith('/'))==set(n for n in b.namelist() if not n.endswith('/'))
                        for n in a.namelist():
                            if not n.endswith('/') and n!='word/document.xml':assert a.read(n)==b.read(n),n
                for fname,why in [('journal-missing.docx','Abstract'),('journal-duplicate.docx','1. Введение'),('article.docx','УДК')]:
                    page.locator('[data-kind=word]').click();page.locator('#profile').select_option('lunn-body')
                    page.locator('#files').set_input_files(str(p/fname));page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^(Остановлено:|Результат подготовлен)'),timeout=45000)
                    assert page.locator('#status').inner_text().startswith('Остановлено:') and why in page.locator('#status').inner_text(),page.locator('#status').inner_text()
                    assert page.locator('#reviewPanel').is_hidden() and page.locator('#pay').is_disabled()
                page.locator('#profile').select_option('vak')
                print('PASS NGLU actual scoped body formatting, 8 paragraphs, direct/inherited, source SHA, exact protected paragraphs and ZIP parts, three invalid structures refused',mobile)

                # Validate actual streaming expansion and local metadata before every Office ZIP input parser.
                out=run(page,'word',[p/'descriptor.docx'],folder)
                assert doc_content(out)==doc_content(p/'article.docx')
                out=run(page,'merge',[p/'descriptor.xlsx',p/'new.xlsx'],folder)
                assert len(vals(out,'Свод'))==7
                refuse(page,'word',[p/'lie.docx'],'Фактическая распаковка')
                refuse(page,'merge',[p/'old.xlsx',p/'lie.xlsx'],'Фактическая распаковка')
                for bad,why in [('local-name.xlsx','Локальное имя'),('local-method.xlsx','Локальный заголовок'),('bad-descriptor.xlsx','Дескриптор')]:refuse(page,'merge',[p/'old.xlsx',p/bad],why)
                page.locator('[data-kind=word]').click();page.locator('#profile').select_option('lunn-diagnostic');page.locator('#files').set_input_files(str(p/'lie.docx'));page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:.*Фактическая распаковка'),timeout=45000)
                assert page.locator('#reviewPanel').is_hidden() and page.locator('#freeDiagnostic').is_hidden()
                page.locator('#profile').select_option('vak')
                batch_refuse(page,p/'reference.xlsx',[p/'lie-form.xlsx'],reason='Фактическая распаковка')
                print('PASS bounded real ZIP deflate, local/central consistency, descriptor CRC, valid descriptor archives, forged actual size rejected for Word/diagnostic/merge/batch',mobile)

                # Basic hyperlinks and split PAGE field preserved without any external request.
                out=run(page,'word',[p/'safe-link-page.docx'],folder)
                with zipfile.ZipFile(p/'safe-link-page.docx') as a,zipfile.ZipFile(out) as b:
                    assert a.read('word/_rels/document.xml.rels')==b.read('word/_rels/document.xml.rels')
                    assert a.read('word/header1.xml')==b.read('word/header1.xml')
                for bad,why in [('unsafe-image.docx','Внешняя активная связь'),('unsafe-template.docx','attachedTemplate'),('unsafe-link.docx','Небезопасный адрес'),('unsafe-split-field.docx','инструкция поля'),('unsafe-header-field.docx','инструкция поля'),('unsafe-simple-field.docx','Поле Word не поддержано'),('unsafe-dtd.docx','DTD/ENTITY')]:
                    refuse(page,'word',[p/bad],why)
                page.locator('[data-kind=word]').click();page.locator('#profile').select_option('lunn-diagnostic');page.locator('#files').set_input_files(str(p/'unsafe-template.docx'));page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:.*attachedTemplate'),timeout=45000)
                assert page.locator('#reviewPanel').is_hidden()
                page.locator('#profile').select_option('vak')
                print('PASS Word active relationship/field/DTD refusals, external HTTPS hyperlink and PAGE preserved, journal no bypass, no network',mobile)


                print('PASS unknown, missing, unsupported Word profile fail closed before checkout',mobile)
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
                # Independent readout of both randomized batches, no totals-only assertion.
                gold=json.loads((p/'stress.json').read_text())
                for seed in (17,901):
                    out=run(page,'merge',sorted((p/f'stress{seed}').glob('*.xlsx')),folder)
                    rr=vals(out,'Свод');actual=[list(r[:4])+[str(r[4])] for r in rr[1:]]
                    assert actual==gold[str(seed)],('stress',seed,len(actual))
                    assert len(rr)==2001 and len({r[5] for r in rr[1:]})==10
                print('PASS stress 2 x 10 files x 200 rows, exact typed values, filters/hidden rows, repeated execution',mobile)
                refuse(page,'merge',[p/'date.xlsx',p/'date1904.xlsx'],'1904')
                refuse(page,'merge',[p/'old.xlsx',p/'narrow.xlsx'],'диапазон')
                refuse(page,'merge',[p/'old.xlsx',p/'badcrc.xlsx'])
                refuse(page,'merge',[p/'old.xlsx',p/'oversize.csv'])
                refuse(page,'merge',[p/'old.xlsx',p/'control.csv'])
                print('PASS hostile inputs: date epoch, lying dimension, bad CRC, oversize text and XML control',mobile)
                print('PASS merge: repeated file names, reordered columns, 2 sheets, blank rows, duplicates, CSV zero/text/multiline, dates, 10-file pack and 5 refusals',mobile)
                out=run(page,'reconcile',[p/'old.xlsx',p/'new.xlsx'],folder)
                counts=dict(vals(out,'Контроль')[1:]);assert counts=={'Добавлено':1,'Удалено':1,'Изменено':1,'Совпадает':1},counts
                dif=vals(out,'Расхождения');assert any(r[:5]==('0002','Изменено','Количество',20,25) for r in dif)
                out=run(page,'reconcile',[p/'key-format-old.xlsx',p/'key-format-new.xlsx'],folder)
                assert dict(vals(out,'Контроль')[1:])['Изменено']==1
                w=load_workbook(out)['Расхождения'];assert w['C2'].value=='Артикул' and w['D2'].number_format=='0000' and w['E2'].number_format=='General'
                refuse(page,'reconcile',[p/'old.xlsx',p/'dupe.xlsx'],'Дублирующийся')
                refuse(page,'reconcile',[p/'old.xlsx',p/'blankkey.xlsx'],'Пустой ключ')
                print('PASS reconciliation exact keys, new/removed/changed/same, duplicate and blank-key rejection',mobile)
                # UX: human must choose the comparison direction and confirm key, even after suggestions.
                page.locator('[data-kind=reconcile]').click();page.locator('#oldFile').set_input_files(str(p/'old.xlsx'))
                assert page.locator('#run').is_disabled() and page.locator('#suggest').is_disabled()
                page.locator('#newFile').set_input_files(str(p/'new.xlsx'))
                page.locator('#suggest').click();expect(page.locator('#suggestion')).to_have_text(re.compile(r'^Предложен «Артикул»'),timeout=45000)
                expect(page.locator('#key')).to_have_value('Артикул')
                assert page.locator('#run').is_disabled() and not page.locator('#keyConfirm').is_checked()
                page.locator('#keyConfirm').check();page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                assert 'Старый файл: old.xlsx; новый файл: new.xlsx.' in page.locator('#report').inner_text()
                confirm(page);out=save(page,folder)
                dif=vals(out,'Расхождения');assert any(r[0]=='0004' and r[1]=='Добавлено' for r in dif) and any(r[0]=='0001' and r[1]=='Удалено' for r in dif)
                page.locator('#swap').click()
                assert page.locator('#resultPanel').is_hidden() and page.locator('#download').is_disabled() and page.locator('#run').is_disabled()
                assert page.locator('#oldFile').evaluate('(e)=>e.files[0].name')=='new.xlsx'
                assert page.locator('#newFile').evaluate('(e)=>e.files[0].name')=='old.xlsx'
                page.locator('#suggest').click();expect(page.locator('#key')).to_have_value('Артикул',timeout=45000)
                page.locator('#keyConfirm').check();page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                assert 'Старый файл: new.xlsx; новый файл: old.xlsx.' in page.locator('#report').inner_text()
                confirm(page);out=save(page,folder);dif=vals(out,'Расхождения')
                assert any(r[0]=='0001' and r[1]=='Добавлено' for r in dif) and any(r[0]=='0004' and r[1]=='Удалено' for r in dif)
                assert any(r[:5]==('0002','Изменено','Количество',25,20) for r in dif)
                page.locator('#key').fill('Комментарий')
                assert page.locator('#resultPanel').is_hidden() and page.locator('#download').is_disabled() and page.locator('#run').is_disabled()
                print('PASS separate old/new upload, suggested confirmed key, swap reverses exact diff, stale checkout invalidated',mobile)
                out=run(page,'pdf',[p/'table.pdf'],folder)
                assert vals(out,'Стр 1')==[('Article','Qty','Price'),('0001','0','12.5'),('0002','17','25.00')]
                assert vals(out,'Стр 2')[1]==('0002','0','12.5')
                refuse(page,'pdf',[p/'scan.pdf'])
                refuse(page,'pdf',[p/'rot.pdf'])
                refuse(page,'pdf',[p/'wrap.pdf'],'перенос')
                print('PASS PDF real multipage extraction exact, scanned/rotated refusal',mobile)

                # Static PDF page operations: exact visible rendering/text checked by independent PDF.js,
                # order/rotation/dimensions separately reopened in pypdf.
                def page_info(src):
                    return [(x.extract_text().strip(),tuple(float(v) for v in x.mediabox),x.rotation) for x in PdfReader(src).pages]
                src_a,src_b=p/'pdf-a.pdf',p/'pdf-b.pdf';gold_a,gold_b=page_info(src_a),page_info(src_b)
                h_a,h_b=hashlib.sha256(src_a.read_bytes()).hexdigest(),hashlib.sha256(src_b.read_bytes()).hexdigest()
                page.locator('[data-kind=pdfmerge]').click();page.locator('#pdfFirst').set_input_files(str(src_a));page.locator('#pdfSecond').set_input_files(str(src_b))
                assert page.locator('#run').is_disabled();page.locator('#pdfOrder').check()
                with page.expect_event('worker',timeout=20000) as ev:page.locator('#run').click()
                assert ev.value.url.endswith('/pdf-page-worker.js')
                page.locator('#cancelRun').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Обработка отменена'))
                assert page.locator('#pdfDownload').is_hidden()
                page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
                assert page.locator('#reviewPanel').is_visible(),page.locator('#status').inner_text()
                assert page.locator('#checkoutControls').is_hidden()
                with page.expect_download() as ev:page.locator('#pdfDownload').click()
                out=folder/ev.value.suggested_filename;ev.value.save_as(out);assert page_info(out)==gold_a+gold_b,page_info(out)
                page.locator('#pdfFirst').set_input_files(str(src_b));page.locator('#pdfSecond').set_input_files(str(src_a))
                assert page.locator('#pdfDownload').is_hidden() and page.locator('#run').is_disabled()
                page.locator('#pdfOrder').check();page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                with page.expect_download() as ev:page.locator('#pdfDownload').click()
                out=folder/ev.value.suggested_filename;ev.value.save_as(out);assert page_info(out)==gold_b+gold_a
                page.locator('[data-kind=pdfsplit]').click();page.locator('#files').set_input_files(str(src_a))
                for value in ['1,1','4','2-1','1,0']:
                    page.locator('#pdfRange').fill(value);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#pdfDownload').is_hidden()
                page.locator('#pdfRange').fill('3,1-2');page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                with page.expect_download() as ev:page.locator('#pdfDownload').click()
                out=folder/ev.value.suggested_filename;ev.value.save_as(out);assert page_info(out)==[gold_a[2],gold_a[0],gold_a[1]]
                page.locator('#pdfRange').fill('2')
                assert page.locator('#pdfDownload').is_hidden()
                for bad,why in [('pdf-link.pdf','интерактивн'),('pdf-encrypted.pdf','зашифрованный')]:
                    page.locator('#files').set_input_files(str(p/bad));page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:.*'+why),timeout=45000)
                    assert page.locator('#pdfDownload').is_hidden()
                assert hashlib.sha256(src_a.read_bytes()).hexdigest()==h_a and hashlib.sha256(src_b.read_bytes()).hexdigest()==h_b
                print('PASS PDF merge in both orders, extract explicit page sequence, exact independent page geometry/text/render, encrypted/interactive/invalid range rejection, cancel/stale protection',mobile)


                # Rotate selected pages: explicit angle, all pages retained, rendering checked by PDF.js.
                rotate_api=[]
                def rotate_track(r):
                    if '/api/' in r.url:rotate_api.append(r.url)
                context.on('request',rotate_track)
                page.locator('[data-kind=pdfrotate]').click();page.locator('#files').set_input_files(str(src_a))
                page.locator('#pdfRange').fill('3,2')
                assert page.locator('#run').is_disabled()
                page.locator('#pdfAngle').select_option('90')
                with page.expect_event('worker',timeout=20000) as ev:page.locator('#run').click()
                assert ev.value.url.endswith('/pdf-page-worker.js')
                page.locator('#cancelRun').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Обработка отменена'))
                assert page.locator('#pdfDownload').is_hidden()
                for angle,selection,indices in [('90','3,2',{1,2}),('180','1-3',{0,1,2}),('270','1',{0})]:
                    page.locator('#pdfRange').fill(selection);page.locator('#pdfAngle').select_option(angle)
                    assert page.locator('#pdfDownload').is_hidden()
                    page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
                    assert page.locator('#reviewPanel').is_visible(),page.locator('#status').inner_text()
                    assert page.locator('#checkoutControls').is_hidden()
                    assert page.locator('#preview table tr').count()==4
                    with page.expect_download() as ev:page.locator('#pdfDownload').click()
                    out=folder/ev.value.suggested_filename;ev.value.save_as(out)
                    expected=[(t,b,(r+int(angle))%360 if n in indices else r) for n,(t,b,r) in enumerate(gold_a)]
                    assert page_info(out)==expected,(page_info(out),expected)
                    original=PdfReader(src_a);result=PdfReader(out)
                    assert [tuple(x.cropbox) for x in original.pages]==[tuple(x.cropbox) for x in result.pages]
                    assert [x.get_contents().get_data() for x in original.pages]==[x.get_contents().get_data() for x in result.pages]
                    page.locator('#pdfAngle').select_option('')
                    assert page.locator('#pdfDownload').is_hidden() and page.locator('#run').is_disabled()
                page.locator('#pdfAngle').select_option('90')
                for value in ['1,1','4','2-1','1,0']:
                    page.locator('#pdfRange').fill(value);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#pdfDownload').is_hidden()
                page.locator('#pdfRange').fill('1')
                for bad,why in [('pdf-link.pdf','интерактивн'),('pdf-encrypted.pdf','зашифрованный')]:
                    page.locator('#files').set_input_files(str(p/bad));page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:.*'+why),timeout=45000)
                    assert page.locator('#pdfDownload').is_hidden()
                context.remove_listener('request',rotate_track)
                assert not rotate_api,rotate_api
                assert hashlib.sha256(src_a.read_bytes()).hexdigest()==h_a
                print('PASS PDF rotate 90/180/270, selected and previously rotated pages, exact text/content/boxes and render, invalid/encrypted/interactive rejection, cancellation and stale angle, no checkout',mobile)

                # PowerPoint: editable native tables, no external/API calls and explicit review before download.
                ppt_api=[]
                def ppt_track(r):
                    if '/api/' in r.url:ppt_api.append(r.url)
                context.on('request',ppt_track)
                for fname in ['slides.xlsx','slides-max.xlsx']:
                    src=p/fname;hsrc=hashlib.sha256(src.read_bytes()).hexdigest()
                    xs=list(load_workbook(src).active.values)
                    conv=lambda v: '' if v is None else 'TRUE' if v is True else 'FALSE' if v is False else str(v)
                    hdr=[conv(v) for v in xs[0]]
                    gold=[[hdr]+[[conv(v) for v in row] for row in xs[i:i+6]] for i in range(1,len(xs),6)]
                    set_inputs(page,'pptx',[src])
                    page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
                    assert page.locator('#reviewPanel').is_visible(),page.locator('#status').inner_text()
                    assert page.locator('#checkoutControls').is_hidden()
                    assert page.locator('#pptxDownload').is_disabled()
                    assert page.locator('#preview table').count()==len(gold)
                    # Even a forced click cannot reach mock checkout.
                    page.evaluate("document.querySelector('#reviewed').checked=true; document.querySelector('#pay').disabled=false; document.querySelector('#pay').click()")
                    page.wait_for_timeout(100)
                    assert not ppt_api,ppt_api
                    page.locator('#pptxReviewed').check()
                    with page.expect_download(timeout=15000) as ev:page.locator('#pptxDownload').click()
                    out=folder/ev.value.suggested_filename;ev.value.save_as(out)
                    prs=Presentation(out)
                    assert len(prs.slides)==len(gold)
                    for n,slide in enumerate(prs.slides):
                        tables=[sh.table for sh in slide.shapes if sh.has_table]
                        assert len(tables)==1
                        tb=tables[0]
                        actual=[[tb.cell(r,c).text for c in range(len(tb.columns))] for r in range(len(tb.rows))]
                        assert actual==gold[n],(fname,n,actual,gold[n])
                        for sh in slide.shapes:
                            assert sh.left>=0 and sh.top>=0 and sh.left+sh.width<=prs.slide_width+100 and sh.top+sh.height<=prs.slide_height+100,(fname,n,sh.name)
                    assert hashlib.sha256(src.read_bytes()).hexdigest()==hsrc
                    page.locator('#files').set_input_files(str(p/'slides-long.xlsx'))
                    assert page.locator('#pptxControls').is_hidden() and page.locator('#pptxDownload').is_disabled()
                for bad in ['slides-long.xlsx','slides-too-many.xlsx','slides-hidden-row.xlsx','slides-hidden-col.xlsx','slides-format.xlsx','formula.xlsx','multi.xlsx','hidden.xlsx','date.xlsx']:
                    refuse(page,'pptx',[p/bad]);assert page.locator('#pptxControls').is_hidden()
                assert not ppt_api,ppt_api
                context.remove_listener('request',ppt_track)
                print('PASS Excel to native editable PowerPoint tables, exact independent python-pptx cells, 13/24 rows, 7 slides, bounds, nine refusals, review/stale, no API',mobile)


                # Independent openpyxl expected coordinates for all audit issues.
                audit_api=[]
                def audit_track(r):
                    if '/api/' in r.url:audit_api.append(r.url)
                context.on('request',audit_track)
                def audit_setup(src,key='Код',required='Количество\nСогласовано'):
                    set_inputs(page,'audit',[src]);assert page.locator('#run').is_disabled()
                    page.locator('#auditKey').fill(key);assert page.locator('#run').is_disabled()
                    page.locator('#auditRequired').fill(required)
                def expected_audit(src):
                    sheet=load_workbook(src).active; groups={};items=[]
                    def missing(v):return v is None or isinstance(v,str) and not v.strip()
                    for row in sheet.iter_rows(min_row=2):
                        r=row[0].row
                        if all(c.value is None or c.value=='' for c in row):
                            items.append((r,-1,(str(r),'Пустая строка','—','')));continue
                        k=row[0].value
                        if missing(k):items.append((r,0,(row[0].coordinate,'Пустой ключ','Код','')))
                        else:groups.setdefault((type(k),k),[]).append(row[0])
                        for i in (1,2):
                            if missing(row[i].value):
                                items.append((r,i,(row[i].coordinate,'Пропуск обязательного поля',sheet.cell(1,i+1).value,'')))
                    for cells in groups.values():
                        if len(cells)>1:
                            for c in cells:items.append((c.row,0,(c.coordinate,'Повтор ключа','Код',f'Первая ячейка группы: {cells[0].coordinate}; записей {len(cells)}')))
                    return [x[2] for x in sorted(items,key=lambda x:(x[0],x[1]))]
                for f in ['audit-mixed.xlsx','audit-clean.xlsx','audit-many.xlsx','audit-literal.xlsx']:
                    src=p/f;hsrc=hashlib.sha256(src.read_bytes()).hexdigest();gold=expected_audit(src)
                    audit_setup(src);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
                    assert page.locator('#reviewPanel').is_visible(),page.locator('#status').inner_text()
                    assert page.locator('#checkoutControls').is_hidden() and page.locator('#auditDownload').is_visible()
                    assert page.locator('#preview tr').count()==min(50,len(gold))+1
                    page.evaluate("document.querySelector('#reviewed').checked=true;document.querySelector('#pay').disabled=false;document.querySelector('#pay').click()")
                    page.wait_for_timeout(100);assert not audit_api,audit_api
                    with page.expect_download() as ev:page.locator('#auditDownload').click()
                    out=folder/ev.value.suggested_filename;ev.value.save_as(out)
                    lines=out.read_text(encoding='utf-8').splitlines()
                    start=lines.index('Ячейка / строка\tПроблема\tСтолбец\tПодробность')+1
                    actual=[tuple(x.split('\t')) for x in lines[start:] if x]
                    assert actual==gold,(f,actual,gold)
                    assert page.locator('#auditXlsxDownload').is_visible()
                    with page.expect_download() as ev:page.locator('#auditXlsxDownload').click()
                    xout=folder/ev.value.suggested_filename;ev.value.save_as(xout)
                    assert xout.suffix=='.xlsx'
                    reportbook=load_workbook(xout)
                    original=load_workbook(src).active
                    assert reportbook.sheetnames==['Замечания','Контроль']
                    detail=reportbook['Замечания']
                    assert list(next(detail.values))==['Исходная строка','Ячейка / строка','Проблема','Столбец','Тип ключа','Ключ','Тип значения','Значение','Подробность']
                    def label(v):
                        return 'Пусто' if v is None or v=='' else 'Логическое' if type(v) is bool else 'Число' if type(v) in (float,int) else 'Текст'
                    expected=[]
                    for coord,typ,field,desc in gold:
                        row=int(re.search(r'\d+',coord).group())
                        k=original.cell(row,1).value
                        v=None if coord.isdigit() else original[coord].value
                        expected.append((row,coord,typ,field,label(k),k,label(v),v,desc or None))
                    assert list(detail.values)[1:]==expected,(f,list(detail.values)[1:],expected)
                    control=dict(list(reportbook['Контроль'].values)[1:])
                    assert control['Всего замечаний']==len(gold)
                    assert control['Пустые строки']==sum(g[1]=='Пустая строка' for g in gold)
                    assert control['Пустые ключи']==sum(g[1]=='Пустой ключ' for g in gold)
                    assert control['Повтор ключа']==sum(g[1]=='Повтор ключа' for g in gold)
                    assert control['Пропуски']==sum(g[1]=='Пропуск обязательного поля' for g in gold)
                    assert all(c.data_type!='f' and c.hyperlink is None for sh in reportbook for row in sh.iter_rows() for c in row)
                    if f=='audit-literal.xlsx':
                        assert any(c.value=='=1+1' and c.data_type=='s' for row in detail.iter_rows() for c in row)
                    assert not audit_api
                    assert hashlib.sha256(src.read_bytes()).hexdigest()==hsrc
                    page.locator('#auditRequired').fill('Количество')
                    assert page.locator('#auditXlsxDownload').is_hidden() and page.locator('#auditDownload').is_hidden() and page.locator('#reviewPanel').is_hidden()
                for bad,key,required in [
                    ('audit-clean.xlsx','Нет такого','Количество'),('audit-clean.xlsx','Код','Количество\nКоличество'),
                    ('audit-clean.xlsx','Код','Код'),('audit-oversize.xlsx','Код','Количество'),
                    ('audit-formatted-key.xlsx','Код','Количество'),('slides-hidden-row.xlsx','Артикул','Количество'),
                    ('slides-hidden-col.xlsx','Артикул','Количество'),('formula.xlsx','Артикул','Количество'),
                    ('multi.xlsx','Артикул','Количество'),('hidden.xlsx','Артикул','Количество')]:
                    audit_setup(p/bad,key,required);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#auditXlsxDownload').is_hidden() and page.locator('#auditDownload').is_hidden() and page.locator('#reviewPanel').is_hidden()
                def audit_slow(route):
                    response=route.fetch()
                    route.fulfill(response=response,body=response.text()+"\nconst realAuditHandler=self.onmessage;self.onmessage=e=>setTimeout(()=>realAuditHandler(e),2000);")
                context.route('**/spreadsheet-worker.js',audit_slow)
                audit_setup(p/'audit-mixed.xlsx')
                with page.expect_event('worker',timeout=15000) as ev:page.locator('#run').click()
                assert ev.value.url.endswith('/spreadsheet-worker.js')
                page.locator('#cancelRun').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Обработка отменена'))
                page.wait_for_timeout(2200);assert page.locator('#auditXlsxDownload').is_hidden() and page.locator('#auditDownload').is_hidden() and page.locator('#run').is_enabled()
                context.unroute('**/spreadsheet-worker.js',audit_slow)
                page.locator('#run').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                assert page.locator('#auditDownload').is_visible() and not audit_api,audit_api
                context.remove_listener('request',audit_track)
                print('PASS Excel read-only pre-submission report audit, exact openpyxl-derived coordinates including skipped rows, clean/60-issue input, ten refusals, cancel/redo/stale, no API',mobile)
                print('PASS XLSX audit export source row/key/value types, literal formula-like text, full detail and counts, no stale downloads',mobile)

                # Independently derive every rule result using Python Decimal and openpyxl.
                rule_api=[]
                def rule_track(req):
                    if '/api/' in req.url:rule_api.append(req.url)
                context.on('request',rule_track)
                rules1=[('mul','Количество','Цена','Сумма','0.01'),('le','Оплата','Сумма','','0'),('nonneg','Количество','','','0'),('required_if','Статус','Оплачено','Документ','0'),('sub','Сумма','Скидка','Итого','0')]
                rules2=[('sum','Сумма','Скидка','Резерв','0'),('ge','Сумма','Оплата','','0')]
                def setup_rules(src,rules):
                    audit_setup(src,'Код','Количество')
                    page.locator('#rulesDetails summary').click()
                    for j,(typ,a,b,c,tol) in enumerate(rules):
                        if j:page.locator('#addAuditRule').click()
                        fs=page.locator('#auditRules fieldset').nth(j)
                        fs.locator('select').select_option(typ)
                        fs.locator('[data-field=a]').fill(a)
                        if typ not in ('nonneg',):fs.locator('[data-field=b]').fill(b)
                        if typ in ('mul','sum','sub','required_if','column_total'):fs.locator('[data-field=c]').fill(c)
                        if typ in ('mul','sum','sub','column_total'):fs.locator('[data-field=tolerance]').fill(tol)
                def independent_rules(src,rules):
                    sh=load_workbook(src).active;head=[c.value for c in sh[1]];expected=[];stats=[]
                    def number(cell):
                        v=cell.value
                        if type(v) not in (float,int) or cell.number_format!='General':return None
                        d=Decimal(str(v))
                        if abs(d)>1000000000 or d!=d.quantize(Decimal('.0001')):return None
                        return d
                    def missing(v):return v is None or isinstance(v,str) and not v.strip()
                    for j,(typ,aa,bb,cc,tol) in enumerate(rules,1):
                        counts=[0,0,0,0]
                        for row in sh.iter_rows(min_row=2):
                            A=row[head.index(aa)];B=row[head.index(bb)] if typ not in ('nonneg','required_if') else None;C=row[head.index(cc)] if cc else None
                            if typ=='required_if':
                                if not isinstance(A.value,str) or missing(A.value):state=2;cell=A
                                elif A.value!=bb:state=3;cell=A
                                elif missing(C.value):state=1;cell=C
                                else:state=0;cell=C
                            else:
                                cells=[c for c in (A,B,C) if c is not None]
                                values=[number(c) for c in cells]
                                if None in values:state=2;cell=cells[values.index(None)]
                                elif typ in ('mul','sum','sub'):
                                    a,b,c=values;target=a*b if typ=='mul' else a+b if typ=='sum' else a-b
                                    state=1 if abs(c-target)>Decimal(tol) else 0;cell=C
                                elif typ in ('le','ge'):
                                    a,b=values;state=int(a>b if typ=='le' else a<b);cell=A
                                else:state=int(values[0]<0);cell=A
                            counts[state]+=1
                            if state in (1,2):expected.append((cell.coordinate,'Правило не проверено' if state==2 else 'Арифметическая ошибка' if typ in ('mul','sum','sub') else 'Логическая ошибка',j))
                        stats.append(counts)
                    return Counter(expected),stats
                for fname,rules in [('audit-rules.xlsx',rules1),('audit-rules-max.xlsx',rules2)]:
                    src=p/fname;hsrc=hashlib.sha256(src.read_bytes()).hexdigest()
                    gold,counts=independent_rules(src,rules)
                    setup_rules(src,rules);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
                    assert page.locator('#auditXlsxDownload').is_visible(),page.locator('#status').inner_text()
                    assert page.locator('#checkoutControls').is_hidden()
                    with page.expect_download() as ev:page.locator('#auditXlsxDownload').click()
                    dest=folder/ev.value.suggested_filename;ev.value.save_as(dest)
                    wb=load_workbook(dest);got=Counter()
                    for row in list(wb['Замечания'].values)[1:]:
                        if row[2] in ('Арифметическая ошибка','Логическая ошибка','Правило не проверено'):
                            n=int(re.match(r'Правило (\d+):',row[8]).group(1));got[(row[1],row[2],n)]+=1
                    assert got==gold,(got-gold,gold-got)
                    control=dict(list(wb['Контроль'].values)[1:])
                    for j,count in enumerate(counts,1):
                        assert [control[k+' '+str(j)] for k in ('Верно','Нарушено','Не проверено','Не применимо')]==count
                    assert all(c.data_type!='f' and c.hyperlink is None for sh in wb for row in sh.iter_rows() for c in row)
                    assert hashlib.sha256(src.read_bytes()).hexdigest()==hsrc
                    page.locator('#auditRules fieldset').first.locator('[data-field=a]').fill('Нет такого столбца')
                    assert page.locator('#auditXlsxDownload').is_hidden()
                    page.locator('#run').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#auditDownload').is_hidden()
                for rr in [[('mul','Количество','Количество','Сумма','0')],[('mul','Количество','Цена','Сумма','-1')],[rules1[0],rules1[0]]]:
                    setup_rules(p/'audit-rules.xlsx',rr);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#auditXlsxDownload').is_hidden()
                setup_rules(p/'audit-rules.xlsx',rules1)
                context.route('**/spreadsheet-worker.js',audit_slow)
                with page.expect_event('worker',timeout=15000):page.locator('#run').click()
                page.locator('#cancelRun').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Обработка отменена'));page.wait_for_timeout(2200)
                assert page.locator('#auditDownload').is_hidden()
                context.unroute('**/spreadsheet-worker.js',audit_slow)
                page.locator('#run').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                assert page.locator('#auditXlsxDownload').is_visible() and not rule_api
                context.remove_listener('request',rule_track)
                print('PASS arithmetic and logical explicit Excel rules, Python Decimal independent expected values and rule counts for 13+500 rows, all seven rule types, invalid rules, cancel/redo and stale, no API',mobile)

                # Suggestions are opt-in, literal header aliases, never guessed or silently run.
                context.on('request',rule_track)
                src=p/'audit-suggest.xlsx';source_sha=hashlib.sha256(src.read_bytes()).hexdigest()
                audit_setup(src,'Код','Кол-во')
                page.locator('#rulesDetails summary').click()
                page.locator('#suggestAudit').click()
                expect(page.locator('#applyAuditSuggestion')).to_be_visible(timeout=45000)
                assert page.locator('#auditRules select').first.input_value()==''
                assert 'Цена за единицу' in page.locator('#auditSuggestion').inner_text()
                page.locator('#applyAuditSuggestion').click()
                field=page.locator('#auditRules fieldset').first
                assert field.locator('select').input_value()=='mul'
                assert [field.locator('[data-field='+x+']').input_value() for x in ('a','b','c','tolerance')]==['Кол-во','Цена за единицу','Сумма','0']
                field.locator('[data-field=tolerance]').fill('0.01')
                page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                with page.expect_download() as ev:page.locator('#auditXlsxDownload').click()
                dest=folder/ev.value.suggested_filename;ev.value.save_as(dest)
                wb=load_workbook(dest);expected,counts=independent_rules(src,[('mul','Кол-во','Цена за единицу','Сумма','0.01')])
                got=Counter((r[1],r[2],1) for r in list(wb['Замечания'].values)[1:] if r[2] in ('Арифметическая ошибка','Правило не проверено'))
                assert got==expected
                control=dict(list(wb['Контроль'].values)[1:])
                assert [control[k+' 1'] for k in ('Верно','Нарушено','Не проверено','Не применимо')]==counts[0]
                assert hashlib.sha256(src.read_bytes()).hexdigest()==source_sha
                page.locator('#files').set_input_files(str(p/'audit-clean.xlsx'))
                assert page.locator('#auditXlsxDownload').is_hidden() and page.locator('#auditRules select').first.input_value()=='' and page.locator('#applyAuditSuggestion').is_hidden()
                print('PASS confirmed header-based arithmetic suggestion, editable tolerance, independent Decimal, replacement invalidates rules/results',mobile)
                for f,reason in [('audit-ambiguous.xlsx','Несколько'),('audit-duplicate-header.xlsx','Повторяющиеся'),('audit-unknown-header.xlsx','Не все'),('audit-clean.xlsx','Не все'),('formula.xlsx','недоступна')]:
                    audit_setup(p/f,'Код','Количество')
                    page.locator('#rulesDetails summary').click()
                    page.locator('#suggestAudit').click()
                    expect(page.locator('#auditSuggestion')).to_have_text(re.compile(reason,re.I),timeout=45000)
                    assert page.locator('#applyAuditSuggestion').is_hidden() and page.locator('#auditRules select').first.input_value()==''
                    assert page.locator('#auditXlsxDownload').is_hidden()
                audit_setup(src,'Код','Кол-во');page.locator('#rulesDetails summary').click()
                page.locator('#suggestAudit').click();expect(page.locator('#applyAuditSuggestion')).to_be_visible(timeout=45000)
                page.locator('#applyAuditSuggestion').click()
                page.locator('#suggestAudit').click();expect(page.locator('#applyAuditSuggestion')).to_be_visible(timeout=45000)
                page.locator('#applyAuditSuggestion').click()
                assert page.locator('#auditRules fieldset').count()==1 and page.locator('#applyAuditSuggestion').is_hidden()
                assert not rule_api
                context.remove_listener('request',rule_track)
                print('PASS ambiguous, duplicate, missing and formula header suggestions refused, no duplicate rule, no API',mobile)

                # Explicit last-row aggregate, independent Decimal/openpyxl, never treats text as zero.
                context.on('request',rule_track)
                def total_setup(tag,tol='0'):
                    src=p/('audit-total-'+tag+'.xlsx')
                    audit_setup(src,'Код','Сумма')
                    page.locator('#rulesDetails summary').click()
                    fs=page.locator('#auditRules fieldset').first
                    fs.locator('select').select_option('column_total')
                    for key,value in [('a','Код'),('b','Итого'),('c','Сумма'),('tolerance',tol)]:
                        fs.locator('[data-field='+key+']').fill(value)
                    return src,fs
                for tag,tol in [('ok','0'),('bad','0'),('bad','0.01'),('text','0'),('many','0')]:
                    src,fs=total_setup(tag,tol)
                    hsrc=hashlib.sha256(src.read_bytes()).hexdigest()
                    sh=load_workbook(src).active
                    values=[r[1] for r in sh.iter_rows(min_row=2)]
                    invalid=[v for v in values if type(v.value) not in (int,float)]
                    if invalid:
                        state=2;coordinate=invalid[0].coordinate
                    else:
                        expected=sum(Decimal(str(v.value)) for v in values[:-1])
                        actual=Decimal(str(values[-1].value))
                        state=int(abs(actual-expected)>Decimal(tol));coordinate=values[-1].coordinate
                    page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                    with page.expect_download() as ev:page.locator('#auditXlsxDownload').click()
                    dest=folder/ev.value.suggested_filename;ev.value.save_as(dest)
                    wb=load_workbook(dest);control=dict(list(wb['Контроль'].values)[1:])
                    counts=[0,0,0,0];counts[state]=1
                    assert [control[k+' 1'] for k in ('Верно','Нарушено','Не проверено','Не применимо')]==counts
                    issues=[r for r in list(wb['Замечания'].values)[1:] if r[2] in ('Арифметическая ошибка','Правило не проверено')]
                    if state:
                        assert len(issues)==1 and issues[0][1]==coordinate and issues[0][2]==('Арифметическая ошибка' if state==1 else 'Правило не проверено')
                        if state==1:assert 'разница -0.01' in issues[0][8],issues
                    else:assert not issues,issues
                    assert hashlib.sha256(src.read_bytes()).hexdigest()==hsrc
                    assert page.locator('#checkoutControls').is_hidden()
                    fs.locator('[data-field=b]').fill('Всего')
                    assert page.locator('#auditDownload').is_hidden() and page.locator('#auditXlsxDownload').is_hidden()
                print('PASS aggregate column total independent Decimal, 499 rows, negative and fractional values, tolerance, literal numeric text unverified, stale invalidation',mobile)
                for tag in ('duplicate','nonlast','missing','blank'):
                    total_setup(tag);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#auditDownload').is_hidden() and page.locator('#auditXlsxDownload').is_hidden()
                src,fs=total_setup('ok')
                fs.locator('[data-field=tolerance]').fill('-1')
                page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                assert page.locator('#auditXlsxDownload').is_hidden() and not rule_api
                context.remove_listener('request',rule_track)
                print('PASS ambiguous or absent total label, internal blank, invalid tolerance refused, no API',mobile)

                # Explicit column types: no coercion, blanks skipped by type rule;
                # required-field check remains independent, exact source coordinates.
                context.on('request',rule_track)
                src=p/'audit-types.xlsx'
                w=Workbook();sh=w.active;sh.append(['Код','Количество','Артикул','Флаг'])
                sh.append(['1',12,'00012',True])
                sh.append(['2','012',12,'TRUE'])
                sh.append(['3',0,'  ',False])
                sh.append(['4',None,None,None])
                sh.append(['5',10,'=not-a-formula',0]);sh['C6'].data_type='s';sh['B6'].number_format='0.00'
                for i in range(6,500):sh.append([str(i),-0.125,'000'+str(i),bool(i%2)])
                w.save(src);hsrc=hashlib.sha256(src.read_bytes()).hexdigest()
                audit_setup(src,'Код','Количество\nАртикул\nФлаг')
                page.locator('#rulesDetails summary').click()
                rules=[('type_number','Количество',1),('type_text','Артикул',2),('type_boolean','Флаг',3)]
                for j,(typ,col,_) in enumerate(rules):
                    if j:page.locator('#addAuditRule').click()
                    fs=page.locator('#auditRules fieldset').nth(j)
                    fs.locator('select').select_option(typ);fs.locator('[data-field=a]').fill(col)
                    assert fs.locator('[data-field=b]').is_hidden() and fs.locator('[data-field=c]').is_hidden()
                page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                with page.expect_download() as ev:page.locator('#auditXlsxDownload').click()
                dest=folder/ev.value.suggested_filename;ev.value.save_as(dest)
                wb=load_workbook(dest);control=dict(list(wb['Контроль'].values)[1:])
                sh=load_workbook(src).active;expected=[];counts=[]
                for typ,col,ci in rules:
                    ok=bad=skip=0
                    for row in sh.iter_rows(min_row=2):
                        c=row[ci];v=c.value
                        if v is None or isinstance(v,str) and not v.strip():skip+=1;continue
                        valid=(type(v) in (int,float) and c.number_format=='General' if typ=='type_number' else type(v) is str if typ=='type_text' else type(v) is bool)
                        if valid:ok+=1
                        else:bad+=1;expected.append((c.coordinate,col))
                    counts.append([ok,bad,0,skip])
                got=sorted((r[1],r[3]) for r in list(wb['Замечания'].values)[1:] if r[2]=='Несоответствие типа')
                assert got==sorted(expected),(got,expected)
                for j,ct in enumerate(counts,1):
                    assert [control[k+' '+str(j)] for k in ('Верно','Нарушено','Не проверено','Не применимо')]==ct
                assert hashlib.sha256(src.read_bytes()).hexdigest()==hsrc and page.locator('#checkoutControls').is_hidden()
                page.locator('#auditRules fieldset').first.locator('[data-field=a]').fill('Нет такого')
                assert page.locator('#auditXlsxDownload').is_hidden()
                print('PASS 499 rows explicit types independent openpyxl, no conversion, blank and required checks independent, stale invalidation',mobile)
                page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                assert page.locator('#auditXlsxDownload').is_hidden()
                fs=page.locator('#auditRules fieldset').first
                fs.locator('select').select_option('type_text');fs.locator('[data-field=a]').fill('Артикул')
                page.locator('#run').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                assert page.locator('#auditXlsxDownload').is_hidden() and not rule_api
                context.remove_listener('request',rule_track)
                print('PASS unknown and duplicate type rules refused; no checkout/API',mobile)

                # Explicit inclusive numeric range: Decimal/openpyxl independent check,
                # no coercion and invalid cells count as unverified.
                context.on('request',rule_track)
                src=p/'audit-range.xlsx'
                w=Workbook();sh=w.active;sh.append(['Код','Норма'])
                for i,v in enumerate([-10.25,100.5,-10.2501,100.5001,0,False,'012',None,10.12345,12],1):
                    sh.append([str(i),v])
                sh['B11'].number_format='0.00'
                for i in range(11,500):sh.append([str(i),-0.125 if i%2 else 5.005])
                w.save(src);hsrc=hashlib.sha256(src.read_bytes()).hexdigest()
                def range_setup(lo='-10.25',hi='100.5',col='Норма'):
                    audit_setup(src,'Код','Норма')
                    page.locator('#rulesDetails summary').click()
                    fs=page.locator('#auditRules fieldset').first
                    fs.locator('select').select_option('number_range')
                    for key,value in [('a',col),('b',lo),('c',hi)]:fs.locator('[data-field='+key+']').fill(value)
                    assert fs.locator('[data-field=b]').is_visible() and fs.locator('[data-field=c]').is_visible()
                    assert fs.locator('[data-field=tolerance]').is_hidden()
                    return fs
                for lo,hi in [('-10.25','100.5'),('0','0')]:
                    fs=range_setup(lo,hi)
                    page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                    with page.expect_download() as ev:page.locator('#auditXlsxDownload').click()
                    dest=folder/ev.value.suggested_filename;ev.value.save_as(dest)
                    wb=load_workbook(dest);control=dict(list(wb['Контроль'].values)[1:])
                    counts=[0,0,0,0];expected=[]
                    for row in load_workbook(src).active.iter_rows(min_row=2):
                        c=row[1];v=c.value
                        if type(v) not in (int,float) or c.number_format!='General' or abs(Decimal(str(v)))>Decimal('1e9') or Decimal(str(v)).as_tuple().exponent<-4:
                            state=2;expected.append((c.coordinate,'Правило не проверено'))
                        elif not Decimal(lo)<=Decimal(str(v))<=Decimal(hi):
                            state=1;expected.append((c.coordinate,'Логическая ошибка'))
                        else:state=0
                        counts[state]+=1
                    assert [control[k+' 1'] for k in ('Верно','Нарушено','Не проверено','Не применимо')]==counts,(control,counts)
                    got=[(r[1],r[2]) for r in list(wb['Замечания'].values)[1:] if r[2] in ('Правило не проверено','Логическая ошибка')]
                    assert got==expected,(got,expected)
                    assert hashlib.sha256(src.read_bytes()).hexdigest()==hsrc and page.locator('#checkoutControls').is_hidden()
                    fs.locator('[data-field=b]').fill('2')
                    assert page.locator('#auditXlsxDownload').is_hidden()
                print('PASS 499 rows inclusive numeric range, exact boundaries, zero range, independent Decimal, invalid types unverified, stale invalidation',mobile)
                for lo,hi,col in [('2','1','Норма'),('','1','Норма'),('1,2','4','Норма'),('0','1000000001','Норма'),('0','0.00001','Норма'),('0','4','Нет такого')]:
                    range_setup(lo,hi,col);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#auditXlsxDownload').is_hidden()
                range_setup('0','2');page.locator('#addAuditRule').click()
                fs=page.locator('#auditRules fieldset').nth(1);fs.locator('select').select_option('number_range')
                for key,value in [('a','Норма'),('b','0.0000'),('c','2.0000')]:fs.locator('[data-field='+key+']').fill(value)
                page.locator('#run').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:.*повторяется'),timeout=45000)
                assert page.locator('#auditXlsxDownload').is_hidden() and not rule_api
                context.remove_listener('request',rule_track)
                print('PASS reversed, missing, comma, over-limit, precision, unknown column and equivalent duplicate range refused, zero API',mobile)

                # Explicit list: independently classify exact status strings without coercion.
                context.on('request',rule_track)
                src=p/'audit-list.xlsx'
                w=Workbook();sh=w.active;sh.append(['Код','Статус'])
                allowed=['Новый','Оплачен','Закрыт','0001','=literal',' с пробелом ']
                values=allowed+['новый','Новый ',' Закрыт','00001',1,False,None,'   ','=other','Неизвестно']
                for i,v in enumerate(values,1):
                    sh.append([str(i),v])
                    if isinstance(v,str) and v.startswith('='):sh.cell(i+1,2).data_type='s'
                for i in range(len(values)+1,500):sh.append([str(i),allowed[i%3] if i%7 else 'Ошибка'])
                w.save(src);hsrc=hashlib.sha256(src.read_bytes()).hexdigest()
                def list_setup(values='\n'.join(allowed),col='Статус'):
                    audit_setup(src,'Код','Статус')
                    page.locator('#rulesDetails summary').click()
                    fs=page.locator('#auditRules fieldset').first
                    fs.locator('select').select_option('text_list')
                    fs.locator('[data-field=a]').fill(col);fs.locator('[data-field=values]').fill(values)
                    assert fs.locator('[data-field=values]').is_visible()
                    assert all(fs.locator('[data-field='+f+']').is_hidden() for f in ('b','c','tolerance'))
                    return fs
                fs=list_setup()
                page.locator('#run').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                with page.expect_download() as ev:page.locator('#auditXlsxDownload').click()
                dest=folder/ev.value.suggested_filename;ev.value.save_as(dest)
                wb=load_workbook(dest);control=dict(list(wb['Контроль'].values)[1:]);counts=[0,0,0,0];expected=[];required=[]
                for row in load_workbook(src).active.iter_rows(min_row=2):
                    cell=row[1];v=cell.value
                    if v is None or isinstance(v,str) and not v.strip():state=3;required.append(cell.coordinate)
                    elif type(v) is not str:state=2;expected.append((cell.coordinate,'Правило не проверено'))
                    elif v not in allowed:state=1;expected.append((cell.coordinate,'Логическая ошибка'))
                    else:state=0
                    counts[state]+=1
                assert [control[k+' 1'] for k in ('Верно','Нарушено','Не проверено','Не применимо')]==counts,(control,counts)
                rows=list(wb['Замечания'].values)[1:]
                assert [(r[1],r[2]) for r in rows if r[2] in ('Правило не проверено','Логическая ошибка')]==expected
                assert [r[1] for r in rows if r[2]=='Пропуск обязательного поля']==required
                assert any(r[7]=='=other' for r in rows) and not any(c.data_type=='f' for row in wb['Замечания'] for c in row)
                assert hashlib.sha256(src.read_bytes()).hexdigest()==hsrc and page.locator('#checkoutControls').is_hidden()
                fs.locator('[data-field=values]').fill('Новый')
                assert page.locator('#auditXlsxDownload').is_hidden()
                print('PASS 499 rows exact allowed text list, case whitespace zero prefixes literal formula-like text, independent counts, no source change',mobile)
                for list_values,col in [('', 'Статус'),('Новый\n\nЗакрыт','Статус'),('Новый\nНовый','Статус'),('\n'.join(str(i) for i in range(11)),'Статус'),('a'*81,'Статус'),('Новый','Нет такого')]:
                    list_setup(list_values,col);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#auditXlsxDownload').is_hidden()
                list_setup('Новый\nЗакрыт');page.locator('#addAuditRule').click()
                fs=page.locator('#auditRules fieldset').nth(1);fs.locator('select').select_option('text_list')
                fs.locator('[data-field=a]').fill('Статус');fs.locator('[data-field=values]').fill('Закрыт\nНовый')
                page.locator('#run').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:.*повторяется'),timeout=45000)
                assert page.locator('#auditXlsxDownload').is_hidden() and not rule_api
                print('PASS invalid text lists, duplicates and reordered duplicate rules refused, no checkout/API',mobile)

                # Pasting a column copied from Excel often ends in a line separator.
                # One terminal separator is not a value; no trimming of individual values.
                fs=list_setup('\n'.join(allowed)+'\n');page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                assert page.title()=='Рабочий офис — QA 0.37' and 'QA 0.37' in page.locator('.badge').inner_text()
                with page.expect_download() as ev:page.locator('#auditXlsxDownload').click()
                dest=folder/ev.value.suggested_filename;ev.value.save_as(dest)
                wb2=load_workbook(dest);control2=dict(list(wb2['Контроль'].values)[1:])
                assert [control2[k+' 1'] for k in ('Верно','Нарушено','Не проверено','Не применимо')]==counts
                assert list(wb2['Замечания'].values)[1:]==rows
                assert hashlib.sha256(src.read_bytes()).hexdigest()==hsrc
                fs.locator('[data-field=values]').fill('Новый\n')
                assert page.locator('#auditXlsxDownload').is_hidden()
                print('PASS pasted exact text list with one final newline, 499 rows invariant, source SHA and stale protection, visible QA version',mobile)

                # The tenth item plus a trailing separator is valid; double separator,
                # leading/inner blank and whitespace-only lines still fail closed.
                ten=allowed+['extra1','extra2','extra3','extra4']
                list_setup('\r\n'.join(ten)+'\r\n');page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                for bad in ['Новый\n\n','\nНовый','Новый\n   ','Новый\n\nЗакрыт','\n','\n'.join(ten+['11'])+'\n']:
                    list_setup(bad);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#auditXlsxDownload').is_hidden()
                list_setup('Новый\nЗакрыт\n');page.locator('#addAuditRule').click()
                fs=page.locator('#auditRules fieldset').nth(1);fs.locator('select').select_option('text_list')
                fs.locator('[data-field=a]').fill('Статус');fs.locator('[data-field=values]').fill('Закрыт\nНовый')
                page.locator('#run').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:.*повторяется'),timeout=45000)
                assert page.locator('#auditXlsxDownload').is_hidden() and not rule_api
                context.remove_listener('request',rule_track)
                print('PASS ten list entries plus final delimiter, blank controls and equivalent duplicate refusal, no API',mobile)

                # Text length is an explicit bound, not VIN validation or normalization.
                context.on('request',rule_track)
                src=p/'audit-text-length.xlsx'
                w=Workbook();sh=w.active;sh.append(['Код','Идентификатор'])
                samples=['00001234567890123','0000123456789012','000012345678901234','а'*17,'а'*16+'😀','а'*15+'е\u0301',' а'*8+' ','='+'x'*16,'  короткий  ','а\nб','   ',None,123456789012345,False]
                for i,v in enumerate(samples,1):
                    sh.append([str(i),v])
                    if isinstance(v,str) and v.startswith('='):sh.cell(i+1,2).data_type='s'
                for i in range(len(samples)+1,500):sh.append([str(i),'X'*17 if i%7 else 'Y'*18])
                w.save(src);hsrc=hashlib.sha256(src.read_bytes()).hexdigest()
                def length_setup(lo='17',hi='17',col='Идентификатор'):
                    audit_setup(src,'Код','Идентификатор')
                    page.locator('#rulesDetails summary').click()
                    fs=page.locator('#auditRules fieldset').first
                    fs.locator('select').select_option('text_length')
                    for key,value in [('a',col),('b',lo),('c',hi)]:fs.locator('[data-field='+key+']').fill(value)
                    assert fs.locator('[data-field=b]').is_visible() and fs.locator('[data-field=c]').is_visible()
                    assert fs.locator('[data-field=values]').is_hidden() and fs.locator('[data-field=tolerance]').is_hidden()
                    return fs
                for lo,hi in [('17','17'),('1','1000')]:
                    fs=length_setup(lo,hi);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                    assert page.title()=='Рабочий офис — QA 0.37' and 'QA 0.37' in page.locator('.badge').inner_text()
                    with page.expect_download() as ev:page.locator('#auditXlsxDownload').click()
                    dest=folder/ev.value.suggested_filename;ev.value.save_as(dest)
                    wb=load_workbook(dest);control=dict(list(wb['Контроль'].values)[1:]);counts=[0,0,0,0];expected=[];required=[]
                    for row in load_workbook(src).active.iter_rows(min_row=2):
                        cell=row[1];v=cell.value
                        if v is None or isinstance(v,str) and not v.strip():state=3;required.append(cell.coordinate)
                        elif type(v) is not str:state=2;expected.append((cell.coordinate,'Правило не проверено'))
                        elif not int(lo)<=len(v)<=int(hi):state=1;expected.append((cell.coordinate,'Логическая ошибка'))
                        else:state=0
                        counts[state]+=1
                    assert [control[k+' 1'] for k in ('Верно','Нарушено','Не проверено','Не применимо')]==counts,(control,counts)
                    rows=list(wb['Замечания'].values)[1:]
                    assert [(r[1],r[2]) for r in rows if r[2] in ('Правило не проверено','Логическая ошибка')]==expected
                    assert [r[1] for r in rows if r[2]=='Пропуск обязательного поля']==required
                    for r in rows:
                        if r[2]=='Логическая ошибка':
                            assert 'Длина текста '+str(len(r[7]))+',' in r[8]
                    assert not any(c.data_type=='f' for row in wb['Замечания'] for c in row)
                    assert hashlib.sha256(src.read_bytes()).hexdigest()==hsrc and page.locator('#checkoutControls').is_hidden()
                    with page.expect_download() as ev:page.locator('#auditDownload').click()
                    txt=ev.value.path().read_text(encoding='utf8')
                    assert 'Длина текста' in txt if counts[1] else True
                    fs.locator('[data-field=b]').fill('2')
                    assert page.locator('#auditXlsxDownload').is_hidden()
                print('PASS 499 rows inclusive exact text length, code points, spaces, combining/supplementary Unicode, independent Python len, source SHA, no coercion',mobile)
                for lo,hi,col in [('18','17','Идентификатор'),('','17','Идентификатор'),('0','17','Идентификатор'),('1','1001','Идентификатор'),('1.5','17','Идентификатор'),('1e1','17','Идентификатор'),('1','17','Нет такого')]:
                    length_setup(lo,hi,col);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#auditXlsxDownload').is_hidden()
                length_setup('17','17');page.locator('#addAuditRule').click()
                fs=page.locator('#auditRules fieldset').nth(1);fs.locator('select').select_option('text_length')
                for key,value in [('a','Идентификатор'),('b','0017'),('c','17')]:fs.locator('[data-field='+key+']').fill(value)
                page.locator('#run').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:.*повторяется'),timeout=45000)
                assert page.locator('#auditXlsxDownload').is_hidden() and not rule_api
                context.remove_listener('request',rule_track)
                print('PASS invalid text-length bounds, unknown header, equivalent duplicate and stale result refused, zero API',mobile)

                # Selected-column CSV: independent Python csv.reader, lexical preservation,
                # explicit column order/format, no charge and no stale result.
                csv_api=[]
                def csv_track(req):
                    if '/api/' in req.url:csv_api.append(req.url)
                context.on('request',csv_track)
                src=p/'csv-selected.xlsx'
                w=Workbook();sh=w.active;sh.append(['Артикул','Описание','Число','Флаг'])
                sh.append(['000012','Кириллица; "кавычки", строка\nвторая',-12.125,True])
                sh.append(['000013','  пробелы  ',0,False])
                sh.append([None,'невыбранное значение',None,None])
                for i in range(4,500):sh.append([f'{i:06d}',f'строка {i}',i+0.25,False])
                w.save(src)
                before=hashlib.sha256(src.read_bytes()).hexdigest()
                data=list(load_workbook(src).active.values)
                def lexical(v):
                    if v is None:return ''
                    if isinstance(v,bool):return 'TRUE' if v else 'FALSE'
                    return str(v)
                def prepare_csv(src,cols,sep):
                    set_inputs(page,'csvout',[src])
                    page.locator('#csvCols').fill('\n'.join(cols))
                    page.locator('#csvSep').select_option(sep)
                    page.locator('#run').click()
                for sep in (';',','):
                    columns=['Флаг','Артикул','Число'];indices=[data[0].index(c) for c in columns]
                    prepare_csv(src,columns,sep)
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                    assert page.locator('#csvControls').is_visible() and page.locator('#csvDownload').is_disabled()
                    assert page.locator('#checkoutControls').is_hidden() and page.locator('#download').is_disabled()
                    page.evaluate("document.querySelector('#reviewed').checked=true;document.querySelector('#pay').disabled=false;document.querySelector('#pay').click()")
                    page.locator('#csvReviewed').check()
                    with page.expect_download() as ev:page.locator('#csvDownload').click()
                    dest=folder/ev.value.suggested_filename;ev.value.save_as(dest)
                    raw=dest.read_bytes();assert raw.startswith(b'\xef\xbb\xbf') and raw.endswith(b'\r\n')
                    with dest.open(encoding='utf-8-sig',newline='') as f:got=list(csv.reader(f,delimiter=sep))
                    assert got==[[lexical(row[i]) for i in indices] for row in data]
                    assert len(got)==len(data) and got[3]==['','',''] and got[1]==['TRUE','000012','-12.125']
                    assert hashlib.sha256(src.read_bytes()).hexdigest()==before
                    page.locator('#csvCols').fill('Описание\nАртикул')
                    assert page.locator('#csvControls').is_hidden() and page.locator('#csvDownload').is_disabled()
                    page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                    page.locator('#csvReviewed').check()
                    with page.expect_download() as ev:page.locator('#csvDownload').click()
                    ev.value.save_as(dest)
                    with dest.open(encoding='utf-8-sig',newline='') as f:got=list(csv.reader(f,delimiter=sep))
                    assert got==[[lexical(row[i]) for i in (1,0)] for row in data]
                    page.locator('#csvSep').select_option(',' if sep==';' else ';')
                    assert page.locator('#csvControls').is_hidden() and page.locator('#csvDownload').is_disabled()
                print('PASS selected CSV independent reader, two separators, 499 rows, leading zero/sign/boolean/quote/newline, empty projection and stale changes',mobile)
                badfiles=[]
                for i,(v,fmt) in enumerate([('=SUM(A1:A2)',None),('  +cmd',None),('@foo',None),(12.5,'0.00'),(datetime(2026,12,31),None)]):
                    w=Workbook();sh=w.active;sh.append(['Код','Значение']);sh.append(['0001',v])
                    if i==0:sh['B2'].data_type='s'
                    if fmt:sh['B2'].number_format=fmt
                    bad=p/f'csv-bad-{i}.xlsx';w.save(bad);badfiles.append(bad)
                w=Workbook();sh=w.active;sh.append(['Код','Значение']);sh.append(['0001',1]);sh.append(['0002',2]);sh.row_dimensions[3].hidden=True
                bad=p/'csv-hidden.xlsx';w.save(bad);badfiles.append(bad)
                for bad in badfiles:
                    prepare_csv(bad,['Код','Значение'],';')
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#csvControls').is_hidden() and page.locator('#csvDownload').is_disabled() and page.locator('#download').is_disabled()
                for cols in (['Артикул','Несуществующий'],['Артикул','Артикул'],['Артикул']):
                    prepare_csv(src,cols,';')
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#csvControls').is_hidden() and page.locator('#csvDownload').is_disabled()
                assert not csv_api,csv_api
                context.remove_listener('request',csv_track)
                print('PASS selected CSV formula-like text/format/date/hidden rows/ambiguous headers blocked and no API',mobile)

                # Independent exact whole-row deduplication with every source coordinate.
                dedup_api=[]
                def dedup_track(req):
                    if '/api/' in req.url:dedup_api.append(req.url)
                context.on('request',dedup_track)
                for f in ['dedup-mixed.xlsx','dedup-max.xlsx','audit-clean.xlsx','audit-literal.xlsx']:
                    src=p/f;before=hashlib.sha256(src.read_bytes()).hexdigest()
                    data=list(load_workbook(src).active.values)
                    seen={};unique=[];duplicate=[];blanks=[]
                    for i,row in enumerate(data[1:],2):
                        if all(v is None or v=='' for v in row):
                            blanks.append((i,));continue
                        ident=tuple((type(v),v) for v in row)
                        if ident in seen:duplicate.append((*row,i,seen[ident]))
                        else:unique.append((*row,i));seen[ident]=i
                    set_inputs(page,'dedup',[src]);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
                    assert page.locator('#dedupDownload').is_visible(),page.locator('#status').inner_text()
                    assert page.locator('#checkoutControls').is_hidden()
                    page.evaluate("document.querySelector('#reviewed').checked=true;document.querySelector('#pay').disabled=false;document.querySelector('#pay').click()")
                    page.wait_for_timeout(50);assert not dedup_api,dedup_api
                    with page.expect_download() as ev:page.locator('#dedupDownload').click()
                    dest=folder/ev.value.suggested_filename;ev.value.save_as(dest)
                    wb=load_workbook(dest)
                    assert wb.sheetnames==['Оставлено','Дубли','Пустые строки','Контроль']
                    def typed(rows):return [tuple((type(v),v) for v in row) for row in rows]
                    assert typed(list(wb['Оставлено'].values)[1:])==typed(unique)
                    assert typed(list(wb['Дубли'].values)[1:])==typed(duplicate)
                    assert list(wb['Пустые строки'].values)[1:]==blanks
                    count=dict(list(wb['Контроль'].values)[1:])
                    assert count['Всего учтено строк']==len(data)-1
                    assert count['Оставлено']==len(unique) and count['Точные дубли']==len(duplicate) and count['Пустые строки']==len(blanks)
                    assert all(cell.data_type!='f' and cell.hyperlink is None for sh in wb for row in sh.iter_rows() for cell in row)
                    assert hashlib.sha256(src.read_bytes()).hexdigest()==before
                    page.locator('#files').set_input_files(str(p/('dedup-mixed.xlsx' if f=='audit-clean.xlsx' else 'audit-clean.xlsx')))
                    expect(page.locator('#dedupDownload')).to_be_hidden();expect(page.locator('#reviewPanel')).to_be_hidden()
                for f in ['audit-oversize.xlsx','audit-formatted-key.xlsx','slides-hidden-row.xlsx','slides-hidden-col.xlsx','formula.xlsx','multi.xlsx','hidden.xlsx']:
                    set_inputs(page,'dedup',[p/f]);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:'),timeout=45000)
                    assert page.locator('#dedupDownload').is_hidden()
                context.route('**/spreadsheet-worker.js',audit_slow)
                set_inputs(page,'dedup',[p/'dedup-max.xlsx'])
                with page.expect_event('worker',timeout=15000):page.locator('#run').click()
                page.locator('#cancelRun').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Обработка отменена'))
                page.wait_for_timeout(2200);assert page.locator('#dedupDownload').is_hidden()
                context.unroute('**/spreadsheet-worker.js',audit_slow)
                page.locator('#run').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                assert page.locator('#dedupDownload').is_visible() and not dedup_api
                context.remove_listener('request',dedup_track)
                print('PASS whole row deduplication with exact types and all source rows retained, empty/maximum/literal fixtures, seven refusals, cancellation/retry/stale, no API',mobile)

                # OCR is actual local Tesseract, not mocked. Recognized numeric identifiers and corrected output are independently reopened.
                gold_ocr=json.loads((p/'ocr-truth.json').read_text(encoding='utf-8'))
                api=[];requests=[]
                def ocr_track(r):
                    requests.append(r.url)
                    if '/api/' in r.url:api.append(r.url)
                context.on('request',ocr_track)
                set_inputs(page,'ocr',[p/'ocr-photo.jpg'])
                with page.expect_event('worker',timeout=30000) as ev:page.locator('#run').click()
                assert '/ocr-vendor/worker.min.js' in ev.value.url
                page.locator('#cancelRun').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Обработка отменена'))
                page.wait_for_timeout(1000)
                assert page.locator('#reviewPanel').is_hidden() and page.locator('#ocrDownload').is_disabled()
                for fname,npages in [('ocr-photo.jpg',1),('ocr-scan.pdf',2)]:
                    set_inputs(page,'ocr',[p/fname])
                    source_hash=hashlib.sha256((p/fname).read_bytes()).hexdigest()
                    page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^(OCR подготовлен|Остановлено:)'),timeout=240000)
                    assert page.locator('#status').inner_text().startswith('OCR подготовлен'),page.locator('#status').inner_text()
                    assert page.locator('#ocrDownload').is_disabled() and page.locator('#checkoutControls').is_hidden()
                    assert page.locator('#preview img').count()==npages
                    for pi in range(npages):
                        cells=page.locator(f'.ocr-cell[data-page="{pi}"]')
                        assert cells.count()==12,(fname,pi,cells.count())
                        actual=[cells.nth(i).input_value() for i in range(12)]
                        truth=[v for row in gold_ocr for v in row]
                        assert actual[3:]==truth[3:],(fname,pi,actual)
                        print('OCR actual headers',fname,mobile,pi,actual[:3])
                        # Deliberately change one header and then correct all three if OCR misread them.
                        page.locator('#ocrReviewed').check()
                        cells.nth(0).fill('Временная ошибка')
                        assert not page.locator('#ocrReviewed').is_checked() and page.locator('#ocrDownload').is_disabled()
                        for i in range(3):cells.nth(i).fill(truth[i])
                    page.locator('#ocrReviewed').check()
                    with page.expect_download(timeout=15000) as ev:page.locator('#ocrDownload').click()
                    out=folder/ev.value.suggested_filename;ev.value.save_as(out)
                    for pi in range(npages):
                        rows=vals(out,'Стр '+str(pi+1));assert rows==[tuple(row) for row in gold_ocr],rows
                        assert load_workbook(out)['Стр '+str(pi+1)]['A2'].data_type=='s'
                    assert 'OCR;' in str(vals(out,'Проверка')[1])
                    assert hashlib.sha256((p/fname).read_bytes()).hexdigest()==source_hash
                set_inputs(page,'ocr',[p/'ocr-oversize.png']);page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:.*20 мегапикселей'),timeout=45000)
                assert page.locator('#reviewPanel').is_hidden()
                set_inputs(page,'ocr',[p/'ocr-blank.png']);page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Остановлено:.*не нашёл'),timeout=240000)
                assert page.locator('#reviewPanel').is_hidden()
                assert not api,api
                assert any('/ocr-vendor/worker.min.js' in u for u in requests),requests
                context.remove_listener('request',ocr_track)
                print('PASS real local RU/EN OCR JPEG and two-page raster PDF, exact numeric cells, edit/review invalidation, XLSX readback, cancellation, blank/large refusal, zero API',mobile)

                # 24 form files with identical basenames and different identities, then repeat in reverse order.
                targets=sorted((p/'batch').glob('*/*.xlsx'))
                for pack in [targets,list(reversed(targets))]:
                    set_batch(page,p/'reference.xlsx',pack);page.locator('#run').click()
                    expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
                    assert page.locator('#reviewPanel').is_visible(),page.locator('#status').inner_text()
                    assert 'Обработано 24 файлов' in page.locator('#report').inner_text()
                    assert page.locator('#download').is_disabled()
                    confirm(page);out=save(page,folder);verify_batch(out,pack,p/'reference.xlsx')
                page.locator('#editCells').fill('B5')
                assert page.locator('#resultPanel').is_hidden() and page.locator('#run').is_disabled()
                batch_refuse(page,p/'reference.xlsx',[targets[0]],edit='B5 B2',protect='B2 B3 B4 B8',reason='пересекаются')
                batch_refuse(page,p/'reference.xlsx',[targets[0]],edit='B2',protect='B3 B4 B8',reason='идентификатор')
                batch_refuse(page,p/'reference.xlsx',[targets[0]],edit='B4',protect='B2 B3 B8',reason='обычным текстом')
                batch_refuse(page,p/'reference.xlsx',[targets[0],p/'missing-cell.xlsx'],reason='отсутствует')
                batch_refuse(page,p/'reference.xlsx',[targets[0],p/'formula-edit.xlsx'],reason='формула')
                batch_refuse(page,p/'reference.xlsx',[targets[0],p/'multi-form.xlsx'],reason='один видимый лист')
                print('PASS 24 XLSX by reference twice with unique IDs, same filenames, exact untouched ZIP parts/styles/formulas and six refusals',mobile)
                shared_targets=[p/'shared-target1.xlsx',p/'shared-target2.xlsx']
                set_batch(page,p/'shared-reference.xlsx',shared_targets);page.locator('#run').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^(Результат подготовлен|Остановлено:)'),timeout=45000)
                assert page.locator('#reviewPanel').is_visible(),page.locator('#status').inner_text()
                confirm(page);out=save(page,folder);verify_batch(out,shared_targets,p/'shared-reference.xlsx')
                print('PASS real shared-string XLSX from independent writer, exact text and count only update',mobile)
                # Real dedicated worker under deterministic injected delay, explicitly terminate and repeat.
                def slow_worker(route):
                    response=route.fetch()
                    body=response.text()+"\nconst originalHandler=self.onmessage;self.onmessage=e=>setTimeout(()=>originalHandler(e),2500);"
                    route.fulfill(response=response,body=body)
                context.route('**/spreadsheet-worker.js',slow_worker)
                set_inputs(page,'merge',[p/'dir1'/'одинаковый.xlsx',p/'dir2'/'одинаковый.xlsx'])
                with page.expect_event('worker',timeout=15000) as ev:page.locator('#run').click()
                wk=ev.value;assert wk.url.endswith('/spreadsheet-worker.js'),wk.url
                stopped=[];wk.on('close',lambda *_:stopped.append(True))
                expect(page.locator('#cancelRun')).to_be_visible()
                page.locator('#cancelRun').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^Обработка отменена'))
                page.wait_for_timeout(2800)
                assert stopped and not any(w.url.endswith('/spreadsheet-worker.js') for w in page.workers)
                assert page.locator('#reviewPanel').is_hidden() and page.locator('#download').is_disabled() and page.locator('#run').is_enabled()
                assert 'Обработка отменена' in page.locator('#status').inner_text()
                context.unroute('**/spreadsheet-worker.js',slow_worker)
                with page.expect_event('worker',timeout=15000) as ev2:page.locator('#run').click()
                assert ev2.value.url.endswith('/spreadsheet-worker.js')
                expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                assert page.locator('#cancelRun').is_hidden();confirm(page);out=save(page,folder)
                assert [(r[0],r[1]) for r in vals(out,'Свод')[1:]]==[('0001',0),('0002',11),('0003',-2),('0002',22),('0004',33)]
                print('PASS real spreadsheet worker termination on cancel, no stale output after delay, repeat exact',mobile)
                # Simulate loss of the successful pay response, after the mock server accepted it.
                check_prepared(page,'word',[p/'article.docx']);paid=[]
                def lost_pay(route):
                    response=route.fetch();assert response.status==200
                    paid.append(response.json()['receipt']);route.abort('failed')
                page.route('**/api/pay',lost_pay);page.locator('#reviewed').check();page.locator('#pay').click()
                expect(page.locator('#status')).to_have_text(re.compile(r'^TEST-заказ пока не подтверждён'),timeout=15000)
                assert len(paid)==1 and page.locator('#download').is_disabled()
                page.unroute('**/api/pay',lost_pay);restart_server();page.locator('#pay').click()
                expect(page.locator('#resultPanel')).to_be_visible(timeout=15000)
                assert paid[0][:12] in page.locator('#receipt').inner_text()
                out=save(page,folder);assert doc_content(out)==doc_content(p/'article.docx')
                print('PASS lost successful TEST pay response plus real server restart, idempotent repeat same receipt, exact file',mobile)
                check_prepared(page,'word',[p/'article.docx']);confirm(page);page.locator('#files').set_input_files(str(p/'media.docx'))
                assert page.locator('#resultPanel').is_hidden() and page.locator('#download').is_disabled()
                page.locator('#run').click();expect(page.locator('#status')).to_have_text(re.compile(r'^Результат подготовлен'),timeout=45000)
                assert page.locator('#download').is_disabled();confirm(page);out=save(page,folder);assert doc_content(out)==doc_content(p/'media.docx')
                # Separate tabs: a paid order for the second tab must not unlock an unreviewed first result.
                check_prepared(page,'word',[p/'article.docx'])
                page2=context.new_page();page2.goto(BASE)
                check_prepared(page2,'word',[p/'media.docx']);confirm(page2)
                second=page2.locator('#receipt').inner_text();out2=save(page2,folder)
                assert doc_content(out2)==doc_content(p/'media.docx')
                assert page.locator('#download').is_disabled() and page.locator('#resultPanel').is_hidden()
                confirm(page);first=page.locator('#receipt').inner_text();out1=save(page,folder)
                assert first!=second and doc_content(out1)==doc_content(p/'article.docx')
                page2.close()
                print('PASS two tabs isolated TEST orders, distinct receipts and exact downloads, no cross-unlock',mobile)

                assert not external,external;assert not errors,errors;assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
                print('PASS stale-result protection, no external requests, no pageerrors, layout',mobile)
                context.close()
            browser.close()
        print('ALL QA GROUPS PASS, desktop + mobile; synthetic fixtures only')
    finally:
        server.terminate()
        try:server.wait(5)
        except subprocess.TimeoutExpired:server.kill()
        print(server.stdout.read().decode(errors='replace')[-1000:]);state_tmp.cleanup()
if __name__=='__main__':main()

