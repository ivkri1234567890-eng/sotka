const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const url=process.env.FORMA_TEST_URL||'http://127.0.0.1:4179/';
const cfg={channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']};
async function output(pg){const [d]=await Promise.all([pg.waitForEvent('download'),pg.getByTestId('ed-json').click()]);return JSON.parse(fs.readFileSync(await d.path(),'utf8'))}
async function count(pg){return pg.locator('.prow').count()}
async function home(pg){await pg.getByRole('button',{name:'Назад'}).click();await pg.getByTestId('cat-nightstand').waitFor()}
async function save(pg){await pg.getByTestId('save').click();await pg.waitForFunction(()=>document.querySelector('[data-testid="savestate"]')?.textContent?.trim().startsWith('✓'))}
async function run(b,mobile){
  const ctx=await b.newContext(mobile?{...devices['iPhone 13'],acceptDownloads:true}:{viewport:{width:1280,height:900},acceptDownloads:true});
  const pg=await ctx.newPage();let errors=[],pickers=0;pg.on('pageerror',e=>errors.push(e.message));pg.on('filechooser',()=>pickers++);
  const label=mobile?'mobile':'desktop',model=pg.getByTestId('m-ns-japandi'),imp=pg.getByRole('button',{name:'Открыть файл проекта'});
  try{
    await pg.goto(url);await model.waitFor();
    await model.evaluate(el=>{el.click();el.click();});
    await pg.locator('#w').waitFor({timeout:60000});await pg.locator('#w').fill('531');await pg.locator('#w').press('Enter');await save(pg);
    const original=await output(pg);assert.equal(original.config.size.width,531);
    await home(pg);assert.equal(await count(pg),1);console.log(label,'double model click creates only one project PASS');
    const fc1=pg.waitForEvent('filechooser');await imp.evaluate(el=>{el.click();el.click();});await fc1;
    assert.equal(pickers,1);assert.equal(await model.isDisabled(),true);assert.equal(await imp.isDisabled(),true);
    await pg.locator('input[type=file]').dispatchEvent('cancel');await imp.isEnabled();await pg.waitForFunction(()=>!document.querySelector('[data-testid="opening-project"]'));assert.equal(await count(pg),1);console.log(label,'single picker and cancellation releases lock PASS');
    const fc2=pg.waitForEvent('filechooser');await imp.click();await(await fc2).setFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{bad')});
    await pg.waitForFunction(()=>!document.querySelector('[data-testid="opening-project"]'));assert.equal(await count(pg),1);assert.equal(await imp.isEnabled(),true);console.log(label,'invalid JSON preserves original and permits retry PASS');
    const fc3=pg.waitForEvent('filechooser');await imp.evaluate(el=>{el.click();el.click();});await(await fc3).setFiles({name:'copy.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(original))});
    await pg.locator('#w').waitFor();const copy=await output(pg);assert.notEqual(copy.id,original.id);assert.deepEqual(copy.config,original.config);await home(pg);
    assert.equal(await count(pg),2);assert.equal(pickers,3);
    await pg.reload();await pg.getByTestId('cat-nightstand').waitFor();assert.equal(await count(pg),2);
    const records=await pg.evaluate(()=>new Promise((resolve,reject)=>{const req=indexedDB.open('forma',1);req.onerror=()=>reject(req.error);req.onsuccess=()=>{const db=req.result,r=db.transaction('projects','readonly').objectStore('projects').getAll();r.onsuccess=()=>{db.close();resolve(r.result)};r.onerror=()=>reject(r.error)}}));
    assert.equal(records.length,2);assert.deepEqual(records.find(x=>x.id===original.id).config,original.config);assert.deepEqual(records.find(x=>x.id===copy.id).config,copy.config);
    assert.equal(await pg.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(errors,[]);
    console.log(label,'same-tick import creates exactly one independent copy, reload and original exact PASS');
  }finally{await ctx.close()}
}
(async()=>{const b=await chromium.launch(cfg);try{await run(b,false);await run(b,true)}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
