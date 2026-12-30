const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const url = process.env.FORMA_TEST_URL || 'http://127.0.0.1:4179/';
const opts = {channel:'chrome', args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']};
const json = async pg => {
  const [d] = await Promise.all([pg.waitForEvent('download'),pg.locator('[data-testid="ed-json"]').click()]);
  return JSON.parse(fs.readFileSync(await d.path(),'utf8'));
};
const saved = pg => pg.waitForFunction(()=>document.querySelector('[data-testid="savestate"]')?.textContent?.trim().startsWith('✓'));
async function run(browser,mobile){
  const n=mobile?'mobile-iphone13':'desktop';
  const ctx=await browser.newContext(mobile?{...devices['iPhone 13'],acceptDownloads:true}:{viewport:{width:1280,height:900},acceptDownloads:true});
  const pg=await ctx.newPage(),errors=[];pg.on('pageerror',e=>errors.push(e.message));pg.on('dialog',d=>d.accept());
  try{
    await pg.goto(url);await pg.locator('[data-testid="cat-nightstand"]').waitFor({timeout:60000});
    if(mobile)await pg.locator('[data-testid="cat-wardrobe"]').click();
    await pg.locator(mobile?'[data-testid="m-wr-neo"]':'[data-testid="m-ns-japandi"]').click();
    const w=pg.locator('#w');await w.waitFor({timeout:60000});
    const before=mobile?2100:520,valid=before+10;
    await w.fill(String(before));await w.press('Enter');await pg.locator('[data-testid="save"]').click();await saved(pg);
    const baseline=await json(pg),price=await pg.locator('[data-testid="price"]').innerText();
    assert.equal(baseline.config.size.width,before);
    for(const bad of [before+'.5',before+',5',before+'.49']){
      await w.fill(bad);await w.press('Enter');
      await pg.waitForFunction(()=>document.querySelector('#w')?.getAttribute('aria-invalid')==='true');
      const hint=await pg.locator('#w-err').innerText();assert.match(hint,/не округляется/);assert.match(hint,new RegExp('Сейчас применено: '+before));
      assert.equal(await pg.locator('[data-testid="price"]').innerText(),price);
      assert.deepEqual((await json(pg)).config,baseline.config);
      console.log(n,'fraction rejected',bad,'config unchanged',before);
    }
    await pg.reload();await w.waitFor();assert.equal(await w.inputValue(),String(before));
    await w.fill(valid+',0');await w.press('Enter');await pg.locator('[data-testid="save"]').click();await saved(pg);
    assert.equal((await json(pg)).config.size.width,valid);
    await pg.reload();await w.waitFor();assert.equal(await w.inputValue(),String(valid));
    const validJson=await json(pg);
    // Existing imported fractional geometry must be displayed exactly and not rewritten on blur.
    const fractional=structuredClone(validJson);fractional.name='Synthetic fractional';fractional.config.size.width=valid+0.5;
    await pg.locator('[aria-label="Назад"]').click();
    await pg.getByRole('button',{name:'Открыть файл проекта'}).waitFor({timeout:60000});
    const count=await pg.locator('.prow').count();
    const [chooser]=await Promise.all([pg.waitForEvent('filechooser'),pg.getByRole('button',{name:'Открыть файл проекта'}).click()]);
    await chooser.setFiles({name:'synthetic.forma.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fractional))});
    await w.waitFor({timeout:60000});
    assert.equal(await w.inputValue(),String(valid)+',5');
    await w.focus();await w.press('Enter');
    assert.equal((await json(pg)).config.size.width,valid+0.5);
    await pg.reload();await w.waitFor();assert.equal(await w.inputValue(),String(valid)+',5');
    assert.equal((await json(pg)).config.size.width,valid+0.5);
    await pg.locator('[aria-label="Назад"]').click();await pg.getByRole('button',{name:'Открыть файл проекта'}).waitFor({timeout:60000});
    assert.equal(await pg.locator('.prow').count(),count+1);
    console.log(n,'valid whole + exact legacy fraction + original project count preserve PASS',valid,valid+0.5,count+1);
    assert.equal(await pg.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false);
    assert.deepEqual(errors,[]);
  }finally{await ctx.close();}
}
(async()=>{const b=await chromium.launch(opts);try{await run(b,false);await run(b,true);}finally{await b.close();}})().catch(e=>{console.error(e);process.exit(1);});
