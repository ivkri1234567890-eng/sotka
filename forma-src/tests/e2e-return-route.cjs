const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const url=process.env.FORMA_TEST_URL||'http://127.0.0.1:4179/';
const old=process.env.FORMA_EXPECT_OLD_NAV==='1';
const options={channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']};
const records=pg=>pg.evaluate(()=>new Promise((resolve,reject)=>{const req=indexedDB.open('forma',1);req.onerror=()=>reject(req.error);req.onsuccess=()=>{const db=req.result,r=db.transaction('projects','readonly').objectStore('projects').getAll();r.onsuccess=()=>{db.close();resolve(r.result)};r.onerror=()=>reject(r.error)}}));
async function run(b,mobile){
 const ctx=await b.newContext(mobile?{...devices['iPhone 13'],acceptDownloads:true}:{viewport:{width:1280,height:900},acceptDownloads:true});
 const label=mobile?'mobile':'desktop';
 const pg=await ctx.newPage();let errors=[];pg.on('pageerror',e=>errors.push(e.message));
 try{
  await pg.goto(url);await pg.getByTestId('m-ns-japandi').click();await pg.locator('#w').waitFor({timeout:60000});
  await pg.locator('#w').fill('537');await pg.locator('#w').press('Enter');await pg.getByTestId('save').click();
  await pg.waitForFunction(()=>document.querySelector('[data-testid="savestate"]')?.textContent?.trim().startsWith('✓'));
  const before=await records(pg);assert.equal(before.length,1);assert.equal(before[0].config.size.width,537);assert.equal(before[0].draft,false);
  const route='/p/'+before[0].id, home=url+'#/', edit=url+'#'+route, docs=edit+'/docs';
  const previous=url+'?previous=1#/';
  await pg.goto(previous);await pg.getByTestId('cat-nightstand').waitFor();
  await pg.goto(edit);await pg.locator('#w').waitFor();assert.equal(await pg.locator('#w').inputValue(),'537');
  await pg.getByRole('button',{name:'Назад',exact:true}).click();
  await pg.waitForURL(old?previous:home);await pg.getByTestId('cat-nightstand').waitFor();
  assert.deepEqual(await records(pg),before);
  console.log(label,old?'baseline editor returns to unrelated previous URL REPRODUCED':'direct editor returns to project list, exact record PASS');
  await pg.goto(previous);await pg.getByTestId('cat-nightstand').waitFor();
  await pg.goto(docs);await pg.getByRole('button',{name:'Назад в редактор'}).waitFor({timeout:60000});
  await pg.getByRole('button',{name:'Назад в редактор'}).click();
  await pg.waitForURL(old?previous:edit);
  if(old)await pg.getByTestId('cat-nightstand').waitFor();
  else{
   await pg.locator('#w').waitFor();assert.equal(await pg.locator('#w').inputValue(),'537');
   await pg.getByRole('button',{name:'Назад',exact:true}).click();await pg.waitForURL(home);await pg.getByTestId('cat-nightstand').waitFor();
  }
  assert.deepEqual(await records(pg),before);
  assert.deepEqual(errors,[]);assert.equal(await pg.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  console.log(label,old?'baseline docs returns to unrelated home REPRODUCED':'direct docs → editor → project list, exact record PASS');
 }finally{await ctx.close()}
}
(async()=>{const b=await chromium.launch(options);try{await run(b,false);await run(b,true)}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
