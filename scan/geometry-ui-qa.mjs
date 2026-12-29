// Local synthetic web UI only. Never requests the live account or external APIs.
// The authenticated shell is not under test: local fixture server returns empty
// gate.js and hub.js (production files unchanged), all scan HTML/three are real.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium,devices} from 'playwright';
const html=await readFile(new URL('./index.html',import.meta.url));
const three=await readFile(new URL('./lib/three.min.js',import.meta.url));
const server=createServer((req,res)=>{
 let path=new URL(req.url,'http://127.0.0.1').pathname;
 if(path==='/sotka/scan/'){res.setHeader('content-type','text/html; charset=utf-8');return res.end(html);}
 if(path==='/sotka/scan/lib/three.min.js'){res.setHeader('content-type','text/javascript');return res.end(three);}
 if(['/sotka/gate.js','/sotka/hub.js'].includes(path)){res.setHeader('content-type','text/javascript');return res.end('// synthetic fixture shell, no live data');}
 res.statusCode=404;res.end();
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/sotka/scan/';
const R=[[0,0],[4,0],[4,3],[0,3]],door={type:'door',wall:0,offset:0.6,w:0.9,h:2.1,sill:null};
const room=(name,corners=R,extra={})=>({name,corners,h:2.7,ops:[door],...extra});
const scan=(id,rooms)=>({id,name:'Synthetic '+id,type:'rooms',date:Date.UTC(2026,0,1),rooms});
const fixtures=[scan('valid',[room('Room')]),scan('crossed',[room('Good'),room('Crossed',[[0,0],[4,3],[0,3],[4,0]])]),scan('missing',[room('Missing',R,{h:null})]),scan('overrun',[room('Overrun',R,{ops:[{...door,offset:3.8,w:1}]})])];
let browser;
try{
 browser=await chromium.launch({headless:true});
 for(const [label,opts] of [['desktop',{viewport:{width:1280,height:800}}],['mobile',{...devices['iPhone 13']}]]){
  const c=await browser.newContext({...opts,acceptDownloads:true,serviceWorkers:'block'});
  await c.route('**/*',route=>route.request().url().startsWith(url.replace('/sotka/scan/','/'))?route.continue():route.abort());
  await c.addInitScript(data=>{if(localStorage.getItem('scan3d:list')===null)localStorage.setItem('scan3d:list',JSON.stringify(data));},fixtures);
  const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(url);await p.locator('[data-a="open"][data-id="valid"]').waitFor();await p.waitForFunction(()=>window.__scan?.S.support!==null);
  const raw=()=>p.evaluate(()=>localStorage.getItem('scan3d:list'));
  const original=await raw();const open=async id=>{if(await p.locator('[data-a="home"]').count())await p.locator('[data-a="home"]').click();await p.locator('[data-a="open"][data-id="'+id+'"]').click();};
  const exportBtn=p.locator('[data-a="exportZamer"]');
  async function exportFile(){let [d]=await Promise.all([p.waitForEvent('download'),exportBtn.click()]);assert.match(d.suggestedFilename(),/\.json$/);return JSON.parse(await readFile(await d.path(),'utf8'));}
  await open('valid');await exportBtn.waitFor();assert.equal(await p.locator('[role=status].warn').count(),0);
  let data=await exportFile(),r=data.projects[0].rooms[0];assert.equal(data.projects.length,1);assert.deepEqual(r.walls.map(w=>w.len),[4,3,4,3]);assert.equal(r.h,2.7);assert.equal(r.ops[0].offset,0.6);assert.equal(r.ops[0].w,0.9);assert.equal(r.ops[0].wall,1);assert.equal(await raw(),original);
  let downloads=0;p.on('download',()=>downloads++);
  for(const id of ['crossed','overrun','missing']){
   await open(id);assert.ok(await p.locator('[role=status].warn').count(),id);
   let before=downloads;await exportBtn.click();await p.getByText('Выгрузка не подготовлена:',{exact:false}).waitFor();await p.waitForTimeout(300);assert.equal(downloads,before,id);assert.equal(await raw(),original,id);
  }
  // Recover missing height using the actual editable input, not a geometry mutation.
  let height=p.locator('[data-f="r.0.h"]');await height.fill('2,7');await height.press('Tab');await p.locator('[role=status].warn').waitFor({state:'detached'});
  data=await exportFile();assert.equal(data.projects[0].rooms[0].h,2.7);
  const after=JSON.parse(await raw());assert.deepEqual(after,fixtures.map(s=>s.id==='missing'?{...s,rooms:[{...s.rooms[0],h:2.7}]}:s));
  await p.reload();await p.waitForFunction(()=>window.__scan?.S.support!==null);assert.deepEqual(JSON.parse(await raw()),after);await open('missing');assert.equal(await p.locator('[role=status].warn').count(),0);
  assert.deepEqual(errors,[]);console.log('PASS '+label+': real browser save, reject invalid atomic/no download, recover height, reload; synthetic only');
  await c.close();
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
