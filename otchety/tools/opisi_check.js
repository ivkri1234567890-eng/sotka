// Регрессии заполненных описей, реестра описей без количества листов и переноса реквизитов.
// node --test otchety/tools/opisi_check.js
// OPISI_OFFLINE=1 запускает те же проверки на встроенном коде офлайн-HTML.
// Только синтетические документы, зависимости берутся из приложения.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const context = vm.createContext({ console, Buffer, Uint8Array, ArrayBuffer, TextDecoder, TextEncoder, setTimeout, clearTimeout, setImmediate });
context.window = context;
context.self = context;
const offline = process.env.OPISI_OFFLINE ? fs.readFileSync(path.join(root, 'offline', 'Отчёты.html'), 'utf8') : null;
for (const name of ['jszip.min.js', 'xlsx.full.min.js', 'gibdd-engine.js', 'opisi-blank.js', 'opisi-engine.js']) {
  let code = fs.readFileSync(path.join(root, name), 'utf8');
  if (offline) {
    const marker = '<script>/* ' + name + ' */\n';
    const start = offline.indexOf(marker);
    assert.ok(start >= 0, name + ' включён в офлайн-сборку');
    code = offline.slice(start + marker.length, offline.indexOf('</script>', start));
    assert.equal(code.trim(), fs.readFileSync(path.join(root, name), 'utf8').replaceAll('\r\n', '\n').replaceAll('</script', '<\\/script').trim(), name + ' совпадает с исходником');
  }
  vm.runInContext(code, context, { filename: name });
}
const O = context.OpisiEngine;
const Zip = context.JSZip;
const XLSX = context.XLSX;
const settings = { gave: 'Тест Передала', took: 'Тест Приняла', org: 'Тест', unit: 'Отдел', date: '27.11.2026', sender: 'Отправитель', phone: '', where: 'Отдел', to: 'Получатель', receiver: '' };
const escapeXml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const cell = value => '<w:tc><w:p><w:r><w:t>' + escapeXml(value) + '</w:t></w:r></w:p></w:tc>';
const row = values => '<w:tr>' + values.map(cell).join('') + '</w:tr>';
const header = ['Наименование', '№ документа', 'Кол-во листов'];
const invoice = 'TEST-000087/20261120';
const vin = 'XTEST000000000001';
const documents = (upd, poa, act, extra = []) => [
  ['Номер УПД (счёт-фактуры)', '№ ' + invoice + ' от 20.11.2026', upd],
  ...(poa == null ? [] : [['Доверенность', '№ Д-34 от 19.11.2026', poa]]),
  ['Акт', '№ А-56 от 20.11.2026', act],
  ...extra,
];

async function fixture(rows, { no = 47, cars = 1, tables } = {}) {
  const entry = { no, invoice, date: '20.11.2026', buyer: 'Тестовый покупатель', recipient: 'Тестовый получатель', vins: [vin], poa: '', act: '', transferDate: '27.11.2026' };
  const zip = await Zip.loadAsync(await O.opisDocx(entry, settings));
  const xml = await zip.file('word/document.xml').async('string');
  const vins = Array.from({ length: cars }, (_, i) => 'XTEST' + String(i + 1).padStart(12, '0'));
  const content = tables || '<w:tbl>' + [header,
    ['Покупатель', entry.buyer, '100'],
    ['Получатель', entry.recipient, '200'],
    ['Автомобиль / VIN', vins.join(' '), '300'],
    ...rows].map(row).join('') + '</w:tbl>';
  zip.file('word/document.xml', xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/, content));
  return zip.generateAsync({ type: 'uint8array' });
}

// Третья колонка «Кол-во листов» по-прежнему заполняется в самих описях,
// но в реквизиты записи реестра она больше не попадает.
const cases = [
  ['одна машина и паспорт', documents(1, 1, 1, [['Ксерокопия паспорта', '', 2]]), 1],
  ['несколько машин и фактические девять листов актов', documents(1, 1, 9, [['Ксерокопия паспорта', '', 2]]), 9],
  ['без доверенности и паспорта', documents(1, null, 1), 1],
  ['произвольное приложение', documents(2, null, 1, [['Приложение', '№ 7', 3]]), 1],
  ['пустые значения', documents('', ' ', 1, [['Приложение', '', ''], ['', '', 50]]), 1],
  ['несколько дополнительных документов', documents(2, null, 1, [['Сертификат', '', 4], ['Фото', '', 3], ['Копия паспорта', '', 2]]), 1],
  ['все значения пустые', documents('', '', '', [['Приложение', '', '']]), 1],
  ['число листов не выводится из количества VIN', documents(2, null, 4), 12],
  ['девять отдельных актов', [...documents(1, 1, 1), ...Array.from({ length: 8 }, (_, i) => ['Акт', '№ А-' + (i + 2), 1]), ['Ксерокопия паспорта', '', 2]], 1],
  ['повтор заголовка и итоговая строка', [...documents(1, 1, 1), header, ['Ксерокопия паспорта', '', 2], ['Итого', '', 5], ['Всего листов', '', 5]], 1],
  ['промежуточные и общие итоги', [...documents(2, null, 1), ['Промежуточный итог', '', 3], ['Приложение', '', 3], ['Общий итог', '', 6], ['Сумма', '', 6], ['Общее количество листов', '', 6], ['Количество листов всего', '', 6], ['Итого по УПД', '99', 6]], 1],
  ['числовые значения с запятой и единицей', documents('2,5', '1 л.', '1 лист', [['Приложение', '', '3 листа']]), 1],
  ['посторонний текст в колонке листов', documents('2?', '-', '1/2', [['Приложение', '', 'нет'], ['Фото', '', '0']]), 1],
  ['название дополнительного документа содержит слово итог', documents(1, null, 1, [['Протокол итогов проверки', '', 3]]), 1],
];

for (const [name, rows, cars] of cases) {
  test(name, async () => {
    // Разные номера исключают зависимость результата от конкретной описи.
    for (const no of [12, 847, 12036]) {
      const parsed = await O.parseOpis(await fixture(rows, { no, cars }), 'Опись.docx');
      assert.equal(parsed.no, no);
      assert.equal(parsed.invoice, invoice);
      assert.equal(parsed.date, '20.11.2026');
      assert.equal(parsed.vins.length, cars);
      assert.equal(parsed.buyer, 'Тестовый покупатель');
      assert.equal(parsed.recipient, 'Тестовый получатель');
      assert.equal(parsed.transferDate, '27.11.2026');
      assert.equal(parsed.gave, settings.gave);
      assert.equal(parsed.took, settings.took);
      assert.ok(!('sheets' in parsed), 'колонка листов не разбирается');
      assert.ok(!('sheetsTotal' in parsed), 'итог по листам не считается');
      assert.ok(Array.isArray(parsed.documents));
      assert.ok(parsed.documents.every(d => !/^(?:Покупатель|Получатель|Автомобиль|Итого|Всего|Общий итог|Промежуточный итог|Сумма|Общее количество|Количество листов)/.test(d.name)));
      for (const [name, value] of rows.filter(r => /^(?:Ксерокопия|Копия|Приложение|Сертификат|Фото|Протокол)/.test(r[0]))) {
        assert.ok(parsed.documents.some(d => d.name === name && d.value === String(value).trim()), name + ' сохранён');
      }
      assert.doesNotMatch(O.registerLine(parsed), /листов:|Кол-во листов/);
    }
  });
}

test('сохраняются полные реквизиты УПД, доверенности, акта и VIN', async () => {
  const parsed = await O.parseOpis(await fixture(documents(2, 1, 3)), 'Опись.docx');
  assert.equal(parsed.invoice, invoice);
  assert.equal(parsed.poa, 'Д-34 от 19.11.2026');
  assert.equal(parsed.act, 'А-56 от 20.11.2026');
  assert.equal(parsed.vins[0], vin);
});

test('заголовок задаёт колонки имени и номера, итоговые строки исключены', async () => {
  const rows = [
    ['№ п/п', 'Наименование документа', 'Кол-во\nлистов', '№ документа'],
    ['1', 'УПД', '2', '№ ' + invoice],
    ['2', 'Акт', '1', '№ А-56'],
    ['3', 'Приложение', '3', ''],
    ['4', 'Всего', '6', ''],
  ];
  const merged = '<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Итого</w:t></w:r></w:p></w:tc>' + cell('6') + cell('') + '</w:tr>';
  const parsed = await O.parseOpis(await fixture([], { tables: '<w:tbl>' + rows.map(row).join('') + merged + '</w:tbl>' }), 'Опись.docx');
  assert.equal(parsed.invoice, invoice);
  assert.equal(parsed.act, 'А-56');
  assert.ok(!('sheetsTotal' in parsed));
});

test('старые таблицы без заголовка и продолжение в отдельной таблице', async () => {
  const tables = '<w:tbl>' + documents(2, null, 1).map(row).join('') + '</w:tbl><w:tbl>' + row(['Фото', '', 3]) + '</w:tbl>';
  const parsed = await O.parseOpis(await fixture([], { tables }), 'Опись.docx');
  assert.equal(parsed.invoice, invoice);
  assert.equal(parsed.act, 'А-56 от 20.11.2026');
  assert.ok(!('sheetsTotal' in parsed));
});

test('сами описи сохраняют колонку «Кол-во листов»', async () => {
  const zip = await Zip.loadAsync(await O.opisDocx({ no: 7, invoice, date: '20.11.2026', buyer: 'П', recipient: 'Г', vins: [vin], poa: '', act: '', transferDate: '' }, settings));
  const xml = await zip.file('word/document.xml').async('string');
  assert.match(xml, /Кол-во листов/);
  assert.match(xml, /Опись передачи документов/);
});

test('реестр Excel без колонки и счётчика листов, порядок и поля сохранены', async () => {
  const entries = [100, 101, 102].map((no, i) => ({
    no, year: 2026, invoice, date: '20.11.' + (10 + i) + '', buyer: 'Покупатель ' + (i + 1), recipient: 'Получатель ' + (i + 1), direction: 'Направление',
    vins: ['XTEST' + String(i + 1).padStart(12, '0')], created: '27.11.2026', transferDate: '27.11.2026', gave: 'Передала', took: 'Приняла',
    poa: 'Д-' + i, sheets: '99', hasUpd: 'есть', hasPoa: 'есть', hasAct: 'нет', status: 'передана', comment: '', source: 'тест', file: 'Описи/Opis_10' + i + '.docx', version: 2, history: 'ранее',
  }));
  const bytes = await O.registryXlsx({ entries, start: 103, updated: '27.11.2026' });
  const zip = await Zip.loadAsync(bytes);
  const sheet1 = await zip.file('xl/worksheets/sheet1.xml').async('string');
  assert.doesNotMatch(sheet1, /Кол-во листов/);
  assert.doesNotMatch(sheet1, />sheets</);
  for (const label of ['№ описи', 'Год отгрузки', 'Счёт-фактура (полный номер)', 'Покупатель', 'VIN', '№ доверенности', '№ акта', 'История изменений']) {
    assert.ok(sheet1.includes(label), 'сохранилась колонка «' + label + '»');
  }
  const reread = await O.readRegistry(bytes, 'Реестр.xlsx');
  assert.deepEqual(Array.from(reread.entries, e => e.no), [100, 101, 102]);
  assert.ok(reread.entries.every(e => !('sheets' in e)), 'при чтении листы не появляются');
  assert.deepEqual(Array.from(reread.entries, e => e.buyer), ['Покупатель 1', 'Покупатель 2', 'Покупатель 3']);
  assert.equal(reread.entries[0].poa, 'Д-0');
  assert.equal(O.nextNumber(reread), 103);
});

test('старый реестр Excel с колонкой листов читается без неё', async () => {
  const rows = [
    ['№ описи', 'Год отгрузки', 'Счёт-фактура (полный номер)', 'Дата счёт-фактуры', 'Покупатель', 'Кол-во листов', '№ акта', 'Статус'],
    [5, 2026, invoice, '20.11.2026', 'Старый покупатель', 12, 'А-56', 'передана'],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Реестр');
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const reread = await O.readRegistry(new Uint8Array(bytes), 'Реестр.xlsx');
  assert.equal(reread.entries.length, 1);
  assert.equal(reread.entries[0].no, 5);
  assert.equal(reread.entries[0].buyer, 'Старый покупатель');
  assert.equal(reread.entries[0].act, 'А-56');
  assert.ok(!('sheets' in reread.entries[0]));
  assert.equal(O.nextNumber(reread), 6);
});

test('ZIP с несколькими описями: реестр Word и Excel без листов, порядок номеров сохранён', async () => {
  const zip = new Zip();
  const rows = [...cases.slice(0, 4).map(c => c[1]), documents('', '', '')];
  for (let i = 0; i < rows.length; i++) zip.file('Описи/Opis_' + (100 + i) + '.docx', await fixture(rows[i], { no: 100 + i }));
  const result = await O.readOpisi([{ name: 'Описи.zip', bytes: await zip.generateAsync({ type: 'uint8array' }) }]);
  assert.equal(result.items.length, 5);
  assert.equal(result.issues.length, 0);
  assert.ok(result.items.every(e => !('sheetsTotal' in e)));

  const reg = { start: 105, entries: result.items.map(e => ({ ...e, poa: '', act: '', transferDate: '', year: 2026, version: 4, status: 'передана', history: 'Ранее' })) };
  assert.equal(O.mergeFilled(result.items, reg).updated, 5);
  const history = reg.entries.map(e => e.history);
  assert.equal(O.mergeFilled(result.items, reg).updated, 0);
  assert.deepEqual(reg.entries.map(e => e.history), history);
  assert.equal(O.nextNumber(reg), 105);
  assert.ok(reg.entries.every(e => e.version === 4 && e.status === 'передана'));

  const word = await Zip.loadAsync(await O.registerDocx(result.items, settings, context.OpisiBlank));
  const xml = await word.file('word/document.xml').async('string');
  assert.doesNotMatch(xml, /листов:/, 'в реестре передачи нет количества листов');
  assert.deepEqual(Array.from(xml.matchAll(/Опись № (\d+)/g), m => Number(m[1])), [100, 101, 102, 103, 104]);
  assert.match(xml, /Опись № 100 от 27\.11\.2026 к УПД № TEST-000087\/20261120 от 20\.11\.2026/);
  assert.match(xml, /Доверенность: № Д-34/);
  assert.match(xml, /Акт: № А-56/);
  assert.match(xml, /на исходящую корреспонденцию Тест/);
  assert.match(xml, /Отправитель/);
  const xlsx = await O.registryXlsx(reg);
  const reread = await O.readRegistry(xlsx, 'Реестр.xlsx');
  assert.deepEqual(Array.from(reread.entries, e => e.no), [100, 101, 102, 103, 104]);
  assert.ok(reread.entries.every(e => 'sheets' in e === false));
  assert.ok(reread.entries.every(e => e.invoice === invoice));
  // Повторное создание Word из сохранённого Excel также не содержит листов.
  const fromExcel = await Zip.loadAsync(await O.registerDocx(reread.entries, settings, context.OpisiBlank));
  assert.doesNotMatch(await fromExcel.file('word/document.xml').async('string'), /листов:/);
});

test('сверка не переносит данные в чужой УПД и не создаёт новых номеров', async () => {
  const parsed = await O.parseOpis(await fixture(documents(1, 1, 1)), 'Опись.docx');
  const reg = { entries: [{ no: parsed.no, invoice: 'ДРУГОЙ/20261120', sheets: '8' }] };
  const result = O.mergeFilled([parsed, { ...parsed, no: 999 }], reg);
  assert.equal(result.updated, 0);
  assert.equal(result.mismatch.length, 1);
  assert.equal(result.unknown[0], 999);
  assert.equal(reg.entries[0].sheets, '8');
  assert.equal(reg.entries[0].poa, undefined);
  assert.equal(reg.entries.length, 1);
});

const mergedCell = (text, properties) => cell(text).replace('<w:tc>', '<w:tc><w:tcPr>' + properties + '</w:tcPr>');
const spanCell = (text, span) => mergedCell(text, '<w:gridSpan w:val="' + span + '"/>');
const verticalCell = (text, restart = false) => mergedCell(text, restart ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>');
const documentList = parsed => Array.from(parsed.documents, d => [d.name, d.value]);

async function assertWordDocuments(bytes, expected, no = 47) {
  const parsed = await O.parseOpis(bytes, 'Opis_' + no + '.docx');
  assert.equal(parsed.no, no);
  assert.deepEqual(documentList(parsed), expected);
  const zip = await Zip.loadAsync(await O.registerDocx([parsed], settings, context.OpisiBlank));
  const xml = await zip.file('word/document.xml').async('string');
  for (const [name, value] of expected) assert.ok(xml.includes(escapeXml(name + (value ? ': ' + value : ''))));
  assert.doesNotMatch(xml, /листов:|Кол-во листов/);
  assert.doesNotMatch(O.registerLine(parsed), /Итого|Всего листов|Покупатель|Получатель/);
  return parsed;
}

test('синтетическая № 759: паспорт с ФИО, доверенность, акт, реквизиты УПД и VIN', async () => {
  // Настоящий исходный DOCX № 759 не предоставлен; это воспроизведение структуры.
  const bytes = await fixture(documents(1, 1, 1, [['Ксерокопия паспорта', 'Чалый С. Б.', 2], ['Итого', '', 5]]), { no: 759 });
  const parsed = await assertWordDocuments(bytes, [
    ['Доверенность', '№ Д-34 от 19.11.2026'], ['Акт', '№ А-56 от 20.11.2026'], ['Ксерокопия паспорта', 'Чалый С. Б.'],
  ], 759);
  assert.match(O.registerLine(parsed), /к УПД № TEST-000087\/20261120 от 20\.11\.2026/);
  assert.match(O.registerLine(parsed), /VIN: XTEST000000000001/);
});

test('произвольные названия с УПД, счетами, VIN и автомобилем не исключаются', async () => {
  const extra = [['Приложение к УПД', '№ 7', 3], ['Акт сверки счетов', '№ 8', 1],
    ['Справка о VIN', '№ 9', 1], ['Копия паспорта автомобиля', 'ЭПТС 123', 2],
    ['Протокол итогов проверки', '№ 10', 1], ['Счёт на оплату', '№ 11', 1]];
  const parsed = await assertWordDocuments(await fixture(documents(1, null, 1, extra)),
    [['Акт', '№ А-56 от 20.11.2026'], ...extra.map(r => r.slice(0, 2))]);
  assert.equal(parsed.invoice, invoice);
  assert.deepEqual(Array.from(parsed.vins), [vin]);
});

test('повторные акты и одинаковые строки не теряются, пустые реквизиты допустимы', async () => {
  const rows = [['Акт', '№ 1', 1], ['Акт', '№ 2', 1], ['Акт', '№ 2', 1],
    ['Копия паспорта', '', 2], ['Приложение', '', ''], ['', '', 99]];
  await assertWordDocuments(await fixture(rows), rows.slice(0, -1).map(r => r.slice(0, 2)));
});

test('имя и реквизиты горизонтально объединены, заголовки и итоги пропускаются', async () => {
  const table = '<w:tbl>' + row(header) +
    '<w:tr>' + spanCell('Ксерокопия паспорта — Чалый С. Б.', 2) + cell(2) + '</w:tr>' +
    '<w:tr>' + spanCell('Итого', 2) + cell(2) + '</w:tr>' +
    row(header) + '<w:tr>' + spanCell('Приложение без реквизитов', 3) + '</w:tr></w:tbl>';
  await assertWordDocuments(await fixture([], { tables: table }), [
    ['Ксерокопия паспорта — Чалый С. Б.', ''], ['Приложение без реквизитов', ''],
  ]);
});

test('вертикально объединённое название сохраняет каждый акт, сплошное продолжение не дублируется', async () => {
  const table = '<w:tbl>' + row(header) +
    '<w:tr>' + verticalCell('Акт', true) + cell('№ 1') + cell(1) + '</w:tr>' +
    '<w:tr>' + verticalCell('') + cell('№ 2') + cell(1) + '</w:tr>' +
    '<w:tr>' + verticalCell('Копия паспорта', true) + verticalCell('Чалый С. Б.', true) + cell(2) + '</w:tr>' +
    '<w:tr>' + verticalCell('') + verticalCell('') + cell('') + '</w:tr>' +
    row(['Приложение', '', 1]) + '</w:tbl>';
  await assertWordDocuments(await fixture([], { tables: table }), [
    ['Акт', '№ 1'], ['Акт', '№ 2'], ['Копия паспорта', 'Чалый С. Б.'], ['Приложение', ''],
  ]);
});

test('разделённые вручную реквизиты и перемещённая колонка листов', async () => {
  const table = '<w:tbl><w:tr>' + cell('№ п/п') + cell('Наименование') + cell('Кол-во листов') +
    spanCell('№ документа', 2) + '</w:tr>' +
    row(['1', 'Копия паспорта', '987654', 'Чалый С. Б.', 'серия 1234 № 567890']) +
    '<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>' + cell('Приложение') + cell(1) + cell('№ 7') + cell('от 30.11.2026') + '</w:tr></w:tbl>';
  const parsed = await assertWordDocuments(await fixture([], { tables: table }), [
    ['Копия паспорта', 'Чалый С. Б.; серия 1234 № 567890'], ['Приложение', '№ 7; от 30.11.2026'],
  ]);
  assert.doesNotMatch(O.registerLine(parsed), /987654/);
});

test('вертикально объединённые реквизиты общие для разных документов', async () => {
  const table = '<w:tbl>' + row(header) +
    '<w:tr>' + cell('Копия паспорта') + verticalCell('Чалый С. Б.', true) + cell(2) + '</w:tr>' +
    '<w:tr>' + cell('Заявление') + verticalCell('') + cell(1) + '</w:tr></w:tbl>';
  await assertWordDocuments(await fixture([], { tables: table }), [['Копия паспорта', 'Чалый С. Б.'], ['Заявление', 'Чалый С. Б.']]);
});

test('несколько таблиц, переносы XML, абзацы и специальные символы в реквизитах', async () => {
  const table = '<w:tbl>' + row(header) + row(['Копия <паспорта>', 'Чалый & представитель', 2]) + '</w:tbl>\n  <w:tbl>' +
    '<w:tr>' + cell('Приложение') + '<w:tc><w:p><w:r><w:t>№ 7</w:t></w:r></w:p><w:p><w:r><w:t>от 30.11.2026</w:t></w:r></w:p></w:tc>' + cell(1) + '</w:tr></w:tbl>';
  await assertWordDocuments(await fixture([], { tables: table }), [['Копия <паспорта>', 'Чалый & представитель'], ['Приложение', '№ 7 от 30.11.2026']]);
});

test('старые записи без documents сохраняют прежний формат, пустой список не подменяется', () => {
  const entry = { no: 1, poa: 'Д-1', act: 'А-2', sheets: 99, sheetsTotal: 99 };
  assert.match(O.registerLine(entry), /доверенность № Д-1, акт № А-2/);
  assert.equal(O.registerLine({ ...entry, documents: [] }), 'Опись № 1');
  assert.doesNotMatch(O.registerLine(entry), /листов|99/);
});

test('дополнительные колонки без листов и разделённая колонка листов', async () => {
  const tables = '<w:tbl>' + row(['Наименование', 'Реквизиты', 'Дата документа']) +
    row(['Приложение', '№ 7', '30.11.2026']) + '</w:tbl><w:tbl><w:tr>' + cell('Наименование') + cell('№ документа') +
    spanCell('Кол-во листов', 2) + '</w:tr>' + row(['Копия паспорта', 'Чалый С. Б.', 987654, 876543]) + '</w:tbl>';
  const parsed = await assertWordDocuments(await fixture([], { tables }), [['Приложение', '№ 7; 30.11.2026'], ['Копия паспорта', 'Чалый С. Б.']]);
  assert.doesNotMatch(O.registerLine(parsed), /987654|876543/);
});
