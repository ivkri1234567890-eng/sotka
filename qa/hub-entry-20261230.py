"""Read-only, anonymous production entry smoke; no PINs, no stored data."""
from playwright.sync_api import sync_playwright
import json
BASE = "https://ivkri1234567890-eng.github.io"
PUBLIC = {"ege":"/sotka/","otchety":"/sotka/otchety/","zamer":"/sotka/zamer/","priemka":"/sotka/priemka/","scan":"/sotka/scan/","pomoshnik":"/sotka/pomoshnik/","forma":"/sotka/forma/","smu":"/smu-erp/"}
failures = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    for label, width, height in [("desktop",1280,800),("mobile",390,844)]:
        for app,path in PUBLIC.items():
            context = browser.new_context(viewport={"width":width,"height":height}, service_workers="block", is_mobile=label=="mobile", has_touch=label=="mobile")
            # No submissions, client data, third-party APIs, or account sessions.
            def route_handler(route):
                req=route.request
                if req.method in ("GET","HEAD"):
                    route.continue_()
                else:
                    route.abort()
            context.route("**/*",route_handler)
            page = context.new_page()
            errors=[]
            page.on("pageerror",lambda e: errors.append(type(e).__name__))
            try:
                resp=page.goto(BASE+path,wait_until="domcontentloaded",timeout=20000)
                page.wait_for_timeout(700)
                body=page.locator("body")
                # The real authentication overlay uses position:fixed, so the body may have zero height.
                info=body.evaluate("""el=>{const shown=e=>{if(!e)return false;const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth&&s.visibility!=='hidden'&&s.display!=='none';};const gate=document.querySelector('#sotkaGate');const locked=!!gate;const visible=locked?shown(gate)&&shown(gate.querySelector('input[type=password]'))&&shown(gate.querySelector('button[type=submit]')):shown(el)&&[...el.querySelectorAll('button,a,input')].some(shown);return {visible,locked,viewport:innerWidth,scroll:document.documentElement.scrollWidth,buttons:el.querySelectorAll('button,a,input').length,visibleText:el.innerText.trim().length>0}}""")
                result={"app":app,"viewport":label,"status":resp.status if resp else None,"body":info,"pageErrors":len(errors)}
                print("AUDIT "+json.dumps(result),flush=True)
                if not resp or resp.status!=200 or not info["visible"] or not info["visibleText"] or errors or info["scroll"]>info["viewport"]+2:
                    failures.append([app,label,"entry"])
            except Exception as e:
                print("AUDIT "+json.dumps({"app":app,"viewport":label,"error":type(e).__name__}),flush=True)
                failures.append([app,label,"navigation"])
            finally:
                context.close()
    browser.close()
print("AUDIT_SUMMARY "+json.dumps({"checked":len(PUBLIC)*2,"failures":failures}),flush=True)
if failures: raise AssertionError(failures)
