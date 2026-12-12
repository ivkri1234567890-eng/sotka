"""Independent checks of actual PDF/DXF output of common_walls.cjs (ezdxf, PyMuPDF)."""
import sys
from pathlib import Path
from collections import Counter
import ezdxf
import fitz

root = Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).parent/'common-out'
cases = ['unknown','partial','near-separate','known','door','opening-conflict','passage','one-sided-passage','one-sided-door','one-sided-partial','one-sided-near-separate','one-sided-measured','one-sided-wrong-link','ambiguous']
models = {}
for name in cases:
    d = ezdxf.readfile(root/(name+'.dxf'))
    a = d.audit()
    assert not a.errors and not a.fixes and d.units == 4, name
    m = models[name] = d.modelspace()
    assert all(e.dxf.start.z == e.dxf.end.z == 0 and not e.dxf.start.isclose(e.dxf.end) for e in m.query('LINE'))
    assert all(e.dxf.elevation == 0 for e in m.query('LWPOLYLINE'))
    with fitz.open(root/(name+'.pdf')) as pdf:
        assert len(pdf)>2 and all(p.rect.width>0 for p in pdf)
        t=pdf[1].get_text()
        if name in ('unknown','partial','door','passage'): assert 'толщина не измерена' in t,name
        if name in ('near-separate','opening-conflict','ambiguous'): assert 'Требует привязки' not in t and 'Предварительный обмер' not in pdf[0].get_text(),name
    print('PASS',name,'PDF extraction and DXF structure, XY and mm')

def segments(name,x):
    found=[]
    for e in models[name].query('*[layer=="WALLS_INNER"]'):
        pts=([e.dxf.start,e.dxf.end] if e.dxftype()=='LINE' else list(e.get_points('xy')) if e.dxftype()=='LWPOLYLINE' else [])
        for a,b in zip(pts,pts[1:]):
            if abs(a[0]-x)<.01 and abs(b[0]-x)<.01:
                y1,y2=sorted([-a[1],-b[1]])
                if y2-y1>.01: found.append((round(y1,3),round(y2,3)))
    return sorted(found)
assert segments('unknown',4000)==[(0,3000)]
assert segments('partial',4000)==[(0,1000),(1000,2000),(2000,3000)]
assert segments('door',4000)==[(0,1000),(1800,3000)]
assert segments('passage',4000)==[(0,1000),(1800,3000)]
assert segments('near-separate',4000)==[(0,3000)] and segments('near-separate',4120)==[(0,3000)]
assert segments('one-sided-passage',4000)==[(0,1000),(1800,3000)]
assert segments('one-sided-door',4000)==[(0,1000),(1800,3000)]
assert segments('one-sided-partial',4000)==[(0,1000),(1000,1100),(1900,2000),(2000,3000)]
assert segments('one-sided-near-separate',4120)==[(0,3000)]
assert segments('one-sided-measured',4000)==[(0,1000),(1800,3000)] and segments('one-sided-measured',4120)==[(0,1000),(1800,3000)]
assert len(models['one-sided-passage'].query('*[layer=="OPENINGS"]'))==0
assert len(models['one-sided-door'].query('*[layer=="OPENINGS"]'))==2
assert segments('known',4000)==[(0,3000)] and segments('known',4120)==[(0,3000)]
assert len(models['door'].query('*[layer=="OPENINGS"]'))==2
assert len(models['passage'].query('*[layer=="OPENINGS"]'))==0

# No hatch covering a common unknown span; one measured band in known case.
def bands(name):
    spans=[]
    for h in models[name].query('HATCH[layer=="WALLS_HATCH"]'):
        for p in h.paths:
            pts=p.vertices
            xs=[v[0] for v in pts]; ys=[v[1] for v in pts]
            if min(ys)<-1500<max(ys) and min(xs)<4060<max(xs):
                spans.append((min(xs),max(xs)))
    return spans
assert bands('unknown')==[] and bands('near-separate')==[]
assert bands('known')==[(4000,4120)]
print('PASS extracted common line lengths, 800 mm gaps, one door symbol, no leaf in passage, and single measured 120 mm hatch')
