/* Universal office QA, narrow validated tasks, no network except local mock checkout.
 * Reuses vendored XLSX and the current PomFormat / PomPdfExcel cores.
 */
(function(){
'use strict';
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const fail=m=>{throw new Error(m)};
const MAX=10*1024*1024,MAXROWS=20000,MAXCOL=80;
const empty=c=>c===null||c===undefined||c.v==='';
const str=v=>({t:'s',v:String(v)}),num=v=>({t:'n',v:Number(v)});
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const headerNorm=v=>String(v).trim().normalize('NFC').toLocaleLowerCase('ru');
const safeName=n=>String(n).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,120)||'Документ';
function assert(b,msg){if(!b)fail(msg)}
function checkAbort(signal){if(signal?.aborted)throw signal.reason instanceof Error?signal.reason:Error('Обработка отменена.');}
async function hash(bytes){const dg=await crypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(dg)].map(x=>x.toString(16).padStart(2,'0')).join('')}
function signature(bytes){return bytes[0]===80&&bytes[1]===75}
function zipGuard(bytes){
 assert(bytes.length<=MAX&&signature(bytes),'Не ZIP-контейнер DOCX/XLSX или превышен лимит 10 МБ.');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 let e=-1;for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--){if(v.getUint32(p,true)===0x06054b50&&p+22+v.getUint16(p+20,true)===bytes.length){e=p;break}}
 assert(e>=0,'Повреждён ZIP: нет окончания каталога.');
 let n=v.getUint16(e+10,true),size=v.getUint32(e+12,true),p=v.getUint32(e+16,true);assert(n>0&&n<=512&&p+size===e&&v.getUint16(e+4,true)===0&&v.getUint16(e+6,true)===0,'ZIP64, многотомный или слишком сложный архив не поддержан.');
 let un=0;const seen=new Set();
 for(let i=0;i<n;i++){
  assert(p+46<=e&&v.getUint32(p,true)===0x02014b50,'Повреждён каталог ZIP.');
  const flags=v.getUint16(p+8,true),method=v.getUint16(p+10,true),compressed=v.getUint32(p+20,true),unc=v.getUint32(p+24,true),nameLen=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true),offset=v.getUint32(p+42,true);
  const end=p+46+nameLen+extra+comment;
  assert(end<=e&&offset+30<=e&&(flags&1)===0&&[0,8].includes(method),'Зашифрованный или некорректный архив.');
  assert(v.getUint32(offset,true)===0x04034b50,'Повреждён заголовок ZIP.');
  const start=offset+30+v.getUint16(offset+26,true)+v.getUint16(offset+28,true);
  assert(start+compressed<=v.getUint32(e+16,true),'Некорректный размер ZIP-части.');
  const name=new TextDecoder('utf-8',{fatal:true}).decode(bytes.slice(p+46,p+46+nameLen));
  assert(name&&!name.startsWith('/')&&!name.includes('\\')&&!name.split('/').includes('..')&&!seen.has(name),'Небезопасное или повторное имя части ZIP.');
  seen.add(name);un+=unc;assert(unc<=20*1024*1024&&un<=40*1024*1024,'Архив слишком велик после распаковки.');
  p=end;
 }assert(p===e,'Несогласованный ZIP-каталог.');
 return seen;
}
function xml(s,label){const d=new DOMParser().parseFromString(s,'application/xml');assert(!d.getElementsByTagNameNS('*','parsererror').length,'Некорректный XML: '+label);return d}
async function verifyZipXml(z){for(const f of Object.values(z.files)){if(!f.dir&&/\.(xml|rels)$/i.test(f.name))xml(await f.async('string'),f.name)}}
function canonical(n,skip){
 if(n.nodeType===3||n.nodeType===4)return ['text',n.nodeValue];
 if(n.nodeType!==1)return null;
 if(skip&&n.namespaceURI===W&&['pPr','rPr','pgSz','pgMar'].includes(n.localName))return null;
 const a=Array.from(n.attributes).filter(x=>x.namespaceURI!=='http://www.w3.org/2000/xmlns/').map(x=>[x.namespaceURI||'',x.localName,x.value]).sort((x,y)=>JSON.stringify(x).localeCompare(JSON.stringify(y)));
 return [n.namespaceURI||'',n.localName,a,Array.from(n.childNodes).map(x=>canonical(x,skip)).filter(x=>x!==null)];
}
async function word(files,settings){
 assert(['vak','gost732'].includes(settings?.profile),'Неподдерживаемый профиль Word. Выберите явно доступный типовой профиль; требования другого журнала не подставляются автоматически.');
 assert(files.length===1&&/\.docx$/i.test(files[0].name),'Выберите ровно один DOCX с готовым текстом.');
 const {bytes}=files[0];zipGuard(bytes);const old=await JSZip.loadAsync(bytes,{checkCRC32:true});await verifyZipXml(old);
 assert(old.file('word/document.xml')&&old.file('word/_rels/document.xml.rels')&&old.file('[Content_Types].xml'),'Нет обязательных частей DOCX.');
 assert(!Object.keys(old.files).some(x=>/vbaProject|word\/embeddings\/|_xmlsignatures\//i.test(x)),'Документ с макросами, встроенными объектами или цифровой подписью не поддерживается.');
 const doc=xml(await old.file('word/document.xml').async('string'),'document.xml');
 assert(doc.documentElement.namespaceURI===W&&doc.documentElement.prefix==='w','Неподдерживаемая разметка Word.');
 assert(doc.getElementsByTagNameNS(W,'sectPr').length===1,'Для первой версии нужен один раздел с заданными параметрами страницы.');
 const complex=['ins','del','moveFrom','moveTo','altChunk','sdt','sectPrChange','titlePg'];
 assert(!complex.some(k=>doc.getElementsByTagNameNS(W,k).length),'Есть исправления, особые поля или разметка раздела; сохранение не гарантируется. Используйте индивидуальные решения.');
 const key=settings.profile;
 const p={...PomFormat.PRESETS[key],captions:'keep',refStyle:'keep',upperStructural:false,dropEmpty:false,noFirstNum:false,pageNum:'none',preserveText:true};
 const result=await PomFormat.formatDocx(bytes,p);
 const z=await JSZip.loadAsync(result.bytes,{checkCRC32:true});await verifyZipXml(z);
 const newDoc=xml(await z.file('word/document.xml').async('string'),'result.xml');
 assert(same(canonical(doc.documentElement,true),canonical(newDoc.documentElement,true)),'Проверка сохранности: изменились текст/структура/объекты. Выгрузка остановлена.');
 const oldParts=Object.values(old.files).filter(f=>!f.dir).map(f=>f.name).sort(),newParts=Object.values(z.files).filter(f=>!f.dir).map(f=>f.name).sort();
 assert(same(oldParts,newParts),'Состав частей DOCX изменён.');
 for(const name of oldParts){if(name==='word/document.xml')continue;
  assert(await hash(await old.file(name).async('uint8array'))===await hash(await z.file(name).async('uint8array')),'Изменилась защищённая часть '+name);}
 // The formatter may adjust typography and margins, but not existing semantic markings.
 for(const tag of ['r','p']){
  const aa=Array.from(doc.getElementsByTagNameNS(W,tag)),bb=Array.from(newDoc.getElementsByTagNameNS(W,tag));
  assert(aa.length===bb.length,'Изменилось число элементов Word.');
  const propTag=tag+'Pr',protectedTags=tag==='r'?['color','highlight','u','strike','dstrike','vanish','vertAlign','i','iCs','b','bCs']:['numPr','pageBreakBefore','outlineLvl','keepNext','keepLines','rPr'];
  const props=n=>Array.from(Array.from(n.children).find(c=>c.namespaceURI===W&&c.localName===propTag)?.children||[]);
  aa.forEach((n,i)=>{const after=props(bb[i]);for(const p of props(n).filter(c=>c.namespaceURI===W&&protectedTags.includes(c.localName))){
   const v=after.find(c=>c.namespaceURI===W&&c.localName===p.localName);
   assert(v&&same(canonical(p,false),canonical(v,false)),'Изменено значимое оформление '+p.localName+'.');
  }});
 }
 const oldSize=doc.getElementsByTagNameNS(W,'pgSz')[0],newSize=newDoc.getElementsByTagNameNS(W,'pgSz')[0];
 if(oldSize)assert(newSize&&same(canonical(oldSize,false),canonical(newSize,false)),'Изменился размер страницы.');
 const oldMar=doc.getElementsByTagNameNS(W,'pgMar')[0];
 const mar=newDoc.getElementsByTagNameNS(W,'pgMar')[0];
 for(const k of ['header','footer','gutter'])if(oldMar?.hasAttributeNS(W,k))assert(mar?.getAttributeNS(W,k)===oldMar.getAttributeNS(W,k),'Изменена настройка колонтитула/переплёта.');
 assert(mar&&['left','right','top','bottom'].every(k=>Number(mar.getAttributeNS(W,k))===Math.round(p[k]*1440/25.4)),'Не применились поля документа.');
 const runs=Array.from(newDoc.getElementsByTagNameNS(W,'r')).filter(r=>Array.from(r.children).some(c=>c.namespaceURI===W&&c.localName==='t'));
 assert(runs.length>0,'Нет готового текста для оформления.');
 for(const run of runs){const rPr=Array.from(run.children).find(c=>c.namespaceURI===W&&c.localName==='rPr'),f=rPr?.getElementsByTagNameNS(W,'rFonts')[0];
  assert(f&&f.getAttributeNS(W,'ascii')===p.font,'Не применился шрифт одного из текстовых фрагментов.');}
 const text=Array.from(newDoc.getElementsByTagNameNS(W,'t')).map(x=>x.textContent).join(' ');
 return {bytes:result.bytes,name:safeName(files[0].name.replace(/\.docx$/i,''))+' — оформлено.docx',mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',report:['Профиль: '+p.name,'Текст, структура, состав и защищённые части совпали. Фрагментов текста: '+runs.length+'.','Поля, шрифт, исходный размер страницы и значимые выделения проверены. Библиография, формулы и исходник не заменялись.','Ограничение: типовые настройки; исходный формат страницы сохранён. Вёрстка, A4 по требованиям журнала и номера страниц требуют проверки.'],preview:[{name:'Текст после оформления (первые 1500 знаков)',rows:[[text.slice(0,1500)]]}],review:true};
}
function parseCSV(bytes){
 let t;try{t=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{fail('CSV должен быть в UTF-8 (пересохраните файл).')}
 t=t.replace(/^\uFEFF/,'');
 let counts={';':0,',':0,'\t':0},q=false;
 for(let i=0;i<t.length;i++){let c=t[i];if(c==='"'){if(q&&t[i+1]==='"'){i++;continue}q=!q}else if(!q&&(c==='\n'||c==='\r'))break;else if(!q&&Object.hasOwn(counts,c))counts[c]++}
 const ds=Object.entries(counts).sort((a,b)=>b[1]-a[1]);
 assert(ds[0][1]>0&&ds[0][1]>ds[1][1],'Неоднозначный разделитель CSV.');
 let sep=ds[0][0],rows=[],row=[],field='',mode=0;
 function pushField(){assert(row.length<MAXCOL,'CSV содержит слишком много столбцов.');row.push(readCell(str(field)));field='';mode=0}
 function pushRow(){pushField();rows.push(row);row=[];assert(rows.length<=MAXROWS+1,'Слишком много строк CSV.')}
 for(let i=0;i<t.length;i++){
  const ch=t[i];
  if(mode===1){if(ch==='"'){if(t[i+1]==='"'){field+='"';i++}else mode=2}else field+=ch;continue}
  if(ch===sep){pushField();continue}if(ch==='\n'||ch==='\r'){pushRow();if(ch==='\r'&&t[i+1]==='\n')i++;continue}
  if(mode===2)fail('Некорректные символы после кавычек CSV.');
  if(ch==='"'){assert(field==='','Кавычки внутри некавыченного поля CSV.');mode=1;continue}field+=ch;
 }
 assert(mode!==1,'Незакрытые кавычки CSV.');if(field||row.length||mode===2)pushRow();
 return rows.map(r=>r.map(c=>c.v===''?null:c))
}
function readCell(c){
 if(!c)return null;
 assert(!c.f&&!c.F&&!c.l&&!c.c&&c.t!=='e','Формула, ошибка, ссылка, комментарий или особая ячейка в таблице. Строгий режим не делает предположений.');
 if(c.t==='z'||c.v===undefined||c.v===null)return null;
 assert(['s','str','n','b'].includes(c.t),'Неподдерживаемый тип ячейки.');
 if(c.t==='n')assert(Number.isFinite(c.v),'Некорректное число.');
 if(c.t==='s'||c.t==='str'){assert(String(c.v).length<=32767&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(String(c.v)),'Недопустимая длина или символ ячейки.');return str(c.v)}
 return {t:c.t,v:c.v,...(c.t==='n'&&c.z&&c.z!=='General'?{z:c.z}:{})};
}
function tableFromRows(grid,source,offset=1){
 assert(grid.length>=2,'Нужны заголовок и хотя бы одна непустая строка: '+source);
 const header=grid[0];
 assert(header.length>=2&&header.length<=MAXCOL&&header.every(c=>c?.t==='s'&&c.v.trim()),'Заголовки должны быть непустым текстом: '+source);
 const cols=header.map(c=>headerNorm(c.v));assert(new Set(cols).size===cols.length,'Повторяющиеся заголовки: '+source);
 assert(!cols.includes(headerNorm('Источник'))&&!cols.includes(headerNorm('Исходная строка')),'Зарезервированное имя колонки: '+source);
 const rows=[],blank=[];
 grid.slice(1).forEach((r,j)=>{
  assert(r.length<=header.length,'В строке '+(offset+j+1)+' есть данные за пределами заголовков: '+source);
  const values=header.map((_,i)=>empty(r[i])?null:r[i]);
  if(values.every(x=>x===null)){blank.push(offset+j+1);return}
  rows.push({row:offset+j+1,values})
 });
 assert(rows.length,'После заголовка нет данных: '+source);
 return {header,cols,source,rows,blank};
}
// Independent ZIP/XML preflight before the workbook parser. An incorrect reported worksheet
// dimension or bad CRC must not turn a partial parse into a supposedly complete result.
async function verifyXlsxInput(file,signal){
 checkAbort(signal);zipGuard(file.bytes);
 const z=await JSZip.loadAsync(file.bytes,{checkCRC32:true});checkAbort(signal);await verifyZipXml(z);checkAbort(signal);
 const workbook=z.file('xl/workbook.xml');assert(workbook,'Нет обязательной части workbook.xml.');
 const S='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const wb=xml(await workbook.async('string'),'workbook.xml');
 assert(wb.documentElement.namespaceURI===S,'Неподдерживаемая разметка книги Excel.');
 const prop=wb.getElementsByTagNameNS(S,'workbookPr')[0];
 assert(!['1','true'].includes(prop?.getAttribute('date1904')),'Книга использует календарь Excel 1904: объединение остановлено, чтобы не исказить даты.');
 const sheets=Object.values(z.files).filter(f=>!f.dir&&/^xl\/worksheets\/[^/]+\.xml$/i.test(f.name));
 assert(sheets.length>0&&sheets.length<=20,'Неподдерживаемый состав листов.');
 const coord=s=>{
  const m=/^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(s||'');assert(m,'Некорректная координата диапазона листа.');
  const c=[...m[1]].reduce((n,x)=>n*26+x.charCodeAt(0)-64,0),r=Number(m[2]);assert(c<=16384&&r<=1048576,'Координата вне Excel.');
  return {r,c};
 };
 for(const f of sheets){
  checkAbort(signal);const d=xml(await f.async('string'),f.name);
  assert(d.documentElement.namespaceURI===S,'Неподдерживаемый лист.');
  const range=d.getElementsByTagNameNS(S,'dimension')[0]?.getAttribute('ref');
  assert(range,'В листе отсутствует объявленный диапазон данных.');
  const pair=range.split(':');assert(pair.length<=2,'Некорректный диапазон листа.');const a=coord(pair[0]),b=coord(pair[1]||pair[0]);
  assert(a.r<=b.r&&a.c<=b.c,'Некорректный диапазон листа.');
  const seen=new Set();
  for(const c of d.getElementsByTagNameNS(S,'c')){
   const addr=c.getAttribute('r'),p=coord(addr);
   assert(!seen.has(addr),'Повторная ячейка '+addr+' в XML листа.');seen.add(addr);
   assert(p.r>=a.r&&p.r<=b.r&&p.c>=a.c&&p.c<=b.c,'В XML есть ячейка '+addr+' за пределами объявленного диапазона; неполная выгрузка запрещена.');
  }
 }
}
function sheetsOf(file,index){
 let base=(index+1)+': '+file.name;
 if(/\.csv$/i.test(file.name)){assert(!signature(file.bytes),'CSV не должен быть ZIP.');return [tableFromRows(parseCSV(file.bytes),base)]}
 assert(/\.xlsx$/i.test(file.name),'Строгий режим принимает XLSX или UTF-8 CSV.');
 zipGuard(file.bytes);
 const book=XLSX.read(file.bytes,{type:'array',cellFormula:true,cellNF:true,cellDates:false,sheetStubs:true});
 assert(book.SheetNames.length>0&&book.SheetNames.length<=20,'Неподдерживаемое количество листов.');
 return book.SheetNames.map((name,si)=>{
  assert(!book.Workbook?.Sheets?.[si]?.Hidden,'Скрытый лист '+name+' — требуется отдельное решение, данные не будут пропущены.');
  const sheet=book.Sheets[name];assert(sheet&&sheet['!ref']&&!sheet['!merges']?.length,'Пустой лист или объединённые ячейки: '+name);
  const range=XLSX.utils.decode_range(sheet['!ref']);
  assert(range.e.r-range.s.r+1<=MAXROWS+1&&range.e.c-range.s.c+1<=MAXCOL,'Слишком большой диапазон: '+name);
  const grid=[];
  for(let r=range.s.r;r<=range.e.r;r++){let row=[];for(let c=range.s.c;c<=range.e.c;c++)row.push(readCell(sheet[XLSX.utils.encode_cell({r,c})]));grid.push(row)}
  return tableFromRows(grid,base+' / '+name,range.s.r+1);
 });
}
function cellAt(ws,r,c){return readCell(ws[XLSX.utils.encode_cell({r,c})])}
function makeBook(sheets){
 const wb=XLSX.utils.book_new();
 for(const sh of sheets){
  const ws={};
  let endC=Math.max(...sh.rows.map(r=>r.length))-1;
  sh.rows.forEach((r,i)=>r.forEach((v,j)=>{if(!empty(v))ws[XLSX.utils.encode_cell({r:i,c:j})]={...v}}));
  ws['!ref']=XLSX.utils.encode_range({s:{r:0,c:0},e:{r:sh.rows.length-1,c:Math.max(0,endC)}});
  XLSX.utils.book_append_sheet(wb,ws,sh.name);
 }
 const bytes=new Uint8Array(XLSX.write(wb,{bookType:'xlsx',type:'array',compression:true,cellStyles:true}));
 // Independent post-write decoding: exact types, values, formats and sheet order.
 const reopened=XLSX.read(bytes,{type:'array',cellFormula:true,cellNF:true,cellDates:false});
 assert(same(reopened.SheetNames,sheets.map(x=>x.name)),'Итоговые листы не совпали с планом.');
 for(const sh of sheets){const ws=reopened.Sheets[sh.name];const wanted=new Set();
  sh.rows.forEach((r,i)=>r.forEach((v,j)=>{const a=XLSX.utils.encode_cell({r:i,c:j});if(!empty(v))wanted.add(a);assert(same(empty(v)?null:v,cellAt(ws,i,j)),'Контроль результата: ячейка '+a+' листа '+sh.name+' не совпала.')}));
  for(const a of Object.keys(ws).filter(k=>k[0]!=='!'))assert(wanted.has(a)||empty(readCell(ws[a])),'Лишняя ячейка в результате: '+a);
 }
 return bytes;
}
function alignTable(t,cols){
 assert(t.cols.length===cols.length&&cols.every(c=>t.cols.includes(c)),'Колонки не совпадают: '+t.source+'. Объединение остановлено, ничего не пропущено.');
 const indices=cols.map(c=>t.cols.indexOf(c));
 return t.rows.map(r=>({...r,values:indices.map(i=>r.values[i])}))
}
function merge(files){
 assert(files.length>=2&&files.length<=10,'Нужно от 2 до 10 XLSX/CSV.');
 const ts=files.flatMap(sheetsOf),cols=ts[0].cols;
 const rows=[ts[0].header.concat([str('Источник'),str('Исходная строка')])],check=[[str('Источник'),str('Принято строк'),str('Пустых строк')]];
 for(const t of ts){const rr=alignTable(t,cols);assert(rows.length+rr.length<=MAXROWS+1,'Суммарно более 20 000 строк.');rr.forEach(r=>rows.push(r.values.concat([str(t.source),num(r.row)])));check.push([str(t.source),num(rr.length),num(t.blank.length)])}
 const bytes=makeBook([{name:'Свод',rows},{name:'Контроль',rows:check}]);
 return {bytes,name:'Свод — проверено.xlsx',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',report:['Файлов: '+files.length+'; листов/таблиц: '+ts.length+'.','Принято '+(rows.length-1)+' строк, пустых строк: '+ts.reduce((n,t)=>n+t.blank.length,0)+'.','Все непустые строки в точности повторены с исходным типом, источником и номером строки.','Колонки сопоставлены по однозначным заголовкам; формулы и неподдерживаемые формы не принимались.'],preview:[{name:'Свод (первые 25 строк)',rows:rows.slice(0,26).map(r=>r.map(x=>x?.v??''))},{name:'Контроль',rows:check.map(r=>r.map(x=>x.v))}],review:false};
}
function reconcile(files,settings){
 assert(files.length===2,'Нужны ровно два файла: старый и новый.');
 const a=sheetsOf(files[0],0),b=sheetsOf(files[1],1);assert(a.length===1&&b.length===1,'Сверка требует по одному листу в каждом файле.');
 const A=a[0],B=b[0];assert(typeof settings.key==='string'&&settings.key.trim(),'Подтвердите ключевой столбец.');const key=headerNorm(settings.key),idx=A.cols.indexOf(key);assert(idx>=0,'Не найден ключ «'+settings.key+'» в первой таблице.');
 const map=(t)=>{const m=new Map();for(const r of alignTable(t,A.cols)){const v=r.values[idx];assert(v&&String(v.v).trim()!=='','Пустой ключ в '+t.source+' строка '+r.row);
  const k=JSON.stringify([v.t,v.v]);assert(!m.has(k),'Дублирующийся ключ '+v.v+' в '+t.source+'.');m.set(k,r)}return m};
 const old=map(A),now=map(B);
 const rows=[[str('Ключ'),str('Статус'),str('Поле'),str('Было'),str('Стало'),str('Строка старого'),str('Строка нового')]],stats={added:0,removed:0,changed:0,same:0};
 for(const k of new Set([...old.keys(),...now.keys()])){
  const l=old.get(k),r=now.get(k),v=(l||r).values[idx];
  let status=!l?'added':!r?'removed':same(l.values,r.values)?'same':'changed';stats[status]++;
  const label={added:'Добавлено',removed:'Удалено',same:'Совпадает',changed:'Изменено'}[status];
  if(status==='same'){rows.push([v,str(label),null,null,null,num(l.row),num(r.row)]);continue}
  A.header.forEach((h,i)=>{if(i===idx&&(!l||!r))return;if(l&&r&&same(l.values[i],r.values[i]))return;rows.push([v,str(label),h,l?.values[i]??null,r?.values[i]??null,l?num(l.row):null,r?num(r.row):null])})
 }
 const report=['Старый файл: '+files[0].name+'; новый файл: '+files[1].name+'.','Ключ: '+settings.key+'; тип ключа сохраняется, похожие значения не объединяются автоматически.','Новых '+stats.added+', удалённых '+stats.removed+', изменённых '+stats.changed+', совпало '+stats.same+'.','Старых '+old.size+', новых '+now.size+'; проверены уникальность ключей и полное совпадение выходных ячеек.'];
 const check=[[str('Показатель'),str('Количество')],...Object.entries(stats).map(([k,v])=>[str({added:'Добавлено',removed:'Удалено',changed:'Изменено',same:'Совпадает'}[k]),num(v)])];
 assert(old.size===stats.removed+stats.changed+stats.same&&now.size===stats.added+stats.changed+stats.same,'Контроль количества ключей не сходится.');
 assert(rows.length<=MAXROWS*4,'Слишком много расхождений для прототипа.');
 const changedKeys=new Set(rows.slice(1).filter(r=>r[1].v==='Изменено').map(r=>JSON.stringify([r[0].t,r[0].v])));assert(changedKeys.size===stats.changed,'Изменения ключей/полей не совпали с контрольным числом.');
 const bytes=makeBook([{name:'Расхождения',rows},{name:'Контроль',rows:check}]);
 return {bytes,name:'Сверка — проверено.xlsx',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',report,preview:[{name:'Расхождения (первые 25 строк)',rows:rows.slice(0,26).map(r=>r.map(x=>x?.v??''))}],review:false};
}
async function pdf(files,signal){
 checkAbort(signal);
 assert(files.length===1&&/\.pdf$/i.test(files[0].name),'Выберите один PDF с текстовым слоем.');
 const b=files[0].bytes;assert(new TextDecoder().decode(b.slice(0,5))==='%PDF-','Неверная сигнатура PDF.');
 pdfjsLib.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.min.js';
 const task=pdfjsLib.getDocument({data:b.slice(),isEvalSupported:false,disableFontFace:true,useSystemFonts:true,disableAutoFetch:true});task.onPassword=()=>{task.destroy().catch(()=>{})};
 const cancel=()=>task.destroy().catch(()=>{});signal?.addEventListener('abort',cancel,{once:true});
 try{checkAbort(signal);
  const doc=await task.promise;assert(doc.numPages>0&&doc.numPages<=10,'До 10 страниц в тестовом режиме.');
  const pages=[];let cells=0;
  const imageOps=new Set(Object.entries(pdfjsLib.OPS).filter(([k])=>/paint.*image/i.test(k)).map(([,v])=>v));
  for(let i=1;i<=doc.numPages;i++){
   checkAbort(signal);const page=await doc.getPage(i);
   try{
    const ops=await page.getOperatorList();assert(!ops.fnArray.some(x=>imageOps.has(x)||x===pdfjsLib.OPS.paintImageMaskXObject),'Страница '+i+': в PDF есть изображение или скан. Строгий текстовый режим не даст неполный результат.');
    const vp=page.getViewport({scale:1}),content=await page.getTextContent({disableCombineTextItems:true}),p=PomPdfExcel.layout(content.items,vp,pdfjsLib.Util.transform);
    assert(p.tokenCount&&p.cuts.length>0&&!p.rotated,'Страница '+i+': нет однозначной текстовой таблицы или текст повёрнут.');
    Object.assign(p,PomPdfExcel.grid(p));const density=p.data.map(r=>r.filter(c=>String(c).trim()).length);assert(!density.some((n,j)=>n===1&&density.slice(0,j).some(k=>k>=2)&&density.slice(j+1).some(k=>k>=2)),'Страница '+i+': возможный перенос строки внутри таблицы — требуется ручная разметка.');assert(!p.crossing&&!p.collisions,'Страница '+i+': неоднозначные границы колонок. Требуется ручная проверка/иной режим.');
    cells+=p.data.length*(p.cuts.length+1);assert(cells<=60000,'Слишком много ячеек.');
    pages.push(p);
   }finally{page.cleanup()}
  }
  const bytes=await PomPdfExcel.workbook(JSZip,pages,false);
  const wb=XLSX.read(bytes,{type:'array',cellFormula:true,cellNF:true});
  assert(wb.SheetNames.length===pages.length+1,'Не все страницы вошли в XLSX.');
  pages.forEach((p,i)=>{const sheet=wb.Sheets['Стр '+(i+1)];assert(sheet,'Нет страницы в XLSX: '+(i+1));p.data.forEach((r,j)=>r.forEach((c,k)=>assert(same(c===''?null:str(c),cellAt(sheet,j,k)),'Ячейка страницы '+(i+1)+' не совпала с предпросмотром.')))});
  return {bytes,name:'PDF — таблицы.xlsx',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',report:['Страниц '+pages.length+', ячеек '+cells+'.','Текстовый слой; выходные ячейки совпали с предпросмотром. Качество исходной таблицы не гарантируется.','Сверьте ВСЕ строки с исходным PDF перед тестовым подтверждением. OCR/изображения пока не поддержаны.'],preview:pages.map((p,i)=>({name:'Страница '+(i+1),rows:p.data})),review:true};
 }finally{signal?.removeEventListener('abort',cancel);await task.destroy().catch(()=>{})}
}
async function loadInput(input,signal){
 assert(Array.isArray(input)&&input.length>0&&input.length<=10,'Выберите от 1 до 10 файлов.');
 let total=0,files=[];for(const f of input){checkAbort(signal);assert(typeof f.name==='string'&&f.name.length<=250&&f.size>0&&f.size<=MAX,'Пустой или слишком большой файл (до 10 МБ).');total+=f.size;assert(total<=20*1024*1024,'Суммарно не более 20 МБ.');files.push({name:f.name,bytes:new Uint8Array(await f.arrayBuffer())});checkAbort(signal)}return files;
}
// XLSX/CSV parsing, comparison, output generation and readback run in a dedicated
// worker. The independent ZIP/XML preflight remains in the browser document for DOMParser.
function workerJob(kind,files,settings,signal){
 checkAbort(signal);assert(typeof Worker==='function','Этот браузер не поддерживает изолированную обработку таблиц.');
 return new Promise((resolve,reject)=>{
  let w,done=false,timer;
  const finish=(fn,x)=>{if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener('abort',cancel);if(w)w.terminate();fn(x)};
  const cancel=()=>finish(reject,signal?.reason instanceof Error?signal.reason:Error('Обработка отменена.'));
  try{
   w=new Worker('/spreadsheet-worker.js');signal?.addEventListener('abort',cancel,{once:true});
   timer=setTimeout(()=>finish(reject,Error('Табличная обработка превысила лимит времени.')),42000);
   w.onmessage=e=>{const d=e.data;if(!d||typeof d.ok!=='boolean')return finish(reject,Error('Некорректный ответ рабочего потока.'));if(d.ok)finish(resolve,d.result);else finish(reject,Error(d.error||'Ошибка обработки таблицы.'))};
   w.onerror=e=>{e.preventDefault();finish(reject,Error('Не удалось выполнить изолированную обработку таблиц.'))};
   w.onmessageerror=()=>finish(reject,Error('Не удалось прочитать результат рабочего потока.'));
   if(signal?.aborted)return cancel();
   w.postMessage({kind,files,settings},files.map(f=>f.bytes.buffer));
  }catch(e){finish(reject,e)}
 });
}
async function process(kind,input,settings,signal){
 const files=await loadInput(input,signal);
 const inputHash=await hash(new TextEncoder().encode(JSON.stringify([kind,settings,await Promise.all(files.map(async f=>[f.name,await hash(f.bytes)]))])));
 checkAbort(signal);let result;
 if(kind==='merge'||kind==='reconcile'){
  for(const f of files)if(/\.xlsx$/i.test(f.name))await verifyXlsxInput(f,signal);
  result=await workerJob(kind,files,settings,signal);
 }else if(kind==='word')result=await word(files,settings);
 else if(kind==='pdf')result=await pdf(files,signal);
 else fail('Услуга ещё не включена.');
 checkAbort(signal);result.inputHash=inputHash;result.outputHash=await hash(result.bytes);checkAbort(signal);return result;
}
async function suggestKeys(input,signal){
 const files=await loadInput(input,signal);assert(files.length===2,'Загрузите старый и новый отчёты.');
 for(const f of files)if(/\.xlsx$/i.test(f.name))await verifyXlsxInput(f,signal);
 return workerJob('suggest',files,{},signal);
}
// Worker's synchronous compute stage, called only after the strict preflight.
function computeSuggestions(files){ const a=sheetsOf(files[0],0),b=sheetsOf(files[1],1);assert(a.length===1&&b.length===1,'Для подбора ключа нужен один лист в каждом файле.');
 const A=a[0],B=b[0],ar=alignTable(A,A.cols),br=alignTable(B,A.cols),out=[];
 const ids=(rr,i)=>{const set=new Set();for(const r of rr){const x=r.values[i];if(!x||!String(x.v).trim())return null;const k=JSON.stringify([x.t,x.v]);if(set.has(k))return null;set.add(k)}return set};
 A.cols.forEach((norm,i)=>{const l=ids(ar,i),r=ids(br,i);if(!l||!r)return;const overlap=[...l].filter(k=>r.has(k)).length;
  const name=A.header[i].v,likely=/^(артикул|vin|вин|код|id|идентификатор|инн|табельный номер|номер заказа|номер документа|sku|article|product id|key)$/iu.test(name.trim());
  out.push({name,overlap,old:l.size,new:r.size,likely});
 });
 out.sort((x,y)=>Number(y.likely)-Number(x.likely)||y.overlap-x.overlap||x.name.localeCompare(y.name,'ru'));
 return out;
}
function spreadsheetCompute(kind,files,settings){if(kind==='merge')return merge(files);if(kind==='reconcile')return reconcile(files,settings);if(kind==='suggest')return computeSuggestions(files);fail('Неизвестная табличная операция.');}
globalThis.OfficeQA={process,hash,zipGuard,suggestKeys,spreadsheetCompute};
})();
