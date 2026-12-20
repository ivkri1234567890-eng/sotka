import os
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1] if len(sys.argv)>1 else Path(__file__).resolve().parents[1]).resolve()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM'))
 page=b.new_page(viewport={'width':390,'height':844},has_touch=True,is_mobile=True)
 js=[]
 page.on('pageerror',lambda e:js.append(str(e)))
 page.set_content("""<meta name="viewport" content="width=device-width, initial-scale=1"><div id="target"></div><script>
 const geo=()=>({segments:[{length:4,at(t){return [4*t,0]}}]}),wlen=()=>4,inwardN=()=>[0,1];
 const planPrims=()=>({closed:false,walls:[],ops:[],sp:[]}),corners27=()=>({left:1,right:2}),leftIsStart27=()=>true;
 const esc=s=>String(s??'').replace(/[<>"&]/g,''),measuredCornerHeights=()=>[2700,2700];
 let n=20;const uid=()=>String(++n),save=()=>true,render=()=>{},toast=()=>{};
 const pr={rooms:[{id:'room',name:'Ванная',walls:[{engKey:'A'}],rads:[{id:'rd',wall:1,offset:2,w:.6}]}],
 engineering:[{id:'source',room:'room',group:'water',type:'ХВС',route:'vertical',wallKey:'A',surface:'Стена',offsetRef:'edge',edgeOffset:.48,diameter:.04,pipeEdge:.02,name:'Стояк ХВС'}]};
 const P=()=>pr;
 </script>""")
 page.add_script_tag(path=str(root/'engineering.js'))
 form=page.locator('dialog[open]')
 def f(key):return form.locator('[name="'+key+'"]')
 page.evaluate('Eng.editor(pr,pr.engineering[0])')
 f('hasMeter').check()
 f('meterBottom').fill('650');f('meterProjection').fill('110')
 form.get_by_role('button',name='Сохранить').click()
 assert page.evaluate('pr.engineering[0].hasMeter===true&&pr.engineering[0].meterBottom===.65&&pr.engineering[0].meterProjection===.11')
 page.evaluate("Eng.editor(pr,{room:'room',wallIndex:0,group:'heat',type:Eng.horizontalType})")
 assert f('pipeMode').input_value()=='linked'
 assert f('edgeOffset').count()==0
 f('pipeRiserId').select_option('source')
 f('pipeTo').select_option('rad:rd')
 assert '1480 мм' in form.get_by_role('status').inner_text()
 for key,value in [('heightEdge','210'),('pipeEdge','35'),('diameter','20')]:f(key).fill(value)
 form.get_by_role('button',name='Сохранить').click()
 assert page.evaluate("pr.engineering.length===2 && !Object.hasOwn(pr.engineering[1],'width') && Math.abs(Eng.horizontalSegment(pr,pr.engineering[1]).width-1.48)<1e-8")
 page.evaluate("Eng.editor(pr,pr.engineering[1])")
 f('pipeMode').select_option('manual')
 assert f('edgeOffset').count()==1 and f('width').count()==1
 form.get_by_role('button',name='Отмена').click()
 assert not js,js
 print('PASS Chromium: add/edit water meter, linked pipe calculation and save, manual fallback')
