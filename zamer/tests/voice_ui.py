import os
from playwright.sync_api import sync_playwright
from pathlib import Path
src=(Path(__file__).resolve().parents[1]/'voice-measure.js').read_text()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('ZAMER_CHROMIUM'))
 c=b.new_context(viewport={'width':393,'height':852},has_touch=True,is_mobile=True)
 p=c.new_page();p.set_default_timeout(10000);errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
 p.route('https://fixture.invalid/',lambda route:route.fulfill(content_type='text/html',body='<html><body><main><div><input id="wlen" placeholder="Длина стены, мм"><button type="button" data-zvoice="wlen">Микрофон</button></div></main></body></html>'))
 p.add_init_script("""Object.defineProperty(window,'SpeechRecognition',{value:class{start(){queueMicrotask(()=>{this.onresult({results:[[{transcript:'два метра девятьсот шестьдесят миллиметров'}]]});this.onend();});}stop(){}abort(){}}});""")
 p.on('dialog',lambda d:d.accept())
 p.goto('https://fixture.invalid/')
 p.add_script_tag(content=src)
 field=p.locator('#wlen')
 assert field.input_value()==''
 p.click('[data-zvoice=wlen]')
 assert field.input_value()==''
 p.get_by_role('button',name='Отмена',exact=True).click()
 assert field.input_value()==''
 p.click('[data-zvoice=wlen]')
 p.get_by_role('button',name='Вставить',exact=True).click()
 assert field.input_value()=='2960'
 p.evaluate("const x=document.getElementById('wlen');x.value='';x.placeholder='Длина, м'")
 p.click('[data-zvoice=wlen]')
 p.get_by_role('button',name='Вставить',exact=True).click()
 assert field.input_value()=='2.96' and not errors,errors
 print('PASS: mobile browser with simulated recognition — cancel, preview, confirm, mm/metre UI compatibility')
