// npm dependency: playwright. OPISI_PASSWORD is required; never stored in fixtures.
// node otchety/tools/opisi_browser_check.cjs [published URL]
// Without URL: local site, cached site without network, standalone offline HTML.
// OPISI_PREVIOUS=<git ref>: also install the old worker before upgrading the local site.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const currentCache = fs.readFileSync(path.join(root, 'otchety/sw.js'), 'utf8').match(/const C='([^']+)'/)[1];
global.JSZip = require('../jszip.min.js');
const Zip = global.JSZip;
const O = require('../opisi-engine.js');
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const cell = v => '<w:tc><w:p><w:r><w:t>' + esc(v) + '</w:t></w:r></w:p></w:tc>';
const row = values => '<w:tr>' + values.map(cell).join('') + '</w:tr>';
const expected = ['Ксерокопия паспорта: Чалый С. Б.', 'Приложение к УПД: № 7', 'Сертификат', 'Акт: № 1', 'Акт: № 2'];

async function run() {
  assert.ok(process.env.OPISI_PASSWORD, 'Set OPISI_PASSWORD for the test browser');
  const files = [], entries = [];
  for (const no of [759, 847, 12036]) {
    const e = { no, invoice: 'TEST-' + no + '/20261120', date: '20.11.2026', vins: ['XTEST000000000001'],
      buyer: 'Тестовый покупатель', recipient: 'Тестовый получатель', poa: '', act: '', status: 'передана', version: 1 };
    entries.push(e);
    const zip = await Zip.loadAsync(await O.opisDocx(e, { gave: 'Тест', took: 'Тест' }));
    const xml = await zip.file('word/document.xml').async('string');
    const table = '<w:tbl>' + [
      ['Наименование', '№ документа', 'Кол-во листов'], ['Покупатель', e.buyer, ''], ['Получатель', e.recipient, ''],
      ['УПД', e.invoice + ' от ' + e.date, 1], ['Автомобиль / VIN', e.vins[0], ''],
      ['Доверенность', 'Д-1', 1], ['Акт', '№ 1', 1], ['Акт', '№ 2', 1],
      ['Ксерокопия паспорта', 'Чалый С. Б.', 2], ['Приложение к УПД', '№ 7', 3], ['Сертификат', '', 1], ['Итого', '', 987654],
    ].map(row).join('') + '</w:tbl>';
    zip.file('word/document.xml', xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/, table));
    files.push({ name: 'Opis_' + no + '.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from(await zip.generateAsync({ type: 'uint8array' })) });
  }
  const registry = Buffer.from(await O.registryXlsx({ entries, start: 12037 }));
  const previous = new Map();
  if (process.env.OPISI_PREVIOUS && !process.argv[2]) {
    for (const file of ['otchety/index.html', 'otchety/opisi-engine.js', 'otchety/sw.js'])
      previous.set(path.resolve(root, file), execFileSync('git', ['show', process.env.OPISI_PREVIOUS + ':' + file], { cwd: root }));
  }
  let servingPrevious = previous.size > 0;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let file = path.resolve(root, decodeURIComponent(url.pathname).replace(/^\/sotka\//, ''));
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.html') ? 'text/html' : 'application/octet-stream');
    if (servingPrevious && previous.has(file)) { res.end(previous.get(file)); return; }
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const live = process.argv[2];
    for (const standalone of live ? [false] : [false, true]) {
      const ctx = await browser.newContext({ acceptDownloads: true });
      if (standalone) await ctx.setOffline(true);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(standalone ? pathToFileURL(path.join(root, 'otchety/offline/Отчёты.html')).href :
        live || 'http://127.0.0.1:' + server.address().port + '/sotka/otchety/');
      await page.locator('#pw').fill(process.env.OPISI_PASSWORD);
      await page.locator('#gateForm button').click();
      await page.locator('#opisiMode').click();
      await page.locator('#opRegFile').setInputFiles({ name: 'Реестр.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: registry });
      await page.waitForFunction(() => document.getElementById('opRegStatus').textContent.includes('Реестр загружен'));
      if (servingPrevious) {
        await page.evaluate(async () => { await navigator.serviceWorker.register('sw.js', { scope: './' }); await navigator.serviceWorker.ready; });
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
        await page.waitForFunction(async () => (await caches.keys()).includes('otchety-v9'));
        const oldLine = await page.evaluate(() => OpisiEngine.registerLine({ no: 759, documents: [{ name: 'Копия паспорта', value: 'Тест' }] }));
        assert.doesNotMatch(oldLine, /Копия паспорта/);
        servingPrevious = false;
        await page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); await reg.update(); });
        await page.waitForFunction(async name => { const keys = await caches.keys(); return keys.includes(name) && !keys.includes('otchety-v9'); }, currentCache);
        await page.reload();
        if (await page.locator('#pw').isVisible()) {
          await page.locator('#pw').fill(process.env.OPISI_PASSWORD);
          await page.locator('#gateForm button').click();
        }
        await page.locator('#opisiMode').click();
        await page.waitForFunction(() => document.getElementById('opFilledMerge').checked);
        console.log('Upgrade otchety-v9 -> ' + currentCache + ': new worker activated, old cache removed, existing registry retained PASS');
      }
      async function generate() {
        await page.locator('#opFilled').setInputFiles(files);
        await page.waitForFunction(() => !document.getElementById('opFilledBuild').disabled);
        assert.doesNotMatch(await page.locator('#opFilledTiles').innerText(), /листов/);
        const download = page.waitForEvent('download');
        await page.locator('#opFilledBuild').click();
        const word = await Zip.loadAsync(fs.readFileSync(await (await download).path()));
        const xml = await word.file('word/document.xml').async('string');
        for (const text of expected) assert.equal(xml.split(esc(text)).length - 1, 3, text);
        assert.deepEqual(Array.from(xml.matchAll(/Опись № (\d+)/g), m => +m[1]), [759, 847, 12036]);
        assert.doesNotMatch(xml, /листов:|Кол-во листов|987654|Тестовый покупатель|Тестовый получатель/);
        for (const e of entries) assert.ok(xml.includes(e.invoice + ' от ' + e.date));
        assert.ok(xml.includes('VIN: XTEST000000000001'));
        await page.waitForFunction(() => document.getElementById('opFilledStatus').textContent.includes('Реестр сформирован'));
      }
      await generate();
      const excelDownload = page.waitForEvent('download');
      await page.locator('#opRegDownload').click();
      const excel = await O.readRegistry(fs.readFileSync(await (await excelDownload).path()), 'Реестр.xlsx');
      assert.deepEqual(excel.entries.map(e => e.no), [759, 847, 12036]);
      assert.ok(excel.entries.every(e => e.poa === 'Д-1' && e.act === '2' && !('sheets' in e)));
      assert.equal(O.nextNumber(excel), 12037);
      if (!standalone) {
        // Localhost is a secure context; production registers the same worker automatically.
        await page.evaluate(async () => { await navigator.serviceWorker.register('sw.js', { scope: './' }); await navigator.serviceWorker.ready; });
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
        await page.waitForFunction(async name => (await caches.keys()).includes(name), currentCache);
        await ctx.setOffline(true);
        await page.reload();
        if (await page.locator('#pw').isVisible()) {
          await page.locator('#pw').fill(process.env.OPISI_PASSWORD);
          await page.locator('#gateForm button').click();
        }
        await page.locator('#opisiMode').click();
        await generate();
      }
      assert.deepEqual(errors, []);
      console.log((standalone ? 'Standalone HTML, network disabled' : (live ? 'Published site' : 'Local site') + ' + cached offline reload') + ': upload DOCX, Word documents, Excel metadata, no sheet counts PASS');
      await ctx.close();
    }
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
