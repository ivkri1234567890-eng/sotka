import os,subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
ROOT=Path(__file__).resolve().parents[2]
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*_): pass
with ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(ROOT))) as srv:
 Thread(target=srv.serve_forever,daemon=True).start()
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM'))
  c=b.new_context(viewport={'width':393,'height':852},has_touch=True,is_mobile=True,service_workers='block')
  c.add_init_script("window.Native={load:()=>localStorage.getItem('zs:db'),save:s=>{localStorage.setItem('zs:db',s);return true}};")
  p=c.new_page();p.set_default_timeout(10000);errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
  p.goto(f'http://127.0.0.1:{srv.server_port}/zamer/')
  p.evaluate("""()=>{const r={id:'ru',name:'Тестовые откосы',walls:[3.011,2.7,3.011,2.7].map((len,i)=>({len,t:i?90:0})),h:2.7,ops:[],points:[],fin:{}};DB.projects=[{id:'p',name:'Тест',rooms:[r]}];R={view:'room',pid:'p',rid:'ru',tab:'rooms'};UI.step28='window';render()}""")
  p.get_by_role('button',name='+ Окно',exact=True).click()
  p.locator('[data-a=pewall][data-i="1"]').click()
  def enter(k,v):
   loc=p.locator(f'[data-pe={k}]');loc.fill(str(v));loc.dispatch_event('change')
  enter('fl',837);enter('fr',854)
  assert abs(p.evaluate('RM().ops[0].w')-1.320)<1e-8
  assert '1320 мм' in p.locator('[data-window-result]').inner_text()
  assert p.evaluate('RM().ops[0].windowSurvey.frameW') is None
  enter('checkW',1308)
  assert p.locator('[data-window-frame]').evaluate('el=>el.open')
  assert 'Разница: 12 мм' in p.locator('[data-window-result]').inner_text()
  assert p.get_by_text('Проверить плоскость / размеры рамы',exact=True).count()==1
  assert p.evaluate("ProDocs.diagnostics(P()).measurements.some(x=>x.tasks.some(t=>t.field==='checkW'))")
  enter('frameW',1308);enter('frameH',1420);enter('h',1460)
  assert p.evaluate('RM().ops[0].windowSurvey.frameH')==1.42
  assert p.evaluate('RM().ops[0].h')==1.46
  assert not p.evaluate("ProDocs.diagnostics(P()).measurements.some(x=>x.tasks.some(t=>t.field==='checkW'))")
  assert p.evaluate("validateBackup(JSON.parse(localStorage.getItem('zs:db')));true")
  pdf=bytes(p.evaluate('async()=>[...await ProDocs.proPdfBytes(P())]'))
  text=subprocess.run(['pdftotext','-layout','-','-'],input=pdf,check=True,stdout=subprocess.PIPE).stdout.decode()
  assert '1320 × 1460' in text and '1308 × 1420' in text,text[:1400]
  assert '1308×1420' in p.evaluate("new TextDecoder().decode(ProDocs.elevationDXF(P(),RM()))")
  before=p.evaluate('JSON.stringify(RM().ops[0])')
  enter('fr',2180)
  assert p.evaluate('JSON.stringify(RM().ops[0])')==before
  assert 'Размеры не сходятся' in p.locator('#toast').inner_text()
  p.reload()
  stored=p.evaluate('DB.projects[0].rooms[0].ops[0]')
  assert round(stored['w']*1000)==1320 and stored['windowSurvey']['frameW']==1.308 and stored['windowSurvey']['frameH']==1.42
  assert not errors,errors
  print('PASS: 3011 − 837 − 854 = 1320; automatic 12 mm check step; independent frame 1308×1420; PDF/DXF; invalid chain rejected; reload')
  b.close()
