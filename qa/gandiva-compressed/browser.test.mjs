import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {encodeSnapshot} from './snapshot-codec.mjs';
import {fixture,legacyFixture,tamper} from './fixture.mjs';
const key=randomBytes(32),v1=legacyFixture(fixture(101),key),v2=encodeSnapshot(fixture(102),key,{version:2});
const files={'/gandiva/':['gandiva/index.html','text/html'], '/gandiva/app-pin.js':['gandiva/app-pin.js','text/javascript'], '/gandiva/style.css':['gandiva/style.css','text/css']};
let current=v1;
const server=createServer(async(req,res)=>{const p=new URL(req.url,'http://127.0.0.1').pathname;if(p==='/gandiva/data.enc.json'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify(current))}if(files[p]){const [file,mime]=files[p];res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store'});return res.end(await readFile(file))}res.writeHead(404);res.end()});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/gandiva/';
async function scenario(engine,name,viewport){
 const browser=await engine.launch({headless:true}),context=await browser.newContext({viewport,acceptDownloads:true}),page=await context.newPage();let errors=[];page.on('pageerror',e=>errors.push(String(e)));
 let n=0;const ok=name=>{n++;console.log('PASS',name)};
 try{
 current=v1;await page.goto(url);await page.locator('#unlockKey').fill(key.toString('base64url'));await page.locator('#unlockBtn').click();await page.locator('#workspace').waitFor({state:'visible'});
 assert.match(await page.locator('#syncText').innerText(),/101/);ok('legacy v1 key login');
 await page.locator('#newPin').fill('246810');await page.locator('#confirmPin').fill('246810');await page.locator('#pinForm button[type=submit]').click();await page.locator('#pinSetup').waitFor({state:'hidden'});ok('PIN set');
 await page.getByRole('button',{name:'Тестовая задача 1',exact:true}).click();await page.locator('[name=title]').fill('Местная правка');await page.locator('#editor button[type=submit]').click();await page.locator('#modal').waitFor({state:'hidden'});await page.getByRole('button',{name:'Местная правка',exact:true}).waitFor();ok('local edit saved');
 const e=await page.evaluate(()=>JSON.parse(localStorage.getItem('gandiva:local:v1:edits')));assert.equal(e.v,1);ok('local overlay still v1');
 current=v2;await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#syncText').textContent.includes('102'));await page.getByRole('button',{name:'Местная правка',exact:true}).waitFor();ok('refresh v2 retains local edit');
 const cached=await page.evaluate(()=>JSON.parse(localStorage.getItem('gandiva:local:v1:snapshot')));assert.equal(cached.v,2);ok('encrypted v2 cache');
 for(const [id,check] of [['export',v=>{assert.equal(v.baseRevision,102);assert.equal(v.overlay.tasks.t0.fields.title,'Местная правка')}],['fullExport',v=>{assert.equal(v.revision,102);assert.equal(v.state.tasks[0].title,'Местная правка');assert.equal(v.state.tasks.length,2)}]]){const dl=page.waitForEvent('download');await page.locator('#'+id).click();const file=await dl;const chunks=[];for await(const chunk of await file.createReadStream())chunks.push(chunk);check(JSON.parse(Buffer.concat(chunks).toString('utf8')));ok(id+' JSON export')}
 await page.locator('#lock').click();await page.locator('#loginPin').fill('246811');await page.locator('#pinBtn').click();await page.waitForFunction(()=>document.querySelector('#unlockError').textContent.includes('Неверный PIN'));assert.equal(await page.locator('#workspace').isVisible(),false);ok('wrong PIN rejected');
 await page.locator('#loginPin').fill('246810');await page.locator('#pinBtn').click();await page.locator('#workspace').waitFor({state:'visible'});await page.getByRole('button',{name:'Местная правка',exact:true}).waitFor();ok('existing PIN opens v2');
 current=tamper(v2);await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#syncText').textContent.includes('Офлайн-копия'));assert.match(await page.locator('#syncText').innerText(),/102/);ok('tampered network leaves verified cache');
 current={...v2,v:99};await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#syncText').textContent.includes('актуальную версию приложения'));ok('unknown version explicit refresh guard');
 await page.reload();await page.locator('#loginPin').fill('246810');await page.locator('#pinBtn').click();await page.locator('#workspace').waitFor({state:'visible'});await page.getByRole('button',{name:'Местная правка',exact:true}).waitFor();ok('PIN persists + v2 offline cache');
 let fresh=await browser.newContext({viewport}),p=await fresh.newPage();current=tamper(v2);await p.goto(url);await p.locator('#unlockKey').fill(key.toString('base64url'));await p.locator('#unlockBtn').click();await p.waitForFunction(()=>document.querySelector('#unlockError').textContent.includes('Не удалось'));assert.equal(await p.locator('#workspace').isVisible(),false);ok('tampered snapshot rejected without cache');
 current=v2;await p.locator('#unlockKey').fill(randomBytes(32).toString('base64url'));await p.locator('#unlockBtn').click();await p.waitForFunction(()=>document.querySelector('#unlockError').textContent.includes('Не удалось'));assert.equal(await p.locator('#workspace').isVisible(),false);ok('wrong key rejected without cache');await fresh.close();
 assert.deepEqual(errors,[]);console.log(JSON.stringify({name,checks:n,pageErrors:errors.length}));
 }finally{await browser.close()}
}
try{await scenario(chromium,'Chromium desktop',{width:1280,height:900});await scenario(chromium,'Chromium mobile',{width:390,height:844});await scenario(webkit,'WebKit mobile',{width:390,height:844})}finally{await new Promise(r=>server.close(r))}
