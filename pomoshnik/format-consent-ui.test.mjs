// Synthetic browser QA. Local checkout only; external requests intercepted, never sent.
// Local server substitutes a dummy hash exclusively in served fixture HTML; production gate code/hash untouched.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,extname,sep} from 'node:path';
import {chromium,devices} from 'playwright';
const root=resolve('pomoshnik');
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 if(path==='/sotka/hub.js'){res.setHeader('content-type','application/javascript');return res.end('// synthetic no account shell')}
 let file=resolve(root,path.replace(/^\/sotka\/pomoshnik\//,'')||'index.html');
 if(!file.startsWith(root+sep)){res.statusCode=404;return res.end()}
 try{res.setHeader('content-type',extname(file)==='.html'?'text/html; charset=utf-8':extname(file)==='.js'?'application/javascript':extname(file)==='.css'?'text/css':'application/octet-stream');if(file.endsWith('index.html')){const original=await readFile(file,'utf8');const fixtureHash=createHash('sha256').update('qa-synthetic-only').digest('hex');const local=original.replace(/const want='[a-f0-9]{64}';/,"const want='"+fixtureHash+"';");assert.notEqual(local,original);return res.end(local)}res.end(await readFile(file))}catch{res.statusCode=404;res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port,url=origin+'/sotka/pomoshnik/';
const body='SYNTHETIC BODY SECRET CANARY NOT A REFERENCE.';
const ref='1. Testov A. Synthetic benchmark of blue widgets // Demo Journal. 2025. P. 20–22. DOI: 10.9999/synthetic-widget';
const ref2='2. Primerov B. Fictional data report on green widgets // Demo Journal. 2024. P. 3–4.';
let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:true});
 for(const [label,opts] of [['desktop',{viewport:{width:1280,height:800}}],['mobile',{...devices['iPhone 13']}]]) {
  const c=await browser.newContext({...opts,acceptDownloads:true,serviceWorkers:'block'}),calls=[];
  await c.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin===origin)return route.continue();
   if(u.hostname==='api.crossref.org'){
    calls.push(u.href);
    const item={DOI:'10.9999/synthetic-widget',title:['Synthetic benchmark of blue widgets'],author:[{family:'Testov',given:'A'}],issued:{'date-parts':[[2025]]},'container-title':['Demo Journal'],page:'20-22',type:'journal-article'};
    const item2={DOI:'10.9999/synthetic-green',title:['Fictional data report on green widgets'],author:[{family:'Primerov',given:'B'}],issued:{'date-parts':[[2024]]},'container-title':['Demo Journal'],page:'3-4',type:'journal-article'};
    // All network responses are mocked, never a request to Crossref.
    return route.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({message:u.pathname==='/works'?{items:[item2]}:item})});
   }
   if(u.hostname==='api.openalex.org'){calls.push(u.href);return route.abort()}
   if(u.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'application/javascript',body:'// unused optional viewer dependency in this formatting-only test'});
   return route.abort();
  });
  const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
  const enter=async()=>{await p.locator('#pw').fill('qa-synthetic-only');await p.locator('#gateForm button').click();await p.locator('#fmtTab').click()};
  await p.goto(url);await enter();await p.locator('#fmtFile').waitFor();
  const consent=p.locator('#fmtRefConsent'),run=p.locator('#fmtRun'),download=p.locator('#fmtDownload');
  assert.equal(await consent.isChecked(),false);assert.equal(await consent.isEnabled(),false);
  const fixture=Buffer.from(await p.evaluate(async lines=>Array.from(await PomFormat.textToDocx(lines)),[body,'Список литературы',ref,ref2]));
  async function select(name){await p.locator('#fmtFile').setInputFiles({name,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:fixture});}
  async function format(){await run.click();await download.waitFor({state:'visible'});const [d]=await Promise.all([p.waitForEvent('download'),download.click()]);const b=await readFile(await d.path());return p.evaluate(async bytes=>{
    const z=await JSZip.loadAsync(Uint8Array.from(bytes)),xml=await z.file('word/document.xml').async('string');
    const ns='http://schemas.openxmlformats.org/wordprocessingml/2006/main',doc=new DOMParser().parseFromString(xml,'application/xml');
    const paragraphs=Array.from(doc.getElementsByTagNameNS(ns,'p'),p=>Array.from(p.getElementsByTagNameNS(ns,'t'),e=>e.textContent).join(''));
    return {paragraphs,xml};
  },Array.from(b))}
  const unchanged=r=>{assert.ok(r.paragraphs.includes(body));assert.ok(r.paragraphs.includes(ref));assert.ok(r.paragraphs.includes(ref2));};
  await select('default.docx');assert.equal(await consent.isChecked(),false);
  await p.locator('#fmtParams').evaluate(e=>e.open=true);await p.locator('#f_size').fill('14.5');await p.locator('#f_spacing').selectOption('1.15');
  let r=await format();unchanged(r);assert.equal(calls.length,0);assert.match(r.xml,/w:sz w:val="29"/);assert.match(r.xml,/w:line="276"/);
  assert.match(await p.locator('#fmtReport').innerText(),/Текст записей не переформирован, запросов в Crossref не было/);
  const parsed=await p.evaluate(()=>PomFormat.parseRequirements('Кегль 14,5 пт. Межстрочный интервал 1.15.').found);assert.equal(parsed.size,14.5);assert.equal(parsed.spacing,1.15);
  console.log('PASS '+label+' default offline DOCX original text, 14.5/1.15 unchanged, 0 requests');
  await consent.check();r=await format();
  assert.equal(calls.length,2);assert.ok(calls.every(s=>new URL(s).hostname==='api.crossref.org'&&!decodeURIComponent(s).includes(body)));
  assert.ok(calls.some(s=>decodeURIComponent(s).includes('/works/10.9999/synthetic-widget')));
  const query=calls.map(s=>new URL(s).searchParams.get('query.bibliographic')).find(Boolean);assert.ok(query.includes('Fictional data report on green widgets'));assert.ok(!query.includes('Synthetic benchmark'));assert.ok(!query.includes('SECRET'));
  assert.ok(r.paragraphs.includes(body));assert.match(await p.locator('#fmtReport').innerText(),/переоформлено 2 из 2/);
  console.log('PASS '+label+' explicit opt-in 2 mocked ref-only Crossref calls, body untouched');
  await p.locator('#f_refStyle').selectOption('keep');r=await format();unchanged(r);assert.equal(calls.length,2);assert.match(await p.locator('#fmtReport').innerText(),/запросов в Crossref не было/);
  console.log('PASS '+label+' keep even checked: zero additional calls');
  await p.locator('#f_refStyle').selectOption('gost100');await select('new.docx');assert.equal(await consent.isChecked(),false);r=await format();unchanged(r);assert.equal(calls.length,2);
  console.log('PASS '+label+' selection resets consent; no calls');
  await consent.check();await p.reload();await enter();assert.equal(await consent.isChecked(),false);assert.equal(await consent.isEnabled(),false);await select('reload.docx');r=await format();unchanged(r);assert.equal(calls.length,2);
  console.log('PASS '+label+' reload resets consent, no calls');
  assert.deepEqual(errors,[]);await c.close();
 }
}finally{await browser?.close();await new Promise(r=>server.close(r));}
