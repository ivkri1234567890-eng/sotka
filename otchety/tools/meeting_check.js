// node --test otchety/tools/meeting_check.js
// Используются только синтетические XLSX и библиотеки из приложения.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const XLSX = require('../xlsx.full.min.js');

const root = path.join(__dirname, '..');
const app = vm.createContext({ Uint8Array, ArrayBuffer, Buffer, setTimeout, clearTimeout, setImmediate, console });
app.self = app.window = app;
for (const name of ['jszip.min.js', 'xml-js.min.js', 'engine.js', 'meeting.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, name), 'utf8'), app, { filename: name });
}

function source(layout, edit = () => {}) {
  const wb = XLSX.utils.book_new();
  for (const [sheetIndex, name] of ['Планы', 'Отгрузки'].entries()) {
    const [dir, model] = layout[sheetIndex];
    const rows = [];
    const merges = [];
    const first = Math.max(dir, model) + 1;
    function put(r, c, value) {
      (rows[r - 1] ??= [])[c - 1] = value;
    }
    function merge(r, c, endRow, endCol) {
      merges.push({ s: { r: r - 1, c: c - 1 }, e: { r: endRow - 1, c: endCol - 1 } });
    }
    put(1, dir, 'Отчёт за 2026 год');
    put(3, dir, 'Направление '); put(3, model, 'Модель');
    merge(3, dir, 5, dir); merge(3, model, 5, model);
    put(3, first, 'I квартал'); merge(3, first, 3, first + 4);
    put(5, first, 'Январь'); merge(5, first, 5, first + 1);
    put(5, first + 2, 'Промежуточный итог'); put(5, first + 4, 'Февраль');
    // Нарастающий итог расположен в верхней строке двухуровневой шапки.
    put(3, first + 5, 'Итого 2 мес.'); merge(3, first + 5, 5, first + 5);
    put(5, first + 6, 'Март');
    let r = 6;
    for (const [label, factor] of [['Регионы', 3], ['Дилеры', 1], ['Ключевые клиенты', 2]]) {
      const scale = factor * (sheetIndex ? 10 : 1);
      put(r, dir, label); merge(r, dir, r + 7, dir);
      for (const [j, desc] of ['Валдай 8', 'Валдай 12', 'Валдай 18', 'Валдай 33', 'Валдай 45', 'Валдай 45про'].entries()) {
        put(r, model, desc);
        put(r, first, (2 * j + 1) * scale); merge(r, first, r, first + 1);
        put(r, first + 2, 777); put(r, first + 4, (2 * j + 2) * scale);
        put(r, first + 6, 888);
        r++;
      }
      put(r, model, 'итого НАЗ'); put(r, first + 4, 6 * scale);
      put(r + 1, model, 'итого НГА'); put(r + 1, first + 4, 36 * scale);
      r += 2;
    }
    put(r, model, 'НАЗ'); put(r + 1, model, 'Валдай 8'); put(r + 1, first + 4, 9999);
    if (sheetIndex) edit({ put, first, dir, model });
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet['!merges'] = merges;
    sheet['!cols'] = [];
    sheet['!cols'][first - 1] = { hidden: true };
    XLSX.utils.book_append_sheet(wb, sheet, name);
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellStyles: true });
}

const old = [1, 2], shifted = [8, 9], separated = [8, 11];
for (const [label, layout] of [
  ['A/B на обоих листах', [old, old]],
  ['A/B на «Планах», H/I на «Отгрузках»', [old, shifted]],
  ['H/I на «Планах», H/K на «Отгрузках»', [shifted, separated]],
]) {
  test(label + ' — февраль и январь–февраль по всем направлениям', async () => {
    const result = await app.readMeeting(source(layout), 2, 2026);
    for (const [sheet, { monthly, ytd }] of result.entries()) {
      for (const [d, factor] of [1, 2, 3].entries()) {
        const k = factor * (sheet ? 10 : 1);
        assert.deepEqual(Array.from(monthly[d]), [2, 4, 6, 8, 22].map(v => v * k));
        assert.deepEqual(Array.from(ytd[d]), [10, 68].map(v => v * k));
      }
    }
  });
}

test('заполненный накопительный итог группы имеет приоритет, в том числе нулевой', async () => {
  const data = source([old, shifted], ({ put, first }) => {
    put(12, first + 5, 0); put(13, first + 5, 747);
  });
  const [, fact] = await app.readMeeting(data, 2, 2026);
  assert.deepEqual(Array.from(fact.ytd[2]), [0, 747]);
  assert.deepEqual(Array.from(fact.monthly[2]), [60, 120, 180, 240, 660]);
});

for (const [name, edit, expected] of [
  ['нет направления', ({ put }) => put(3, 8, null), /«Отгрузки» не найден заголовок «Направление»/],
  ['нет модели', ({ put }) => put(3, 9, null), /«Отгрузки» не найден заголовок «Модель»/],
  ['нет обоих заголовков', ({ put }) => { put(3, 8, null); put(3, 9, null); }, /«Отгрузки» не найдены заголовки «Направление» и «Модель»/],
  ['месяц только в посторонней таблице', ({ put, first }) => { put(5, first + 4, null); put(33, first + 4, 'февраль'); }, /«Отгрузки».*отсутствуют месяцы \(февраль\)/],
  ['неоднозначный месяц', ({ put, first }) => put(5, first + 2, 'январь'), /«Отгрузки».*«январь».*J и L/],
  ['неизвестное направление', ({ put }) => put(6, 8, 'другое'), /Отгрузки!H6.*другое/],
  ['неизвестная модель', ({ put }) => put(8, 9, '55'), /Отгрузки!I8.*55/],
  ['повтор другой записи той же модели', ({ put }) => put(10, 9, '45 PRO'), /повторяется.*Отгрузки!I11/],
]) {
  test(name, async () => assert.rejects(app.readMeeting(source([old, shifted], edit), 2, 2026), expected));
}

test('в презентации обновляются подпись периода и значения общих формул Excel', async () => {
  const zip = new app.JSZip();
  for (const [i, height] of [9, 26, 6].entries()) {
    const sheet = XLSX.utils.aoa_to_sheet(Array.from({ length: height }, () => ['строка']));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, 'Таблица');
    const data = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const embedded = await app.JSZip.loadAsync(data);
    const xmlPath = 'xl/worksheets/sheet1.xml';
    let xml = await embedded.file(xmlPath).async('string');
    // У зависимых ячеек нет текста формулы. 999 имитирует кэш прошлого месяца.
    const formulas = i === 2 ? [
      [3, '<c r="J3"><f t="shared" si="0" ref="J3:K5">SUM(B3,F3)</f><v>999</v></c>'],
      [5, '<c r="K5"><f t="shared" si="0"/><v>999</v></c>'],
    ] : [
      [2, '<c r="E2"><f t="shared" si="0" ref="E2:E3">IF(C2=0,"—",D2/C2)</f><v>999</v></c><c r="F2"><f t="shared" si="1" ref="F2:F3">D2-C2</f><v>999</v></c>'],
      [3, '<c r="E3"><f t="shared" si="0"/><v>999</v></c><c r="F3"><f t="shared" si="1"/><v>999</v></c>'],
    ];
    for (const [r, cells] of formulas) {
      xml = xml.replace(new RegExp('(<row r="' + r + '"[^>]*>.*?)</row>'), '$1' + cells + '</row>');
    }
    embedded.file(xmlPath, xml);
    zip.file('ppt/embeddings/Microsoft_Excel_Worksheet' + (i || '') + '.xlsx', await embedded.generateAsync({ type: 'uint8array' }));
  }
  zip.file('ppt/slides/slide1.xml', '<t>октябрь</t>');
  zip.file('ppt/slides/slide2.xml', '<t>Исполнение плановых показателей за 10 месяцев 2026 года</t>');
  zip.file('ppt/media/image9.emf', new Uint8Array());
  zip.file('ppt/slides/_rels/slide1.xml.rels', '<Relationship Target="../media/image9.emf"/>');
  const data = await app.readMeeting(source([old, shifted]), 2, 2026);
  const previews = [];
  const result = await app.updateMeeting(await zip.generateAsync({ type: 'uint8array' }), data, 2, 2026,
    async grid => { previews.push(grid); return new Uint8Array(); });
  assert.equal(previews[0][2][4], '10');  // 240 / 24
  assert.equal(previews[0][2][5], '216'); // 240 - 24
  assert.equal(previews[1][2][5], '36');  // дилеры: 40 - 4
  assert.equal(previews[2][4][10], '2340'); // региональный факт НАЗ + НГА
  const pptx = await app.JSZip.loadAsync(result.bytes);
  assert.equal(pptx.file('ppt/media/image9.emf'), null);
  assert.match(await pptx.file('ppt/slides/_rels/slide1.xml.rels').async('string'), /image9\.png/);
  const wb = XLSX.read(await pptx.file('ppt/embeddings/Microsoft_Excel_Worksheet.xlsx').async('uint8array'), { type: 'array' });
  assert.equal(wb.Sheets['Таблица'].E3.v, 10);
  assert.equal(wb.Sheets['Таблица'].F3.v, 216);
  assert.match(await pptx.file('ppt/slides/slide2.xml').async('string'), /за 2 месяца 2026 года/);
});

// Шаблон может быть за прошлый период: подпись обязана обновиться и по месяцу,
// и по году, и по числу месяцев — иначе таблицы пересчитаны, а период старый.
async function deck(slide1,slide2){
 const zip=new app.JSZip();
 for(const [i,height] of [9,26,6].entries()){
  const sheet=XLSX.utils.aoa_to_sheet(Array.from({length:height},()=>['строка']));
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,sheet,'Таблица');
  const embedded=await app.JSZip.loadAsync(XLSX.write(wb,{type:'buffer',bookType:'xlsx'}));
  zip.file('ppt/embeddings/Microsoft_Excel_Worksheet'+(i||'')+'.xlsx',await embedded.generateAsync({type:'uint8array'}));
 }
 zip.file('ppt/slides/slide1.xml',slide1);
 zip.file('ppt/slides/slide2.xml',slide2);
 for(const i of [9,10,11])zip.file('ppt/media/image'+i+'.emf',new Uint8Array());
 return zip.generateAsync({type:'uint8array'});
}
const fake=[{monthly:[[1,2,3,4,5],[6,7,8,9,10],[11,12,13,14,15]],ytd:[[1,2],[3,4],[5,6]]},
            {monthly:[[1,1,1,1,1],[2,2,2,2,2],[3,3,3,3,3]],ytd:[[1,1],[1,1],[1,1]]}];
const runs=(...parts)=>parts.map(t=>'<a:t>'+t+'</a:t>').join('');
for(const [name,slide1,slide2,month,expect1,expect2] of [
 ['подпись периода: месяц, год и число месяцев',
  runs('Исполнение плановых показателей за ','сентябрь',' 2025 ','года'),
  '<a:t>Исполнение плановых показателей за 9 месяцев 2025 года</a:t>',11,
  /за ноябрь 2026 года/,/за 11 месяцев 2026 года/],
 ['шаблон с сокращением «мес.» сохраняет сокращение',
  runs('октябрь 2025'),
  '<a:t>Исполнение плановых показателей за 10 мес. 2025 года</a:t>',11,
  /ноябрь 2026/,/за 11 мес\. 2026 года/],
 ['единственное число месяца',
  runs('Исполнение плановых показателей за ','декабрь',' 2025 ','года'),
  '<a:t>Исполнение плановых показателей за 12 месяцев 2025 года</a:t>',1,
  /за январь 2026 года/,/за 1 месяц 2026 года/],
 ['месяц и год в одном прогоне',
  runs('Исполнение плановых показателей за октябрь 2025 года'),
  '<a:t>Исполнение плановых показателей за 10 месяцев 2025 года</a:t>',3,
  /за март 2026 года/,/за 3 месяца 2026 года/],
]){
 test(name,async()=>{
  const out=await app.updateMeeting(await deck(slide1,slide2),fake,month,2026,async()=>new Uint8Array());
  const pptx=await app.JSZip.loadAsync(out.bytes);
  const t1=await pptx.file('ppt/slides/slide1.xml').async('string');
  const t2=await pptx.file('ppt/slides/slide2.xml').async('string');
  const textOf=xml=>[...xml.matchAll(/<(?:a:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:a:)?t>/g)].map(m=>m[1]).join('');
  assert.match(textOf(t1),expect1);
  assert.match(textOf(t2),expect2);
  assert.doesNotMatch(textOf(t1),/сентябр|октябр|декабр|2025/);
  assert.doesNotMatch(textOf(t2),/2025/);
 });
}
