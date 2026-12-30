from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
URL='https://ivkri1234567890-eng.github.io/smu-erp/'
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='chrome')
 for label,w,h in [('desktop',1280,900),('mobile',390,844)]:
  c=b.new_context(viewport={'width':w,'height':h},service_workers='block',has_touch=(label=='mobile'))
  page=c.new_page();errors=[];page.on('pageerror',lambda e: errors.append(type(e).__name__))
  def restrict(r):
   if r.request.method=='GET' and urlparse(r.request.url).netloc=='ivkri1234567890-eng.github.io': r.continue_()
   else:r.abort()
  page.route('**/*',restrict)
  resp=page.goto(URL,wait_until='domcontentloaded');assert resp.status==200
  ctas=page.locator("a[href^='https://t.me/smu_erp_diag_bot?start=']")
  assert ctas.count()==7
  expected={'site':3,'site_calc':2,'site_demo':1,'site_price':1}; actual={}
  for a in ctas.all():
   href=a.get_attribute('href');key=href.split('start=')[1];actual[key]=actual.get(key,0)+1;pass
  assert actual==expected,(label,actual)
  assert sum(a.is_visible() for a in ctas.all())>=5
  # Navigate only the internal anchors, never to Telegram or VK.
  for target in ['#vozmozhnosti','#kak','#cena']:
   assert page.locator(target).count()==1
   link=page.locator(f'a[href="{target}"]')
   if link.count() and link.first.is_visible():link.first.click(); assert page.evaluate('location.hash')==target
  assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+2') and not errors
  print(label,'7 CTA targets, internal anchors, no pageerror/overflow PASS; no messages sent',flush=True)
  c.close()
 b.close()
