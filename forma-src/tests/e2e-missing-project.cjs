const { chromium, devices }=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const url=process.env.FORMA_TEST_URL||'http://127.0.0.1:4179/';
const cfg={channel:'chrome',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']};
const missing=pg=>pg.getByTestId('missing-project');
async function goHome(pg){await missing(pg).getByRole('button',{name:'На главную'}).click();await pg.getByTestId('cat-nightstand').waitFor();}
async function download(pg){const [d]=await Promise.all([pg.waitForEvent('download'),pg.getByTestId('ed-json').click()]);return JSON.parse(fs.readFileSync(await d.path(),'utf8'));}
async function run(b,mobile){
  const ctx=await b.newContext(mobile?{...devices['iPhone 13'],acceptDownloads:true}:{viewport:{width:1280,height:900},acceptDownloads:true});
  const pg=await ctx.newPage();let errors=[];pg.on('pageerror',e=>errors.push(e.message));pg.on('dialog',d=>d.accept());
  const label=mobile?'mobile':'desktop';
  try{
    for(const suffix of ['', '/docs']){
      await pg.goto(url+'#/p/nonexistent'+suffix);
      await missing(pg).waitFor({timeout:15000});assert.match(await missing(pg).innerText(),/JSON/);
      await goHome(pg);assert.equal(await pg.locator('.prow').count(),0);console.log(label,'empty storage missing route',suffix||'edit','PASS');
    }
    await pg.getByTestId('m-ns-japandi').click();await pg.locator('#w').waitFor({timeout:60000});
    await pg.locator('#w').fill('530');await pg.locator('#w').press('Enter');
    await pg.getByTestId('save').click();
    await pg.waitForFunction(()=>document.querySelector('[data-testid="savestate"]')?.textContent?.trim().startsWith('✓'));
    const original=await download(pg),hash=await pg.evaluate(()=>location.hash);
    assert.equal(original.config.size.width,530);
    await pg.reload();await pg.locator('#w').waitFor();assert.equal(await pg.locator('#w').inputValue(),'530');
    assert.deepEqual((await download(pg)).config,original.config);console.log(label,'known project direct reload exact PASS');
    await pg.evaluate(()=>{location.hash='/p/unknown/docs'});await missing(pg).waitFor();await goHome(pg);
    assert.equal(await pg.locator('.prow').count(),1);
    await pg.locator('.prow').getByRole('button',{name:'Открыть',exact:true}).click();await pg.locator('#w').waitFor();assert.deepEqual((await download(pg)).config,original.config);
    await pg.getByRole('button',{name:'Назад'}).click();await pg.getByTestId('cat-nightstand').waitFor();
    if(mobile){
      const rects=await pg.locator('.prow > button').evaluateAll(buttons=>buttons.map(b=>{const r=b.getBoundingClientRect();return {left:r.left,right:r.right,height:r.height};}));
      assert.equal(rects.length,3);for(const r of rects){assert.ok(r.left>=0 && r.right<=390 && r.height>=44,JSON.stringify(rects));}
      assert.ok(rects[0].right<=rects[1].left && rects[1].right<=rects[2].left,JSON.stringify(rects));
      console.log(label,'three visible 44px project actions PASS');
    }
    const [homeJson]=await Promise.all([pg.waitForEvent('download'),pg.locator('.prow').getByRole('button',{name:'Сохранить файл проекта'}).click()]);
    assert.deepEqual(JSON.parse(fs.readFileSync(await homeJson.path(),'utf8')).config,original.config);
    await pg.locator('.prow').getByRole('button',{name:'Удалить проект'}).click();await pg.getByRole('dialog').getByRole('button',{name:'Удалить',exact:true}).click();
    await pg.waitForFunction(()=>!document.querySelector('.prow'));
    await pg.evaluate(h=>{location.hash=h},hash);
    await missing(pg).waitFor();assert.equal(await pg.locator('#w').count(),0);await goHome(pg);assert.equal(await pg.locator('.prow').count(),0);
    console.log(label,'unknown with saved project + deleted route cannot resurrect PASS');
    assert.equal(await pg.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);assert.deepEqual(errors,[]);
  }finally{await ctx.close();}
}
(async()=>{const b=await chromium.launch(cfg);try{await run(b,false);await run(b,true);}finally{await b.close();}})().catch(e=>{console.error(e);process.exit(1);});
