"""Independent output validation: python -m pip install ezdxf pymupdf; run after cad_stress.cjs."""
import sys, json, zipfile, hashlib, collections, csv, io
from decimal import Decimal
from pathlib import Path
from xml.etree import ElementTree as ET
import ezdxf
import fitz

root=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).parent/'cad-out'
pdf=fitz.open(root/'pro.pdf')
assert len(pdf)==23
assert '0,9–1,2 м' in pdf[0].get_text()
assert 'Предварительный обмер' not in pdf[0].get_text()
assert all('ВЕДОМОСТЬ ДОЗАМЕРОВ' not in p.get_text() and 'КОНТРОЛЬ:' not in p.get_text() for p in pdf)
with fitz.open(root/'checklist.pdf') as qa_pdf:
    assert 'ВЕДОМОСТЬ ДОЗАМЕРОВ И УТОЧНЕНИЙ' in qa_pdf[0].get_text()
    assert any('15 мм' in p.get_text() for p in qa_pdf)
assert all('Обмерный план помещения' in pdf[i].get_text() and 'Экспликация инженерных точек' not in pdf[i].get_text() for i in range(2,7))
assert all('План электрики и освещения' in pdf[i].get_text() for i in range(15,20))
assert all('План инженерных коммуникаций' in pdf[i].get_text() for i in range(20,23))
assert all(abs(p.rect.width-420*72/25.4)<.1 and abs(p.rect.height-297*72/25.4)<.1 for p in pdf)
assert all(not p.get_images() and '\ufffd' not in p.get_text() for p in pdf)
assert '25.64' in pdf[0].get_text() and '25,64' in pdf[2].get_text()

required={'WALLS_INNER','WALLS_HATCH','DIMENSIONS','HEIGHTS','OPENINGS','ENGINEERING','TEXT'}
for name in ['plan.dxf','living.dxf','living-elev.dxf']:
    d=ezdxf.readfile(root/name)
    a=d.audit()
    assert not a.errors and not a.fixes
    assert required<=set(x.dxf.name for x in d.layers)
    assert d.units==4 and d.dxfversion=='AC1021'
    assert d.layers.get('WALLS_INNER').dxf.lineweight==50
    assert d.styles.has_entry('STANDARD')
    lines=d.modelspace().query('LINE')
    assert all(not e.dxf.start.isclose(e.dxf.end) and e.dxf.start.z==e.dxf.end.z==0 for e in lines)
    c=collections.Counter((e.dxf.layer,tuple(sorted([tuple(e.dxf.start),tuple(e.dxf.end)]))) for e in lines)
    assert max(c.values(),default=1)==1
    print(name,len(d.modelspace()),'entities, CRC-independent DXF audit PASS')
ET.parse(root/'multi.svg')
with zipfile.ZipFile(root/'package.zip') as z:
    assert z.testzip() is None
    m=json.loads(z.read('manifest.json'))
    assert all(hashlib.sha256(z.read(n)).hexdigest()==v['sha256'] for n,v in m['files'].items())
    assert len(json.loads(z.read('project.json'))['projects'][0]['rooms'])==5
    assert json.loads(z.read('documents/qa.json'))['status']=='draft'
    assert z.read('documents/drawings.pdf')[:4]==b'%PDF'
    assert len([n for n in z.namelist() if n.startswith('documents/drawings/sheet-') and n.endswith('.svg')])==len(pdf)
    for n in z.namelist():
        if n.endswith('.svg'): ET.fromstring(z.read(n))
estimate=fitz.open(root/'estimate.pdf')
combined=fitz.open(root/'combined.pdf')
assert len(estimate)==6 and len(combined)==len(pdf)+len(estimate)
assert all(not p.get_images() and '\ufffd' not in p.get_text() for p in estimate)
assert all(combined[i].get_text()==pdf[i].get_text() for i in range(len(pdf)))
assert all(combined[len(pdf)+i].get_text()==p.get_text() for i,p in enumerate(estimate))
assert 'СМЕТА' in estimate[0].get_text() and 'ПРЕДВАРИТЕЛЬНО' in estimate[0].get_text()
data=json.loads((root/'estimate-totals.json').read_text())
rows=list(csv.reader(io.StringIO((root/'estimate.csv').read_text(encoding='utf-8-sig')),delimiter=';'))
dec=lambda v: Decimal(v.replace(',','.'))
line_rows=[r for r in rows[1:] if r[1]!='Объект' and r[2] in ('Работы','Материалы')]
assert len(line_rows)==data['lines']
assert sum(dec(r[-1]) for r in line_rows)==Decimal(str(data['sub']))
for label,value in [('ИТОГО',data['total']),('Работы',data['w']),('Материалы',data['m'])]:
    r=next(r for r in rows if r[1]=='Объект' and r[2]==label)
    assert dec(r[-1])==Decimal(str(value))
    assert f'{value:.2f}'.replace('.',',') in estimate[0].get_text()
with zipfile.ZipFile(root/'estimate-package.zip') as z:
    assert z.testzip() is None
    m=json.loads(z.read('manifest.json'))
    assert all(hashlib.sha256(z.read(n)).hexdigest()==v['sha256'] for n,v in m['files'].items())
    assert z.read('documents/estimate.csv')==(root/'estimate.csv').read_bytes()
    assert z.read('documents/estimate.pdf')==(root/'estimate.pdf').read_bytes()
    assert len(fitz.open(stream=z.read('documents/drawings.pdf'),filetype='pdf'))==23
print('PDF (23 drawing sheets, separate internal checklist + 6 estimate sheets), CSV totals, SVG, DXF and ZIP SHA-256 PASS')
