from pathlib import Path
import json
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.pagesizes import A4,landscape
out=Path('synthetic');out.mkdir(exist_ok=True)
pdfmetrics.registerFont(TTFont('DVS','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
cases=[]
# 20 synthetic non-client PDF documents; 5 records each, unique non-real identifiers.
for i in range(20):
 mode=['ruled','borderless','nested','sections'][i//5]
 path=out/f'{i+1:02d}-{mode}.pdf'
 c=canvas.Canvas(str(path),pagesize=landscape(A4))
 width,height=landscape(A4);x=[42,145,360,575,665,785]
 heads=['Артикул','VIN','Наименование','Количество','Цена']
 rows=[]
 c.setFont('DVS',12);c.drawString(x[0]+4,550,'Синтетический прайс № '+str(i+1))
 c.setFont('DVS',9)
 y=500
 def textrow(vals,y):
  for col,val in zip(x,vals):
   if val: c.drawString(col+4,y,str(val))
 def rule(y): c.line(x[0],y,x[-1],y)
 if mode=='nested':
  rule(y+16);c.drawString(x[0]+4,y,'Идентификаторы');c.drawString(x[3]+4,y,'Стоимость и наличие');y-=21
 textrow(heads,y)
 if mode!='borderless':rule(y+12);rule(y-7)
 y-=24
 for j in range(5):
  if mode=='sections' and j in (0,3):
   c.drawString(x[0]+4,y,'Раздел '+str(1+j//3));y-=20
  r=[f'{i+1:03d}{j+1:04d}',f'TEST{i+1:04d}{j+1:09d}',f'Деталь № {i+1}-{j+1}',str((i+1)*3+j+1),f'{2000+i*101+j*17},50']
  rows.append(r);textrow(r,y)
  if mode!='borderless':rule(y-7)
  y-=24
 if mode in ('ruled','nested','sections'):
  for xx in x:c.line(xx,y+17,xx,507 if mode=='nested' else 512)
 c.setFont('DVS',8);c.drawString(x[0]+4,y-10,'Данные вымышленные; не коммерческий документ.')
 c.save()
 cases.append(dict(file=path.name,mode=mode,rows=rows))
(out/'expected.json').write_text(json.dumps(cases,ensure_ascii=False),encoding='utf8')
print('Generated',len(cases),'PDFs /',sum(len(x['rows']) for x in cases),'rows')
