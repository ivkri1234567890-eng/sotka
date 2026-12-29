const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const url = process.env.FORMA_TEST_URL || 'http://127.0.0.1:4179/';
const screenshots = process.env.FORMA_SHOTS;
const options = { args: process.env.FORMA_SOFTWARE_GL ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] : ['--disable-gpu'] };
if (process.env.FORMA_CHROME) options.executablePath = process.env.FORMA_CHROME;
// Fresh contexts use test-only IndexedDB. Production URL requires manual
// authenticated setup outside this test; never seed or bypass private state.

async function run(browser, mobile) {
  const name = mobile ? 'mobile-iphone13' : 'desktop';
  const ctx = await browser.newContext(mobile ? { ...devices['iPhone 13'], acceptDownloads: true } : { viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const pg = await ctx.newPage(); const errors=[];
  pg.on('pageerror', e => errors.push(e.message));
  // Browser's warning for leaving an unsaved draft is expected.
  pg.on('dialog', d => d.accept());
  try {
    await pg.goto(url);
    await pg.locator('[data-testid="cat-nightstand"]').waitFor({ timeout: 60000 });
    if (mobile) await pg.locator('[data-testid="cat-wardrobe"]').click();
    await pg.locator(mobile ? '[data-testid="m-wr-neo"]' : '[data-testid="m-ns-japandi"]').click();
    await pg.locator('#w').waitFor({ timeout: 60000 });
    if (process.env.FORMA_SOFTWARE_GL) {
      if (mobile) await pg.locator('[data-testid="m-model"]').click();
      await pg.locator('[data-testid="viewer"] canvas').waitFor({ timeout: 15000 });
      assert.equal(await pg.locator('[data-testid="viewer"].flatview').count(),0);
      if (mobile) await pg.locator('[data-testid="m-set"]').click();
      console.log(name, 'actual WebGL canvas');
    }
    const original = await pg.locator('#w').inputValue(), width = mobile ? '2100' : '520';
    const initialPrice = await pg.locator('[data-testid="price"]').innerText();
    await pg.locator('#w').fill(width); await pg.locator('#w').press('Enter');
    // Reproduced regression: draft write used to override this explicit save.
    await pg.locator('[data-testid="save"]').click();
    await pg.waitForFunction(() => document.querySelector('[data-testid="savestate"]')?.textContent?.trim().startsWith('✓'), { timeout: 10000 });
    await pg.waitForTimeout(650);
    await pg.reload(); await pg.locator('#w').waitFor();
    assert.equal(await pg.locator('#w').inputValue(),width);
    assert.match((await pg.locator('[data-testid="savestate"]').innerText()).trim(),/^✓/);
    assert.notEqual(await pg.locator('[data-testid="price"]').innerText(), initialPrice);
    console.log(name, 'save survives refresh', original, '->',width);
    // Verify export uses newest configuration and price/geometry calculation.
    const expected = String(Number(width)+20);
    await pg.locator('#w').fill(expected); await pg.locator('#w').press('Enter');
    await pg.locator('[data-testid="save"]').click();
    await pg.waitForFunction(() => document.querySelector('[data-testid="savestate"]')?.textContent?.trim().startsWith('✓'));
    const [download] = await Promise.all([pg.waitForEvent('download'),pg.locator('[data-testid="ed-json"]').click()]);
    const json=JSON.parse(fs.readFileSync(await download.path(),'utf8'));
    assert.equal(json.config.size.width,Number(expected));
    console.log(name, 'JSON newest dimension', expected, 'parts/price',await pg.locator('[data-testid="price"]').innerText());
    if (screenshots) await pg.screenshot({path:path.join(screenshots,name+'-saved.png')});
    // Verify invalid input leaves previous valid dimension.
    await pg.locator('#w').fill('0'); await pg.locator('#w').press('Enter');
    assert.equal(await pg.locator('#w').getAttribute('aria-invalid'),'true');
    await pg.locator('#w').press('Escape');
    await pg.locator('#w').fill(expected); await pg.locator('#w').press('Enter');
    // Go home and create a fresh draft, edit, immediately discard in modal.
    await pg.locator('[aria-label="Назад"]').click();
    await pg.locator('[data-testid="m-ns-japandi"]').waitFor({timeout:60000});
    const before = await pg.locator('.prow').count();
    await pg.locator('[data-testid="m-ns-japandi"]').click();
    await pg.locator('#w').waitFor();
    await pg.locator('#w').fill('580'); await pg.locator('#w').press('Enter');
    await pg.locator('[aria-label="Назад"]').click();
    await pg.getByRole('dialog').getByRole('button',{name:'Не сохранять',exact:true}).click();
    await pg.locator('[data-testid="m-ns-japandi"]').waitFor({timeout:60000});
    await pg.waitForTimeout(700);
    assert.equal(await pg.locator('.prow').count(), before);
    await pg.reload();
    await pg.locator('.prow').first().waitFor();
    assert.equal(await pg.locator('.prow').count(),before);
    console.log(name,'discard no ghost after reload',before);
    assert.equal(await pg.evaluate(()=>document.documentElement.scrollWidth > window.innerWidth+1),false);
    assert.deepEqual(errors,[]);
  } finally { await ctx.close(); }
}
(async () => {
  const browser = await chromium.launch(options);
  try { await run(browser,false); await run(browser,true); }
  finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exit(1); });
