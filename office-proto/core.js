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
const CRC_TABLE=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);return c>>>0});
const MAX_ZIP_PART=20*1024*1024,MAX_ZIP_TOTAL=40*1024*1024;
function zipGuard(bytes){
 assert(bytes.length>=22&&bytes.length<=MAX&&signature(bytes),'Не ZIP-контейнер DOCX/XLSX или превышен лимит 10 МБ.');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const u16=o=>v.getUint16(o,true),u32=o=>v.getUint32(o,true);
 let e=-1;for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--){if(u32(p)===0x06054b50&&p+22+u16(p+20)===bytes.length){e=p;break}}
 assert(e>=0,'Повреждён ZIP: нет окончания каталога.');
 const n=u16(e+10),size=u32(e+12),cd=u32(e+16);let p=cd;
 assert(n>0&&n<=512&&u16(e+8)===n&&p+size===e&&u16(e+4)===0&&u16(e+6)===0,'ZIP64, многотомный или слишком сложный архив не поддержан.');
 const parts=[],seen=new Set();let un=0;
 function extraFields(start,len){let a=start,end=start+len;while(a<end){assert(a+4<=end,'Повреждены дополнительные поля ZIP.');const id=u16(a),l=u16(a+2);assert(id!==1&&id!==0x7075,'ZIP64 или альтернативное имя ZIP-части не поддерживается.');a+=4+l;assert(a<=end,'Повреждены дополнительные поля ZIP.');}}
 for(let i=0;i<n;i++){
  assert(p+46<=e&&u32(p)===0x02014b50,'Повреждён каталог ZIP.');
  const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),compressed=u32(p+20),unc=u32(p+24),nameLen=u16(p+28),extra=u16(p+30),comment=u16(p+32),offset=u32(p+42);
  const end=p+46+nameLen+extra+comment;
  assert(end<=e&&offset+30<=cd&&u16(p+34)===0&&(flags&~0x080e)===0&&[0,8].includes(method),'Зашифрованный или некорректный архив.');
  assert(u32(offset)===0x04034b50,'Повреждён локальный заголовок ZIP.');
  const localNameLen=u16(offset+26),localExtra=u16(offset+28),start=offset+30+localNameLen+localExtra;
  assert(start<=cd&&start+compressed<=cd,'Некорректный размер ZIP-части.');
  assert(u16(offset+6)===flags&&u16(offset+8)===method&&localNameLen===nameLen,'Локальный заголовок ZIP не совпадает с каталогом.');
  const nameBytes=bytes.subarray(p+46,p+46+nameLen),localName=bytes.subarray(offset+30,offset+30+localNameLen);
  assert(nameBytes.every((x,j)=>x===localName[j]),'Локальное имя ZIP не совпадает с каталогом.');
  extraFields(p+46+nameLen,extra);extraFields(offset+30+localNameLen,localExtra);
  const name=new TextDecoder('utf-8',{fatal:true}).decode(nameBytes),normalized=name.normalize('NFC').toLowerCase(),segments=name.replace(/\/$/,'').split('/');
  assert(name&&!name.startsWith('/')&&!/[\x00-\x1f\\:]/.test(name)&&segments.every(x=>x&&x!=='.'&&x!=='..')&&!seen.has(normalized),'Небезопасное или повторное имя части ZIP.');
  seen.add(normalized);
  let stop=start+compressed;
  if(flags&8){
   assert([0,crc].includes(u32(offset+14))&&[0,compressed].includes(u32(offset+18))&&[0,unc].includes(u32(offset+22)),'Локальные размеры ZIP не совпадают с каталогом.');
   assert(stop+12<=cd,'Нет дескриптора данных ZIP.');if(u32(stop)===0x08074b50)stop+=4;
   assert(stop+12<=cd&&u32(stop)===crc&&u32(stop+4)===compressed&&u32(stop+8)===unc,'Дескриптор данных ZIP не совпадает с каталогом.');stop+=12;
  }else assert(u32(offset+14)===crc&&u32(offset+18)===compressed&&u32(offset+22)===unc,'Локальные CRC/размеры ZIP не совпадают с каталогом.');
  assert(method!==0||compressed===unc,'Размер несжатой ZIP-части не совпадает.');
  assert(!name.endsWith('/')||unc===0,'Каталог ZIP содержит данные.');
  un+=unc;assert(unc<=MAX_ZIP_PART&&un<=MAX_ZIP_TOTAL,'Архив слишком велик после распаковки.');
  parts.push({name,method,crc,compressed,unc,offset,start,stop});p=end;
 }
 assert(p===e,'Несогласованный ZIP-каталог.');
 // No two parts may claim the same bytes, gaps or unlisted payload are refused.
 let end=0;for(const x of parts.slice().sort((a,b)=>a.offset-b.offset)){assert(x.offset===end,'Перекрытие или непроверенный участок локальных ZIP-частей.');end=x.stop;}
 assert(end===cd,'Непроверенный участок перед ZIP-каталогом.');
 return parts;
}
async function verifyActualZip(bytes,signal){
 const parts=zipGuard(bytes);let total=0;
 for(const x of parts){
  checkAbort(signal);let length=0,crc=0xffffffff;
  function consume(chunk){
   checkAbort(signal);length+=chunk.byteLength;total+=chunk.byteLength;
   assert(length<=x.unc&&length<=MAX_ZIP_PART&&total<=MAX_ZIP_TOTAL,'Фактическая распаковка ZIP превышает заявленный размер или безопасный лимит.');
   for(const b of chunk)crc=CRC_TABLE[(crc^b)&255]^(crc>>>8);
  }
  const input=bytes.subarray(x.start,x.start+x.compressed);
  if(x.method===0){for(let i=0;i<input.length;i+=65536)consume(input.subarray(i,i+65536));}
  else{
   assert(typeof DecompressionStream==='function','Браузер не поддерживает проверку фактической распаковки ZIP.');
   let stream;try{stream=new DecompressionStream('deflate-raw')}catch{fail('Браузер не поддерживает безопасную проверку deflate ZIP.');}
   const reader=new Blob([input]).stream().pipeThrough(stream).getReader();
   const abort=()=>{reader.cancel().catch(()=>{});};signal?.addEventListener('abort',abort,{once:true});
   try{
    while(true){checkAbort(signal);let r;try{r=await reader.read()}catch(e){checkAbort(signal);fail('Повреждён поток распаковки ZIP.');}if(r.done)break;consume(r.value);}
   }finally{signal?.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});reader.releaseLock();}
  }
  checkAbort(signal);assert(length===x.unc&&((crc^0xffffffff)>>>0)===x.crc,'Фактическая длина или CRC ZIP не совпали с каталогом.');
 }
 return parts.length;
}
function xml(s,label){assert(!/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(s),'DTD/ENTITY XML не поддерживаются.');const d=new DOMParser().parseFromString(s,'application/xml');assert(!d.getElementsByTagNameNS('*','parsererror').length,'Некорректный XML: '+label);return d}
async function verifyZipXml(z){for(const f of Object.values(z.files)){if(!f.dir&&/\.(xml|rels)$/i.test(f.name))xml(await f.async('string'),f.name)}}

const REL_NS='http://schemas.openxmlformats.org/package/2006/relationships';
const HYPERLINK_TYPES=new Set(['http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink','http://purl.oclc.org/ooxml/officeDocument/relationships/hyperlink']);
async function verifyWordSafety(z,signal){
 const forbidden=/vbaProject|word\/embeddings\/|(?:^|\/)activeX\/|(?:^|\/)webextensions\/|(?:^|\/)customUI\/|_xmlsignatures\//i;
 assert(!Object.keys(z.files).some(x=>forbidden.test(x)),'Документ содержит активные компоненты или подпись, не поддерживаемые в QA.');
 const ct=z.file('[Content_Types].xml');assert(ct,'Нет типов содержимого DOCX.');
 const ctd=xml(await ct.async('string'),'Content_Types.xml');
 assert(!Array.from(ctd.documentElement.children).some(n=>/macroEnabled|vbaProject|activeX|oleObject/i.test(n.getAttribute('ContentType')||'')),'DOCX содержит тип активного компонента.');
 const safeField=instr=>/^(?:PAGE|NUMPAGES|SECTIONPAGES)(?:\s+\\\*\s+(?:MERGEFORMAT|Arabic|ROMAN))?$/i.test(instr.trim());
 for(const f of Object.values(z.files)){
  if(f.dir)continue;checkAbort(signal);
  if(/\.rels$/i.test(f.name)){
   const d=xml(await f.async('string'),f.name);const root=d.documentElement;
   assert(root.namespaceURI===REL_NS&&root.localName==='Relationships','Некорректная часть связей DOCX.');
   const seen=new Set();
   for(const rel of root.children){
    assert(rel.namespaceURI===REL_NS&&rel.localName==='Relationship','Неизвестный тип XML связи DOCX.');
    const id=rel.getAttribute('Id'),mode=rel.getAttribute('TargetMode'),target=rel.getAttribute('Target'),type=rel.getAttribute('Type');
    assert(id&&!seen.has(id)&&target&&type&&target===target.trim()&&!/[\x00-\x20\\]/.test(target),'Некорректная связь DOCX.');seen.add(id);
    assert(mode===null||mode==='Internal'||mode==='External','Неизвестный режим связи DOCX.');
    if(mode==='External'){
     assert(HYPERLINK_TYPES.has(type),'Внешняя активная связь DOCX: вложенный шаблон, изображение, объект или другой внешний ресурс. Оформление остановлено.');
     let u;try{u=new URL(target)}catch{fail('Небезопасный адрес гиперссылки DOCX.');}
     assert(['https:','http:','mailto:'].includes(u.protocol)&&!u.username&&!u.password,'Небезопасный адрес гиперссылки DOCX.');
    }else assert(!/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target),'Внешний адрес скрыт в локальной связи DOCX.');
   }
  }
  if(/^word\/.*\.xml$/i.test(f.name)){
   const d=xml(await f.async('string'),f.name);let active=null;
   for(const n of d.getElementsByTagName('*')){
    if(n.localName==='OLEObject')fail('Встроенный активный объект Word.');
    if(n.namespaceURI!==W)continue;
    assert(!['attachedTemplate','object','control','altChunk','subDoc','delInstrText'].includes(n.localName),'Активный элемент Word не поддержан: '+n.localName+'.');
    if(n.localName==='fldSimple'){
     assert(!active&&safeField(n.getAttributeNS(W,'instr')||''),'Поле Word не поддержано: разрешены только простые поля номеров страниц.');
    }else if(n.localName==='fldChar'){
     const type=n.getAttributeNS(W,'fldCharType');
     if(type==='begin'){assert(active===null,'Вложенное поле Word не поддержано.');active={code:'',separated:false};}
     else if(type==='separate'){
      assert(active&&!active.separated&&safeField(active.code),'Активная или неподдерживаемая инструкция поля Word.');active.separated=true;
     }else if(type==='end'){
      assert(active&&safeField(active.code),'Активная или неподдерживаемая инструкция поля Word.');active=null;
     }else fail('Неподдерживаемый тип поля Word.');
    }else if(n.localName==='instrText'){
     assert(active&&!active.separated,'Инструкция поля Word вне допустимой структуры.');active.code+=n.textContent;
     assert(active.code.length<=256,'Слишком длинная инструкция поля Word.');
    }
   }
   assert(active===null,'Незакрытое поле Word.');
  }
 }
 checkAbort(signal);
}

function canonical(n,skip){
 if(n.nodeType===3||n.nodeType===4)return ['text',n.nodeValue];
 if(n.nodeType!==1)return null;
 if(skip&&n.namespaceURI===W&&['pPr','rPr','pgSz','pgMar'].includes(n.localName))return null;
 const a=Array.from(n.attributes).filter(x=>x.namespaceURI!=='http://www.w3.org/2000/xmlns/').map(x=>[x.namespaceURI||'',x.localName,x.value]).sort((x,y)=>JSON.stringify(x).localeCompare(JSON.stringify(y)));
 return [n.namespaceURI||'',n.localName,a,Array.from(n.childNodes).map(x=>canonical(x,skip)).filter(x=>x!==null)];
}
// Read-only, label-based diagnostic for a single verified journal, not a formatter.
async function journalDiagnostic(files,signal){
 assert(files.length===1&&/\.docx$/i.test(files[0].name),'Выберите один DOCX для диагностики.');
 const {bytes}=files[0];await verifyActualZip(bytes,signal);const z=await JSZip.loadAsync(bytes,{checkCRC32:true});await verifyZipXml(z);await verifyWordSafety(z,signal);checkAbort(signal);
 assert(z.file('word/document.xml')&&z.file('[Content_Types].xml'),'Нет обязательных частей DOCX.');
 assert(!Object.keys(z.files).some(x=>/vbaProject|word\/embeddings\/|_xmlsignatures\//i.test(x)),'Документ с макросами, встроенными объектами или подписью не поддерживается.');
 const doc=xml(await z.file('word/document.xml').async('string'),'document.xml');
 const list=(n,k)=>Array.from(n.getElementsByTagNameNS(W,k));
 const attr=(n,k)=>n?.getAttributeNS(W,k)||'';
 const direct=(n,k)=>Array.from(n?.children||[]).find(x=>x.namespaceURI===W&&x.localName===k);
 const body=list(doc,'body')[0];assert(body,'Не найдена основная часть DOCX.');
 const paraText=p=>Array.from(p.getElementsByTagNameNS(W,'t')).map(n=>n.textContent).join('');
 const all=list(body,'p').map(paraText).filter(t=>t.trim());assert(all.length,'В тексте не найдено ни одного абзаца.');
 const paragraphs=Array.from(body.children).filter(n=>n.namespaceURI===W&&n.localName==='p');
 const lines=paragraphs.map(p=>({p,t:paraText(p).trim()}));
 const report=[],rows=[['Проверка','Наблюдение','Статус']];
 function add(label,value,state){rows.push([label,value,state]);report.push(label+': '+value+' ['+state+']')}
 const section=list(doc,'sectPr'),margins=section.map(p=>direct(p,'pgMar'));
 const marginOK=section.length>0&&margins.every(m=>m&&['left','right','top','bottom'].every(k=>attr(m,k)&&Math.abs(Number(attr(m,k))-1134)<=1));
 add('Поля 20 мм',marginOK?'Все '+section.length+' раздела: прямые значения 20 мм.':'Не удалось подтвердить 20 мм для всех разделов.',marginOK?'совпадает по XML':'проверить');
 const chars=Array.from(all.join(' ')).length;
 add('Объём 25–40 тыс. знаков','Приблизительно '+chars+' знаков с пробелами по текстовым абзацам, включая таблицы. Без текста внутри рисунков, полей и других специальных объектов; счётчик Word может отличаться.',chars<25000||chars>40000?'вне диапазона по оценке':'в диапазоне по оценке');
 const labels={ru:/^аннотация(?=\s|[:.—-]|$)\s*[:.—-]?\s*(.*)$/iu,en:/^abstract(?=\s|[:.—-]|$)\s*[:.—-]?\s*(.*)$/iu,ruk:/^ключевые\s+слова(?=\s|[:.—-]|$)\s*[:.—-]?\s*(.*)$/iu,enk:/^key\s*words(?=\s|[:.—-]|$)\s*[:.—-]?\s*(.*)$/iu};
 const indexes=Object.fromEntries(Object.entries(labels).map(([k,re])=>[k,lines.map((l,i)=>[i,l.t.match(re)]).filter(x=>x[1])]));
 function unique(k){return indexes[k].length===1?indexes[k][0]:null}
 function abstract(k,end,label,min){
  const a=unique(k),b=unique(end);
  if(!a||!b||a[0]>=b[0]){add(label,'Не найдена однозначная пара явных меток аннотации и ключевых слов.','проверить');return}
  const text=[a[1][1],...lines.slice(a[0]+1,b[0]).map(l=>l.t)].join(' ');
  const count=(text.match(/[\p{L}\p{N}]+(?:[-’'][\p{L}\p{N}]+)*/gu)||[]).length;
  add(label,count+' слов по явным меткам; ориентир не менее '+min+'. Язык, смысл и соответствие другой версии не проверены.',count<min?'короче ориентира':'длина совпадает по оценке');
 }
 abstract('ru','ruk','Русская аннотация',250);abstract('en','enk','Английская аннотация',250);
 for(const [k,label] of [['ruk','Русские ключевые слова'],['enk','Английские ключевые слова']]){
  const a=unique(k),v=a?.[1][1]?.trim();if(!v){add(label,'Не распознаны однозначно ключевые слова в строке с меткой.','проверить');continue}
  const parts=v.split(';').map(x=>x.trim()).filter(Boolean);add(label,parts.length+' элемента через точку с запятой; ориентир 5–6. Соответствие переводов вручную.',parts.length>=5&&parts.length<=6?'количество совпадает':'проверить');
 }
 add('УДК',lines.some(l=>/^УДК\s*[: ]?\s*[\d]/iu.test(l.t))?'Найдена явная метка с цифрой. Правильность кода вручную.':'Не найден явный УДК с цифрой.','проверить');
 const headTests=[/^\s*1[.)]\s*(?:введение|introduction)/iu,/^\s*2[.)]\s*(?:материал|метод|material|method)/iu,/^\s*3[.)]\s*(?:результат|result)/iu,/^\s*4[.)]\s*(?:заключение|вывод|conclusion)/iu];
 const marks=headTests.map(re=>lines.findIndex(l=>re.test(l.t))),headOK=marks.every((x,i)=>x>=0&&(i===0||x>marks[i-1]));
 add('Четыре основных раздела',marks.filter(x=>x>=0).length+' из 4 ожидаемых нумерованных заголовков распознаны; содержание не проверено.',headOK?'метки в порядке':'проверить');
 const refIndex=lines.findIndex(l=>/^(?:список\s+литературы\s*\/\s*references|references\s*\/\s*список\s+литературы)\s*$/iu.test(l.t));
 add('Библиография',refIndex>=0?'Найдена двуязычная метка объединённого списка.':'Не найдена явная двуязычная метка.','проверить');
 let inspected=0,explicit=0,mismatch=0,unknown=0;
 if(headOK){for(const {p,t} of lines.slice(marks[0]+1,refIndex>marks[0]?refIndex:lines.length)){
  if(!t||headTests.some(re=>re.test(t)))continue;
  inspected++;const pp=direct(p,'pPr'),sp=direct(pp,'spacing'),ind=direct(pp,'ind'),jc=direct(pp,'jc');
  let checks=[attr(sp,'line')?attr(sp,'line')==='360'&&attr(sp,'lineRule')==='auto':null,
   attr(ind,'firstLine')?Math.abs(Number(attr(ind,'firstLine'))-709)<=1:null,
   attr(jc,'val')?attr(jc,'val')==='both':null,
   attr(sp,'before')?attr(sp,'before')==='0':null,attr(sp,'after')?attr(sp,'after')==='0':null];
  for(const r of list(p,'r').filter(r=>paraText(r).trim())){
   const rp=direct(r,'rPr'),f=direct(rp,'rFonts'),sz=direct(rp,'sz');
   checks.push(attr(f,'ascii')&&attr(f,'hAnsi')?attr(f,'ascii')==='Times New Roman'&&attr(f,'hAnsi')==='Times New Roman':null,attr(sz,'val')?attr(sz,'val')==='28':null);
  }
  if(checks.includes(false))mismatch++;else if(checks.includes(null))unknown++;else explicit++;
 }}
 add('Основной текст: прямые параметры',inspected+' абзацев между распознанными заголовками и списком: '+explicit+' совпали по явным параметрам, '+mismatch+' имеют явные отличия, '+unknown+' требуют проверки наследования стилей. Подзаголовки и подписи также могут требовать иных правил.','проверить');
 const under=list(body,'u').filter(n=>!['none','0','false'].includes(attr(n,'val'))).length,repeated=all.filter(t=>/ {2,}/.test(t)).length;
 add('Подчёркивания / пробелы',under+' явных подчёркиваний; '+repeated+' абзацев с повторными обычными пробелами. Не удалены.','проверить');
 const comments=Object.keys(z.files).some(n=>/^word\/comments[^/]*\.xml$/i.test(n));
 const props=z.file('docProps/core.xml');let identity=false;
 if(props){const d=xml(await props.async('string'),'core.xml');identity=Array.from(d.documentElement.children).some(n=>['creator','lastModifiedBy'].includes(n.localName)&&n.textContent.trim())}
 const revision=['ins','del','moveFrom','moveTo'].some(k=>list(body,k).length);
 add('Скрытые сведения','Метаданные автора: '+(identity?'есть':'не обнаружены')+'; части комментариев: '+(comments?'есть':'не обнаружены')+'; исправления: '+(revision?'есть':'не обнаружены')+'. Даже отсутствие этих признаков не подтверждает анонимность.','ручная проверка');
 const tables=list(body,'tbl').length,drawings=list(body,'drawing').length,math=doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/officeDocument/2006/math','oMath').length;
 add('Таблицы, рисунки, формулы',tables+' / '+drawings+' / '+math+' объектов обнаружено; подписи, ссылки и вёрстка не проверены.','ручная проверка');
 add('Две версии для редакции','Нужны полная и обезличенная копии. Этот инструмент не создаёт их, не удаляет данные и не подтверждает анонимность.','ручная проверка');
 add('Что осталось','Названия, авторы, учреждения, смысл аннотаций, библиография и цитаты (включая DOI/переводы), фактическая вёрстка и требования к подаче.','ручная проверка');
 report.unshift('Вестник НГЛУ — предварительная диагностика, 31.12.2026. Источник: https://vestnik.lunn.ru/dlya-avtorov/','Бесплатно. Это не оформление, не проверка всей статьи и не гарантия принятия. Исходный DOCX не изменён. SHA-256 исходника: '+await hash(bytes));
 const out=new TextEncoder().encode(report.join('\n'));
 return {bytes:out,name:'Вестник НГЛУ — диагностика.txt',mime:'text/plain;charset=utf-8',report,preview:[],diagnostic:true};
}


// Narrow journal profile: only unambiguous plain body paragraphs, never metadata or bibliography.
async function lunnBody(files,signal){
 assert(files.length===1&&/\.docx$/i.test(files[0].name),'Выберите ровно один DOCX.');
 const {bytes}=files[0];await verifyActualZip(bytes,signal);const z=await JSZip.loadAsync(bytes,{checkCRC32:true});await verifyZipXml(z);await verifyWordSafety(z,signal);
 assert(z.file('word/document.xml')&&z.file('word/_rels/document.xml.rels')&&z.file('[Content_Types].xml'),'Нет обязательных частей DOCX.');
 assert(!Object.keys(z.files).some(x=>/vbaProject|word\/embeddings\/|_xmlsignatures\//i.test(x)),'Документ с макросами, встроенными объектами или подписью не поддерживается.');
 const d=xml(await z.file('word/document.xml').async('string'),'document.xml');
 assert(d.documentElement.namespaceURI===W&&d.documentElement.prefix==='w','Неподдерживаемая разметка Word.');
 const list=(n,k)=>Array.from(n.getElementsByTagNameNS(W,k)),direct=(n,k)=>Array.from(n?.children||[]).find(x=>x.namespaceURI===W&&x.localName===k);
 const attr=(n,k)=>n?.getAttributeNS(W,k)||'',set=(n,k,v)=>n.setAttributeNS(W,'w:'+k,String(v)),el=k=>d.createElementNS(W,'w:'+k);
 const bodies=list(d,'body'),sections=list(d,'sectPr');
 assert(bodies.length===1&&sections.length===1&&direct(bodies[0],'sectPr')===sections[0],'Нужен один обычный раздел Word.');
 assert(!['ins','del','moveFrom','moveTo','altChunk','sdt','sectPrChange','pPrChange','rPrChange','titlePg'].some(k=>list(d,k).length),'Есть исправления или особая разметка; оформление остановлено.');
 const body=bodies[0],pAll=list(d,'p'),rAll=list(d,'r');
 const textOf=p=>list(p,'t').map(x=>x.textContent).join('').trim(),lines=Array.from(body.children).filter(n=>n.namespaceURI===W&&n.localName==='p').map(p=>({p,t:textOf(p)}));
 const unique=(re,label)=>{const ids=lines.map((l,i)=>re.test(l.t)?i:-1).filter(i=>i>=0);assert(ids.length===1,'Нужна ровно одна явная метка: '+label+'.');return ids[0]};
 const labels=[[/^УДК\s*[: ]?\s*\d/iu,'УДК'],[/^аннотация(?=\s|[:.—-]|$)/iu,'Аннотация'],[/^ключевые\s+слова(?=\s|[:.—-]|$)/iu,'Ключевые слова'],[/^abstract(?=\s|[:.—-]|$)/iu,'Abstract'],[/^key\s*words(?=\s|[:.—-]|$)/iu,'Key words']];
 const heads=[[/^1[.)]\s*введение\s*$/iu,'1. Введение'],[/^2[.)]\s*материалы\s+и\s+методы\s*$/iu,'2. Материалы и методы'],[/^3[.)]\s*результаты(?:\s+и\s+обсуждение)?\s*$/iu,'3. Результаты'],[/^4[.)]\s*(?:заключение|выводы)\s*$/iu,'4. Заключение']];
 const mi=labels.map(([re,k])=>unique(re,k)),hi=heads.map(([re,k])=>unique(re,k)),ri=unique(/^(?:список\s+литературы\s*\/\s*references|references\s*\/\s*список\s+литературы)\s*$/iu,'Список литературы / References');
 const order=[...mi,...hi,ri];assert(order.every((v,i)=>i===0||v>order[i-1]),'Порядок явных меток НГЛУ не распознан.');
 // Do not infer short paragraphs, captions, lists, hyperlinks, objects, character styles or custom paragraph styles.
 const plain=p=>Array.from(p.children).every(n=>n.namespaceURI===W&&['pPr','r'].includes(n.localName))&&Array.from(p.children).filter(n=>n.namespaceURI===W&&n.localName==='r').every(r=>Array.from(r.children).every(n=>n.namespaceURI===W&&['rPr','t'].includes(n.localName))&&!direct(direct(r,'rPr'),'rStyle'));
 const eligible=({p,t})=>{const pr=direct(p,'pPr'),style=attr(direct(pr,'pStyle'),'val');return t.length>=60&&!/^(?:таблица|рисунок|рис\.|table|figure|fig\.|\d+[.)]|\s*[-•])/iu.test(t)&&(!style||style==='Normal')&&!direct(pr,'numPr')&&!direct(pr,'outlineLvl')&&!direct(pr,'framePr')&&plain(p)&&list(p,'t').length>0};
 const before=canonical(d.documentElement,false),undo=[],changed=[],skipped=[];
 // Ordered OOXML property insertion. Existing non-target properties stay byte-semantically unchanged.
 const pOrder='pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange'.split(' ');
 const rOrder='rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange'.split(' ');
 function prop(n,k,rank){let x=direct(n,k);if(x)return x;x=el(k);const at=rank.indexOf(k);const next=Array.from(n.children).find(c=>c.namespaceURI===W&&rank.indexOf(c.localName)>at);n.insertBefore(x,next||null);return x}
 function capture(n,kind,index,k){const orig=direct(n,k);undo.push({kind,index,k,orig:orig?.cloneNode(true)||null});if(orig)return orig;const x=el(k);n.insertBefore(x,n.firstChild);return x}
 function fmt(p){const pp=capture(p,'p',pAll.indexOf(p),'pPr');const sp=prop(pp,'spacing',pOrder);for(const k of ['beforeLines','afterLines','beforeAutospacing','afterAutospacing'])sp.removeAttributeNS(W,k);for(const [k,v] of Object.entries({before:0,after:0,line:360,lineRule:'auto'}))set(sp,k,v);
  const ind=prop(pp,'ind',pOrder);for(const k of ['hanging','hangingChars','firstLineChars','leftChars','rightChars','startChars','endChars','start','end'])ind.removeAttributeNS(W,k);for(const [k,v] of Object.entries({left:0,right:0,firstLine:709}))set(ind,k,v);
  set(prop(pp,'jc',pOrder),'val','both');set(prop(pp,'contextualSpacing',pOrder),'val',0);set(prop(pp,'snapToGrid',pOrder),'val',0);
  for(const r of list(p,'r').filter(r=>list(r,'t').length)){const rp=capture(r,'r',rAll.indexOf(r),'rPr'),f=prop(rp,'rFonts',rOrder);for(const k of ['asciiTheme','hAnsiTheme','eastAsiaTheme','cstheme','csTheme'])f.removeAttributeNS(W,k);for(const k of ['ascii','hAnsi','eastAsia','cs'])set(f,k,'Times New Roman');set(prop(rp,'sz',rOrder),'val',28);set(prop(rp,'szCs',rOrder),'val',28);}
 }
 for(let i=0;i<4;i++){const end=i===3?ri:hi[i+1];let count=0;for(const l of lines.slice(hi[i]+1,end)){if(!l.t)continue;if(eligible(l)){fmt(l.p);count++;changed.push(pAll.indexOf(l.p))}else skipped.push(pAll.indexOf(l.p))}assert(count>0,'В разделе '+heads[i][1]+' нет однозначного обычного абзаца (от 60 знаков).');}
 const mar=direct(sections[0],'pgMar');assert(mar,'Нет явных параметров полей страницы.');undo.push({kind:'sectPr',index:0,k:'pgMar',orig:mar.cloneNode(true)});for(const k of ['left','right','top','bottom'])set(mar,k,1134);
 checkAbort(signal);
 const docName='word/document.xml',parts=Object.values(z.files).filter(f=>!f.dir).map(f=>f.name).sort(),digests={};
 for(const n of parts)if(n!==docName){checkAbort(signal);digests[n]=await hash(await z.file(n).async('uint8array'))}
 const expected=canonical(d.documentElement,false);z.file(docName,new XMLSerializer().serializeToString(d),{createFolders:false});
 const out=await z.generateAsync({type:'uint8array',compression:'DEFLATE'});await verifyActualZip(out,signal);const test=await JSZip.loadAsync(out,{checkCRC32:true});await verifyZipXml(test);await verifyWordSafety(test,signal);
 assert(same(parts,Object.values(test.files).filter(f=>!f.dir).map(f=>f.name).sort()),'Изменён набор частей DOCX.');
 for(const [n,h] of Object.entries(digests)){checkAbort(signal);assert(await hash(await test.file(n).async('uint8array'))===h,'Изменилась защищённая часть '+n);}
 const rd=xml(await test.file(docName).async('string'),'result.xml');assert(same(expected,canonical(rd.documentElement,false)),'Повторное чтение DOCX не совпало.');
 const rdP=list(rd,'p'),rdR=list(rd,'r'),rdSect=list(rd,'sectPr');
 for(const u of undo){const n=(u.kind==='p'?rdP:u.kind==='r'?rdR:rdSect)[u.index],current=direct(n,u.k);assert(current,'Не найдена изменённая часть при обратной проверке.');if(u.orig)n.replaceChild(rd.importNode(u.orig,true),current);else n.removeChild(current)}
 assert(same(before,canonical(rd.documentElement,false)),'При обратной проверке найдены изменения вне разрешённых свойств.');
 return {bytes:out,name:safeName(files[0].name.replace(/\.docx$/i,''))+' — НГЛУ основной текст.docx',mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',report:['Вестник НГЛУ: ограниченное оформление основного текста и полей (источник https://vestnik.lunn.ru/dlya-avtorov/).','Обработано '+changed.length+' обычных абзацев: Times New Roman 14, 1,5, отступ 12,5 мм, выравнивание по ширине, интервалы 0. Поля 20 мм.','Пропущено '+skipped.length+' непустых специальных или коротких абзацев внутри разделов. Таблицы, изображения, формулы, заголовки, аннотации, авторы и библиография не изменены.','Обратная XML-проверка и хэши всех остальных частей совпали; исходный размер страницы и оформление специальных элементов сохранены.','Это не полное оформление для подачи: проверить разметку, язык, объём, ссылки, подписи, метаданные, две версии и фактическую вёрстку в Word вручную.'],preview:[{name:'Обработанные абзацы (начало)',rows:changed.slice(0,10).map(i=>[String(i+1),textOf(pAll[i]).slice(0,140)])}],review:true};
}

async function word(files,settings,signal){
 assert(['vak','gost732'].includes(settings?.profile),'Неподдерживаемый профиль Word. Выберите явно доступный типовой профиль; требования другого журнала не подставляются автоматически.');
 assert(files.length===1&&/\.docx$/i.test(files[0].name),'Выберите ровно один DOCX с готовым текстом.');
 const {bytes}=files[0];await verifyActualZip(bytes,signal);const old=await JSZip.loadAsync(bytes,{checkCRC32:true});await verifyZipXml(old);await verifyWordSafety(old,signal);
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
 const z=await JSZip.loadAsync(result.bytes,{checkCRC32:true});await verifyZipXml(z);await verifyWordSafety(z,signal);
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
 await verifyActualZip(file.bytes,signal);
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
 return z;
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

function safeRasterSize(bytes,kind){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let w=0,h=0;
 if(kind==='png'){assert(bytes.length>=24&&String.fromCharCode(...bytes.slice(12,16))==='IHDR','Некорректный PNG.');w=v.getUint32(16);h=v.getUint32(20);}
 else if(kind==='jpg'){
  let i=2;while(i+3<bytes.length){if(bytes[i++]!==255)break;while(bytes[i]===255)i++;const mark=bytes[i++];if(mark===0xd9||mark===0xda)break;if(mark===0x01||mark>=0xd0&&mark<=0xd7)continue;if(i+2>bytes.length)break;const size=v.getUint16(i);if(size<2||i+size>bytes.length)break;if([0xc0,0xc1,0xc2].includes(mark)&&size>=8){h=v.getUint16(i+3);w=v.getUint16(i+5);break;}i+=size;}
 }
 assert(w>0&&h>0&&w<=10000&&h<=10000&&w*h<=20000000,'Фото слишком велико или имеет неподдерживаемые размеры (до 20 мегапикселей).');
}
async function ocrWorkbook(pages,signal){
 checkAbort(signal);assert(pages.length>0&&pages.length<=3,'До трёх страниц OCR.');let total=0;
 for(const p of pages){assert(p.data.length>0&&p.cuts.length>0,'Нет таблицы OCR.');for(const r of p.data){assert(r.length===p.cuts.length+1&&r.every(v=>typeof v==='string'),'Изменилась структура OCR.');total+=r.length;assert(total<=1500,'Лимит 1500 ячеек OCR.');}}
 const bytes=await PomPdfExcel.workbook(JSZip,pages,false);checkAbort(signal);
 const wb=XLSX.read(bytes,{type:'array',cellFormula:true,cellNF:true});
 assert(wb.SheetNames.length===pages.length+1,'Не все страницы OCR вошли в Excel.');
 pages.forEach((p,i)=>{const sheet=wb.Sheets['Стр '+(i+1)];assert(sheet,'Страница отсутствует в XLSX.');
 p.data.forEach((r,j)=>r.forEach((c,k)=>assert(same(c===''?null:str(c),cellAt(sheet,j,k)),'Ячейка OCR не совпала с проверенным текстом.')))});
 return bytes;
}
async function ocr(files,settings,signal){
 assert(files.length===1&&/\.(pdf|png|jpe?g)$/i.test(files[0].name),'Выберите один PDF, PNG или JPEG.');
 const f=files[0],type=PomPdfOcr.kind(f.bytes);
 assert(type==='pdf'&&/\.pdf$/i.test(f.name)||type==='png'&&/\.png$/i.test(f.name)||type==='jpg'&&/\.jpe?g$/i.test(f.name),'Расширение и содержимое файла не совпадают.');
 if(type!=='pdf')safeRasterSize(f.bytes,type);
 assert(['rus+eng','rus','eng'].includes(settings?.lang),'Неизвестный язык OCR.');
 const session=PomPdfOcr.session(settings.lang,()=>{});let task=null,render=null;const pages=[];
 const cancel=()=>{session.cancel();try{render?.cancel()}catch{};task?.destroy().catch(()=>{});};
 signal?.addEventListener('abort',cancel,{once:true});let count=0;
 async function recognize(canvas,n){
  try{
   checkAbort(signal);const r=await session.recognize(canvas);checkAbort(signal);
   // Snap nearby token centre lines to a shared baseline for OCR (bounding box heights vary).
   // Conservative grouping; layout must still establish consistent column count.
   const items=r.items.slice().sort((a,b)=>a.transform[5]-b.transform[5]);let row=null;
   for(const it of items){const y=it.transform[5],h=Math.abs(it.transform[3]);
    if(!row||Math.abs(y-row.y)>Math.max(2,Math.min(h,row.h)*.55)){row={y,h};}
    it.transform=[...it.transform];it.transform[5]=row.y;
   }
   const p=PomPdfExcel.layout(items,r.viewport,r.transform);
   assert(p.tokenCount&&p.cuts.length>0&&!p.rotated,'Страница '+n+': OCR не нашёл однозначную таблицу.');
   Object.assign(p,PomPdfExcel.grid(p));assert(!p.crossing&&!p.collisions,'Страница '+n+': неясные границы колонок; выровняйте фото или используйте другой документ.');
   assert(p.data.length>=2&&p.data.every(row=>row.every(c=>c.trim())),'Страница '+n+': пустая или неоднозначная ячейка. В QA распознаём только полностью заполненные прямоугольные таблицы.');
   count+=p.data.length*(p.cuts.length+1);assert(count<=1500,'Лимит 1500 ячеек OCR.');
   p.ocr=true;p.low=r.low;p.total=r.total;p.confidence=r.confidence;p.thumbnail=PomPdfOcr.thumb(canvas);pages.push(p);
  }finally{canvas.width=canvas.height=1;}
 }
 try{
  checkAbort(signal);
  if(type==='pdf'){
   pdfjsLib.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.min.js';
   task=pdfjsLib.getDocument({data:f.bytes.slice(),isEvalSupported:false,disableFontFace:true,useSystemFonts:true,disableAutoFetch:true,maxImageSize:20000000});task.onPassword=()=>task.destroy().catch(()=>{});
   const doc=await task.promise;assert(doc.numPages>=1&&doc.numPages<=3,'До 3 страниц PDF для локального OCR QA.');
   for(let i=1;i<=doc.numPages;i++){checkAbort(signal);const p=await doc.getPage(i);try{const canvas=await PomPdfOcr.pdfCanvas(p,t=>{render=t});render=null;await recognize(canvas,i)}finally{render=null;p.cleanup()}}
  }else{const canvas=await PomPdfOcr.imageCanvas(new Blob([f.bytes],{type:type==='png'?'image/png':'image/jpeg'}));await recognize(canvas,1);}
  checkAbort(signal);const bytes=await ocrWorkbook(pages,signal);
  return {bytes,name:'OCR — проверенные таблицы.xlsx',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',ocr:true,pages,report:['Локальный OCR: '+pages.length+' стр., '+count+' ячеек. Низкая уверенность: '+pages.reduce((n,p)=>n+p.low,0)+' распознанных слов.','Распознавание не равно проверке: ошибка возможна даже в невыделенных ячейках. Сверьте ВСЕ значения по оригиналу, исправьте ошибки.','Режим QA: одна фотография или до 3 страниц PDF, только простые заполненные таблицы до 1500 ячеек. Структуру ячеек не меняем. Данные Excel сохраняются текстом.'],preview:[]};
 }finally{signal?.removeEventListener('abort',cancel);session.cancel();if(task)await task.destroy().catch(()=>{})}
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
// Batch reference patch: strict single-sheet OOXML, explicitly agreed plain-text cells only.
// Do not reserialize the workbook with SheetJS: all other ZIP parts and XML bytes are protected.
const SML='http://schemas.openxmlformats.org/spreadsheetml/2006/main',RP='http://schemas.openxmlformats.org/package/2006/relationships',RD='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const SHEET='xl/worksheets/sheet1.xml';
function addresses(s,label){
 assert(typeof s==='string','Укажите '+label+'.');
 const a=s.toUpperCase().trim().split(/[\s,;]+/).filter(Boolean);
 assert(a.length>0&&a.length<=30&&new Set(a).size===a.length,'Укажите от 1 до 30 различных ячеек: '+label+'.');
 for(const addr of a){const m=/^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(addr);assert(m,'Некорректная ячейка '+addr+'.');
 const col=[...m[1]].reduce((n,x)=>n*26+x.charCodeAt(0)-64,0);assert(col<=16384&&Number(m[2])<=1048576,'Ячейка вне диапазона Excel.')}
 return a;
}
const elements=n=>Array.from(n.children||[]);
function simpleText(n){
 assert(n&&elements(n).length===1&&elements(n)[0].namespaceURI===SML&&elements(n)[0].localName==='t'&&elements(elements(n)[0]).length===0,'Расширенное форматирование текста ячейки не поддерживается.');
 return elements(n)[0].textContent;
}
function literal(info,addr,allowBlank){
 const node=info.cells.get(addr);
 assert(node,'Ячейка '+addr+' отсутствует в '+info.name+'.');
 for(const m of info.doc.getElementsByTagNameNS(SML,'mergeCell')){const range=XLSX.utils.decode_range(m.getAttribute('ref')),p=XLSX.utils.decode_cell(addr);assert(!(p.r>=range.s.r&&p.r<=range.e.r&&p.c>=range.s.c&&p.c<=range.e.c)||p.r===range.s.r&&p.c===range.s.c,'Ячейка '+addr+' не является началом объединённой области.')}
 const ks=elements(node);assert(!ks.some(x=>x.localName==='f'),'Ячейка '+addr+' — формула в '+info.name+'.');
 assert(Array.from(node.attributes).every(a=>(!a.namespaceURI&&['r','s','t'].includes(a.localName))||(a.namespaceURI==='http://www.w3.org/2000/xmlns/'&&a.localName==='xmlns'&&a.value===SML)),'У ячейки '+addr+' есть дополнительные метаданные.');
 let t=node.getAttribute('t'),v;
 if(t==='inlineStr'){assert(ks.length===1&&ks[0].localName==='is','Неоднозначная строка '+addr+'.');v=simpleText(ks[0])}
 else if(t==='s'){assert(ks.length===1&&ks[0].localName==='v'&&/^\d+$/.test(ks[0].textContent),'Некорректная ссылка строки '+addr+'.');v=simpleText(info.shared[Number(ks[0].textContent)])}
 else if(allowBlank&&(!t||t==='n')&&!ks.length)v='';
 else fail('Ячейка '+addr+' должна быть обычным текстом, число/формула не изменяются.');
 assert(v.length<=32767&&!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v),'Недопустимый текст '+addr+'.');
 assert((allowBlank&&!v.trim())||(/[A-Za-zА-Яа-яЁё]/.test(v)&&!/^\s*\d/.test(v)&&!/\b[A-Z0-9]{17}\b/i.test(v)),'Ячейка '+addr+' похожа на число или уникальный идентификатор; изменение остановлено.');
 return {node,value:v};
}
async function batchDoc(file,signal){
 assert(/\.xlsx$/i.test(file.name),'Пакет принимает только XLSX.');
 const z=await verifyXlsxInput(file,signal);checkAbort(signal);
 assert(!Object.keys(z.files).some(n=>/vbaProject|externalLinks|embeddings|_xmlsignatures|activeX|connections|pivot|customXml/i.test(n)),'Дополнительные активные/подписанные компоненты книги не поддерживаются.');
 const wb=xml(await z.file('xl/workbook.xml').async('string'),'workbook');
 const sheets=Array.from(wb.getElementsByTagNameNS(SML,'sheet'));
 assert(sheets.length===1&&(!sheets[0].hasAttribute('state')||sheets[0].getAttribute('state')==='visible'),'Требуется один видимый лист.');
 const rel=z.file('xl/_rels/workbook.xml.rels');assert(rel&&z.file(SHEET),'Не найден стандартный лист sheet1.xml.');
 const rd=xml(await rel.async('string'),'workbook relationships');
 const matches=Array.from(rd.getElementsByTagNameNS(RP,'Relationship')).filter(x=>x.getAttribute('Id')===sheets[0].getAttributeNS(RD,'id'));
 assert(matches.length===1&&['worksheets/sheet1.xml','/xl/worksheets/sheet1.xml'].includes(matches[0].getAttribute('Target'))&&matches[0].getAttribute('Type').endsWith('/worksheet'),'Нестандартная связь листа.');
 for(const f of Object.values(z.files).filter(f=>!f.dir&&/\.rels$/i.test(f.name))){
  const d=xml(await f.async('string'),f.name);assert(!Array.from(d.getElementsByTagNameNS(RP,'Relationship')).some(x=>x.getAttribute('TargetMode')==='External'),'Внешние связи не поддерживаются.');
 }
 const rx=await z.file(SHEET).async('string'),doc=xml(rx,SHEET);
 const name=sheets[0].getAttribute('name'),dimension=doc.getElementsByTagNameNS(SML,'dimension')[0]?.getAttribute('ref');
 const cells=new Map(Array.from(doc.getElementsByTagNameNS(SML,'c')).map(n=>[n.getAttribute('r'),n]));
 const sharedPart=z.file('xl/sharedStrings.xml'),sharedRaw=sharedPart?await sharedPart.async('string'):null,sharedDoc=sharedRaw?xml(sharedRaw,'shared strings'):null,shared=sharedDoc?Array.from(sharedDoc.getElementsByTagNameNS(SML,'si')):[];
 const sharedCount=[...cells.values()].filter(n=>n.getAttribute('t')==='s').length;
 if(sharedDoc){const root=sharedDoc.documentElement;assert(root.namespaceURI===SML&&root.localName==='sst'&&root.prefix===null,'Нестандартная таблица общих строк.');
  for(const n of [...cells.values()].filter(n=>n.getAttribute('t')==='s')){const val=n.getElementsByTagNameNS(SML,'v')[0]?.textContent;assert(/^\d+$/.test(val||'')&&Number(val)<shared.length,'Невалидная ссылка на общую строку.')}
  if(root.hasAttribute('count'))assert(Number(root.getAttribute('count'))===sharedCount,'Счётчик общих строк не совпадает с листом.');
  if(root.hasAttribute('uniqueCount'))assert(Number(root.getAttribute('uniqueCount'))===shared.length,'Невалидный uniqueCount общих строк.');
 }else assert(sharedCount===0,'Нет таблицы общих строк.');
 // A raw XML token match has to identify exactly one cell; namespaced or exotic encodings fail closed.
 assert(doc.documentElement.prefix===null,'Нестандартный префикс разметки листа.');
 return {file,name,dimension,z,rx,doc,cells,shared,sharedRaw,sharedDoc,sharedCount};
}
function rawCell(rx,addr){
 const re=/<c(?=\s|>)[^>]*?(?:\/>|>[\s\S]*?<\/c\s*>)/g;
 const a=[...rx.matchAll(re)].filter(x=>new RegExp("\\br\\s*=\\s*(['\"])"+addr+"\\1").test(x[0].slice(0,x[0].indexOf('>')+1)));
 assert(a.length===1,'Ячейку '+addr+' невозможно однозначно найти в XML листа.');
 return {start:a[0].index,end:a[0].index+a[0][0].length,raw:a[0][0]};
}
async function patchBatch(files,settings,signal){
 assert(files.length>=2&&files.length<=25,'Нужен эталон и от 1 до 24 XLSX.');
 assert(settings?.confirmed===true,'Подтвердите точный список ячеек.');
 const edit=addresses(settings.edit,'изменяемые ячейки'),protectedCells=addresses(settings.protect,'защищённые ячейки');
 assert(!edit.some(x=>protectedCells.includes(x)),'Изменяемые и защищённые ячейки пересекаются.');
 assert(edit.length<=10,'В QA поддерживается не более 10 изменяемых ячеек.');
 const master=await batchDoc(files[0],signal),wanted=new Map();
 for(const addr of edit){const v=literal(master,addr,false).value;assert(v.trim(),'Эталонная ячейка '+addr+' пуста.');wanted.set(addr,v)}
 for(const addr of protectedCells)assert(master.cells.has(addr),'Защищённая ячейка '+addr+' не найдена в эталоне.');
 const archive=new JSZip(),diff=[],manifest=[];let changed=0,total=0,size=0;
 for(let i=1;i<files.length;i++){
  checkAbort(signal);
  const f=files[i],item=await batchDoc(f,signal);
  assert(item.name===master.name&&item.dimension===master.dimension,'Лист или диапазон не совпадает с эталоном: '+f.name+'.');
  for(const addr of protectedCells)assert(item.cells.has(addr),'Защищённая ячейка '+addr+' отсутствует: '+f.name+'.');
  const edits=[];
  for(const addr of edit){
   const {node,value}=literal(item,addr,true),v=wanted.get(addr);total++;
   diff.push([String(i),f.name,addr,value,v,value===v?'Совпадает':'Изменено']);
   if(value===v)continue;
   const token=rawCell(item.rx,addr);
   assert(!/<(?:!--|!\[CDATA\[|\?)/.test(token.raw),'Нестандартный XML в изменяемой ячейке.');
   const copy=node.cloneNode(false);copy.setAttribute('t','inlineStr');
   const is=item.doc.createElementNS(SML,'is'),t=item.doc.createElementNS(SML,'t');t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=v;is.append(t);copy.append(is);
   const replacement=new XMLSerializer().serializeToString(copy);
   edits.push({...token,addr,replacement,wasShared:node.getAttribute('t')==='s'});changed++;
  }
  let bytes=f.bytes;
  if(edits.length){
   edits.sort((a,b)=>b.start-a.start);let prev=item.rx.length,patched=item.rx;
   for(const x of edits){assert(x.end<=prev,'Перекрытие изменяемых ячеек.');prev=x.start;patched=patched.slice(0,x.start)+x.replacement+patched.slice(x.end);}
   const outDoc=xml(patched,SHEET);
   const outputCells=new Map(Array.from(outDoc.getElementsByTagNameNS(SML,'c')).map(n=>[n.getAttribute('r'),n]));
   const check={...item,doc:outDoc,cells:outputCells,rx:patched};
   for(const addr of edit)assert(literal(check,addr,true).value===wanted.get(addr),'Проверка текста '+addr+' не пройдена.');
   // Inverse raw patch must recreate the original worksheet byte-for-byte.
   let undo=patched;for(const x of [...edits].reverse()){const token=rawCell(undo,x.addr);assert(token.raw===x.replacement,'Контроль XML ячейки '+x.addr+' не совпал.');undo=undo.slice(0,token.start)+x.raw+undo.slice(token.end);}
   assert(undo===item.rx,'Изменены данные вне разрешённых XML-ячеек.');
   const names=Object.values(item.z.files).filter(f=>!f.dir).map(f=>f.name).sort();
   // Shared-string entries stay byte-identical; update only the optional occurrence count
   // when selected text cells are converted to inline strings.
   let sharedPatch=null;const converted=edits.filter(x=>x.wasShared).length;
   if(converted&&item.sharedDoc?.documentElement.hasAttribute('count')){
    const tag=/<sst(?=\s|>)[^>]*>/.exec(item.sharedRaw);assert(tag,'Не найден XML общей таблицы строк.');
    const countRe=/\bcount\s*=\s*(['"])(\d+)\1/;const cm=countRe.exec(tag[0]);assert(cm&&Number(cm[2])===item.sharedCount,'Некорректный count таблицы строк.');
    const newCount=item.sharedCount-converted,newTag=tag[0].replace(countRe,'count="'+newCount+'"');
    sharedPatch=item.sharedRaw.slice(0,tag.index)+newTag+item.sharedRaw.slice(tag.index+tag[0].length);
    assert(sharedPatch.slice(0,tag.index)+tag[0]+sharedPatch.slice(tag.index+newTag.length)===item.sharedRaw,'Изменились общие строки вне счётчика.');
    assert(Number(xml(sharedPatch,'sharedStrings result').documentElement.getAttribute('count'))===newCount,'Счётчик общих строк не обновился.');
   }
   const originalParts=new Map();for(const n of names)if(n!==SHEET&&!(sharedPatch&&n==='xl/sharedStrings.xml'))originalParts.set(n,await hash(await item.z.file(n).async('uint8array')));
   item.z.file(SHEET,patched,{createFolders:false});if(sharedPatch)item.z.file('xl/sharedStrings.xml',sharedPatch,{createFolders:false});bytes=await item.z.generateAsync({type:'uint8array',compression:'DEFLATE'});
   assert(bytes.length<=MAX,'Итоговая книга превышает лимит.');
   const reopened=await JSZip.loadAsync(bytes,{checkCRC32:true});assert(same(Object.values(reopened.files).filter(f=>!f.dir).map(f=>f.name).sort(),names),'Состав ZIP частей изменился.');
   for(const [n,h] of originalParts)assert(await hash(await reopened.file(n).async('uint8array'))===h,'Изменилась защищённая часть '+n+'.');
   assert(await reopened.file(SHEET).async('string')===patched,'Повторное чтение листа не совпало.');if(sharedPatch)assert(await reopened.file('xl/sharedStrings.xml').async('string')===sharedPatch,'Таблица общих строк не совпала.');
   const wb=XLSX.read(bytes,{type:'array',cellFormula:true,cellNF:true,sheetStubs:true}),sheet=wb.Sheets[item.name];
   for(const addr of edit)assert(sheet?.[addr]?.v===wanted.get(addr)&&!sheet[addr].f,'Независимое чтение XLSX не совпало: '+addr+'.');
  }
  const dest=String(i).padStart(2,'0')+'_'+safeName(f.name).replace(/\.xlsx$/i,'')+'.xlsx';
  size+=bytes.length;assert(size<=30*1024*1024,'Итоговый ZIP слишком большой.');
  archive.file(dest,bytes);manifest.push({file:f.name,output:dest,shaBefore:await hash(f.bytes),shaAfter:await hash(bytes),changed:edits.length,protected:protectedCells});checkAbort(signal);
 }
 archive.file('protocol.json',JSON.stringify({mode:'TEST_ONLY',reference:files[0].name,edit,protectedCells,changed,total,files:manifest,changes:diff},null,2));
 const bytes=await archive.generateAsync({type:'uint8array',compression:'DEFLATE'});
 const az=await JSZip.loadAsync(bytes,{checkCRC32:true});assert(Object.keys(az.files).length===files.length,'Неполный выходной ZIP.');
 for(const m of manifest)assert(await hash(await az.file(m.output).async('uint8array'))===m.shaAfter,'Хэш файла архива не совпал.');
 return {bytes,name:'Пакет по эталону — проверено.zip',mime:'application/zip',report:['Эталон: '+files[0].name+'. Обработано '+(files.length-1)+' файлов.','Изменено '+changed+' из '+total+' разрешённых ячеек; совпало '+(total-changed)+'.','Защищённые ячейки: '+protectedCells.join(', ')+'. Все прочие байты XML листа и ZIP-части сохранены, кроме технического счётчика общих строк при необходимости.','Подтвердите каждый показанный текстовый diff. Пакет не делает выводов о назначении полей, не меняет числа и формулы; пересчёт формул в Excel не выполнялся.'],preview:[{name:'Все разрешённые изменения',rows:[['№','Файл','Ячейка','Было','Будет','Статус'],...diff]}],review:true};
}


async function pageFingerprints(bytes,pages,signal,rotateBy=new Map()){
 checkAbort(signal);pdfjsLib.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.min.js';
 const task=pdfjsLib.getDocument({data:bytes.slice(),isEvalSupported:false,disableFontFace:true,useSystemFonts:true,disableAutoFetch:true,maxImageSize:20000000});let render=null;task.onPassword=()=>task.destroy().catch(()=>{});
 const cancel=()=>{try{render?.cancel()}catch{};task.destroy().catch(()=>{})};signal?.addEventListener('abort',cancel,{once:true});
 try{
  const doc=await task.promise;assert(doc.numPages>0&&doc.numPages<=20,'Количество страниц не соответствует ограничению PDF.');
  const result=[];
  for(const n of pages){checkAbort(signal);assert(n>=0&&n<doc.numPages,'Страница PDF не найдена.');
   const p=await doc.getPage(n+1);let canvas;
   try{
    const rotation=((p.rotate+(rotateBy.get(n)||0))%360+360)%360;
    const v=p.getViewport({scale:1,rotation});assert(v.width>0&&v.height>0&&v.width<=5000&&v.height<=5000,'Неподдерживаемый размер страницы.');
    const ann=await p.getAnnotations();assert(!ann.length,'Интерактивная разметка PDF не поддерживается.');
    const content=await p.getTextContent({disableCombineTextItems:true});const text=content.items.map(i=>[i.str,i.transform,i.width,i.height]);
    const vp=p.getViewport({scale:Math.min(1,720/v.width,1024/v.height,Math.sqrt(1000000/(v.width*v.height))),rotation});
    canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.floor(vp.width));canvas.height=Math.max(1,Math.floor(vp.height));
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});render=p.render({canvasContext:ctx,viewport:vp,background:'rgb(255,255,255)'});await render.promise;render=null;checkAbort(signal);
    const pixels=new Uint8Array(ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer);
    result.push({geometry:[v.width,v.height,rotation],pixels:await hash(pixels),text:await hash(new TextEncoder().encode(JSON.stringify(text)))});
   }finally{render=null;if(canvas)canvas.width=canvas.height=1;p.cleanup();}
  }
  return {count:doc.numPages,result};
 }finally{signal?.removeEventListener('abort',cancel);await task.destroy().catch(()=>{})}
}
async function pdfPages(kind,files,settings,signal){
 checkAbort(signal);
 const r=await workerJob(kind,files.map(f=>({...f,bytes:f.bytes.slice()})),settings,signal);
 checkAbort(signal);assert(r.plan.length>0&&r.plan.length<=20,'План страниц не найден.');
 const source=new Map(),rotating=kind==='pdfrotate',rotateBy=new Map();
 if(rotating){
  assert(files.length===1&&[90,180,270].includes(settings.angle)&&r.plan.every(([i,p],n)=>i===0&&p===n),'Неверный план поворота.');
  const range=String(settings.range||'').trim();assert(range.length<=100&&/^[1-9]\d*(?:-[1-9]\d*)?(?:\s*,\s*[1-9]\d*(?:-[1-9]\d*)?)*$/.test(range),'Неверный список страниц.');
  for(const part of range.split(',')){const [a,b]=part.trim().split('-').map(Number),last=b??a;assert(Number.isSafeInteger(a)&&Number.isSafeInteger(last)&&a<=last&&last<=r.plan.length,'Неверный диапазон поворота.');for(let p=a-1;p<last;p++){assert(!rotateBy.has(p),'Страницы не должны повторяться.');rotateBy.set(p,settings.angle);}}
 }
 for(let i=0;i<files.length;i++){const indexes=r.plan.filter(x=>x[0]===i).map(x=>x[1]);const f=await pageFingerprints(files[i].bytes,indexes,signal,rotateBy);if(rotating)assert(f.count===r.plan.length,'Не все исходные страницы присутствуют.');indexes.forEach((p,j)=>source.set(i+':'+p,f.result[j]));}
 const output=await pageFingerprints(r.bytes,r.plan.map((_,i)=>i),signal);assert(output.count===r.plan.length,'Итоговое число страниц не совпало.');
 r.plan.forEach(([i,p],n)=>assert(same(source.get(i+':'+p),output.result[n]),'Страница '+(n+1)+': текст, геометрия или контрольный рендер не совпали с источником.'));
 if(rotating)return {bytes:r.bytes,name:'Повернутые страницы.pdf',mime:'application/pdf',freePdf:true,report:['Страниц: '+r.plan.length+'. Повернуто: '+rotateBy.size+'. Остальные страницы и порядок сохранены.','Текст и контрольный рендер совпали с ожидаемым поворотом каждой страницы. Это не сравнение печати в полном разрешении.','Исходник не изменён; только обычный статический PDF.'],preview:[{name:'Контроль поворота PDF',rows:[['Страница','Поворот','Итоговый угол'],...r.plan.map(([i,p],n)=>[n+1,rotateBy.has(p)?`+${settings.angle}°`:'Без изменений',`${output.result[n].geometry[2]}°`])]}]};
 return {bytes:r.bytes,name:kind==='pdfmerge'?'Объединённый PDF.pdf':'Извлечённые страницы.pdf',mime:'application/pdf',freePdf:true,report:['Страниц: '+r.plan.length+'. Порядок проверен.','Текст, геометрия и пиксели контрольного рендера совпали на всех выбранных страницах. Это не сравнение печати в полном разрешении.','Исходники не изменены. Только обычные статические PDF; интерактивные формы, подписи, оглавление, вложения, защищённые PDF не поддерживаются. Метаданные объединённого документа создаются заново.'],preview:[{name:'Порядок страниц результата',rows:[['Результат','Исходный файл','Страница'],...r.plan.map(([i,p],n)=>[n+1,files[i].name,p+1])]}]};
}

// Narrow data-to-slides utility: no charts, totals, invented conclusions or arbitrary Excel formatting.
function pptTable(files){
 assert(files.length===1&&/\.xlsx$/i.test(files[0].name),'Выберите один XLSX.');
 const tables=sheetsOf(files[0],0);assert(tables.length===1,'PowerPoint: нужен один видимый лист.');
 const t=tables[0];assert(t.header.length>=2&&t.header.length<=5,'PowerPoint: от 2 до 5 столбцов.');
 assert(t.rows.length>=1&&t.rows.length<=24&&!t.blank.length,'PowerPoint: от 1 до 24 строк данных, без пустых строк.');
 const text=(c,header=false)=>{
  if(c===null)return '';
  assert(c&&!c.z,'Форматированные числа и даты не поддерживаются, чтобы не изменить отображение.');
  assert(c.t==='s'||c.t==='n'||c.t==='b','Неподдерживаемая ячейка PowerPoint.');
  if(c.t==='n')assert(Math.abs(c.v)<=1e12&&(c.v===0||Math.abs(c.v)>=1e-6),'Число вне поддерживаемого диапазона.');
  const s=c.t==='b'?(c.v?'TRUE':'FALSE'):String(c.v);
  assert(s===s.trim()&&s.length<=(header?26:32)&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(s),'PowerPoint: короткий однострочный текст без пробелов по краям (до 26/32 символов).');
  return s;
 };
 const header=t.header.map(c=>text(c,true)),data=t.rows.map(r=>r.values.map(c=>text(c)));
 const plan=[];for(let i=0;i<data.length;i+=6)plan.push({name:'Слайд '+(plan.length+1),rows:[header,...data.slice(i,i+6)]});
 return plan;
}
async function pptxFromTable(files,settings,signal){
 assert(files.length===1&&/\.xlsx$/i.test(files[0].name),'Выберите один XLSX.');
 const z=await verifyXlsxInput(files[0],signal);
 assert(!Object.values(z.files).some(f=>!f.dir&&/^xl\/(?:externalLinks|drawings|charts|embeddings|activeX|pivotTables|vbaProject)/i.test(f.name)),'Внешние ссылки, объекты, диаграммы и сводные таблицы не поддерживаются.');
 const S='http://schemas.openxmlformats.org/spreadsheetml/2006/main',A='http://schemas.openxmlformats.org/drawingml/2006/main';
 for(const f of Object.values(z.files).filter(f=>!f.dir&&/^xl\/worksheets\/[^/]+\.xml$/i.test(f.name))){
  const d=xml(await f.async('string'),f.name);
  const ref=d.getElementsByTagNameNS(S,'dimension')[0]?.getAttribute('ref');
  assert(/^A1:[B-E](?:[2-9]|1[0-9]|2[0-5])$/.test(ref||''),'PowerPoint: сплошная таблица A1, от 2 до 5 столбцов и до 24 строк данных.');
  assert(![...d.getElementsByTagNameNS(S,'row'),...d.getElementsByTagNameNS(S,'col')].some(x=>['1','true'].includes(x.getAttribute('hidden'))),'Скрытые строки/столбцы не поддерживаются.');
  assert(!['f','mergeCells','hyperlinks','autoFilter','sheetProtection','conditionalFormatting'].some(k=>d.getElementsByTagNameNS(S,k).length),'Формулы, объединения, ссылки, фильтры, защита и условное оформление не поддерживаются.');
 }
 const plan=pptTable(files);checkAbort(signal);
 const out=await workerJob('pptx',files,settings,signal);checkAbort(signal);
 assert(same(out.plan,plan)&&out.bytes instanceof Uint8Array&&out.bytes.length>0&&out.bytes.length<=4*1024*1024,'Некорректный результат PowerPoint.');
 await verifyActualZip(out.bytes,signal);const ppt=await JSZip.loadAsync(out.bytes,{checkCRC32:true});await verifyZipXml(ppt);
 const names=Object.keys(ppt.files).filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>Number(a.match(/slide(\d+)/)[1])-Number(b.match(/slide(\d+)/)[1]));
 assert(names.length===plan.length,'Количество слайдов не совпало.');
 for(let i=0;i<names.length;i++){
  const d=xml(await ppt.file(names[i]).async('string'),names[i]),tables=[...d.getElementsByTagNameNS(A,'tbl')];
  assert(tables.length===1,'Ожидалась одна редактируемая таблица на слайде.');
  const rows=[...tables[0].getElementsByTagNameNS(A,'tr')].map(tr=>[...tr.getElementsByTagNameNS(A,'tc')].map(tc=>[...tc.getElementsByTagNameNS(A,'t')].map(n=>n.textContent).join('')));
  assert(same(rows,plan[i].rows),'Контрольное чтение таблицы PowerPoint не совпало.');
 }
 const count=plan.reduce((n,p)=>n+p.rows.length-1,0);
 return {bytes:out.bytes,name:'Таблица — '+safeName(files[0].name.replace(/\.xlsx$/i,''))+'.pptx',mime:'application/vnd.openxmlformats-officedocument.presentationml.presentation',freePptx:true,preview:plan,report:['Перенесены '+count+' строк, '+plan[0].rows[0].length+' столбцов, '+plan.length+' слайдов.','Порядок данных, текст и ведущие нули сохранены; числа и логические значения перенесены как текст таблицы PowerPoint.','Заголовки повторяются на каждом слайде; итоги и выводы не создаются.','Проверьте читаемость слайдов в PowerPoint. Входной XLSX не изменён.']};
}
// Read-only, bounded report audit. Key comparisons preserve type and exact value;
 // no inferred business rule and no mutation of the original workbook.
// Explicit user-defined numeric and logical rules; no eval, inferred semantics or formula evaluation.
function auditRules(t,headers,settings,add,missing){
 const raw=settings?.rules??[];assert(Array.isArray(raw)&&raw.length<=5,'Не более пяти правил проверки.');
 const S=10000n,SS=S*S;
 function decimal(v){
  if(typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1e9)return null;
  const m=/^(-?)(\d+)(?:\.(\d{1,4}))?$/.exec(String(v));
  if(!m)return null;return (m[1]? -1n:1n)*(BigInt(m[2])*S+BigInt((m[3]||'').padEnd(4,'0')));
 }
 function fmt(v,scale=SS){
  const neg=v<0n;if(neg)v=-v;
  const frac=(v%scale).toString().padStart(scale.toString().length-1,'0').replace(/0+$/,'');
  return (neg?'-':'')+(v/scale).toString()+(frac?'.'+frac:'');
 }
 const ids=new Set();const rules=raw.map((r,i)=>{
  assert(r&&typeof r==='object'&&['mul','sum','sub','le','ge','nonneg','required_if','column_total','type_number','type_text','type_boolean','number_range','text_list','text_length'].includes(r.type),'Неизвестное правило '+(i+1)+'.');
  const col=h=>{assert(typeof h==='string'&&headers.includes(h),'Правило '+(i+1)+': неизвестный заголовок «'+String(h||'')+'».');return headers.indexOf(h)};
  const typed=['type_number','type_text','type_boolean'].includes(r.type);
  const expectedType={type_number:'n',type_text:'s',type_boolean:'b'}[r.type];
  const typeLabel={n:'число General',s:'текст',b:'логическое TRUE/FALSE'}[expectedType];
  const a=col(r.a),arith=['mul','sum','sub'].includes(r.type),cmp=['le','ge'].includes(r.type),cond=r.type==='required_if',total=r.type==='column_total',range=r.type==='number_range',listed=r.type==='text_list',lengthRule=r.type==='text_length';
  let b=-1,c=-1,tol=0n,literal='',min=null,max=null,allowed=[];
  if(arith||cmp)b=col(r.b);
  if(arith||cond||total)c=col(r.c);
  assert(new Set([a,b,c].filter(x=>x>=0)).size===[a,b,c].filter(x=>x>=0).length,'Правило '+(i+1)+': выберите разные столбцы.');
  if(arith||total){assert(typeof r.tolerance==='string'&&/^\d{1,10}(?:\.\d{1,4})?$/.test(r.tolerance),'Правило '+(i+1)+': допуск — неотрицательное число до 4 знаков после точки.');const d=decimal(Number(r.tolerance));assert(d!==null&&d>=0n,'Недопустимый допуск.');tol=d* S;}
  if(cond||total){assert(typeof r.b==='string'&&r.b.length>=1&&r.b.length<=80&&!/[\x00-\x1f\x7f]/u.test(r.b)&&r.b.trim(),'Укажите текст условия (до 80 символов).');literal=r.b;}
  if(range){
   const bound=v=>{assert(typeof v==='string'&&/^-?\d{1,10}(?:\.\d{1,4})?$/.test(v),'Границы: числа до ±1 млрд, до 4 дробных знаков, точка как разделитель.');const d=decimal(Number(v));assert(d!==null,'Недопустимая граница диапазона.');return d;};
   min=bound(r.b);max=bound(r.c);assert(min<=max,'Минимум не должен превышать максимум.');
  }
  if(lengthRule){
   const bound=v=>{assert(typeof v==='string'&&/^\d{1,4}$/.test(v)&&Number(v)>=1&&Number(v)<=1000,'Длина текста: целые границы 1–1000.');return BigInt(v);};
   min=bound(r.b);max=bound(r.c);assert(min<=max,'Минимум длины не должен превышать максимум.');
  }
  if(listed){
   assert(typeof r.values==='string'&&r.values.length<=820,'Укажите допустимые значения (1–10 строк, до 80 символов каждая).');
   // A pasted Excel/text list may end with one record separator. Keep every value exact.
   allowed=r.values.replace(/\r?\n$/,'').split(/\r?\n/);
   assert(allowed.length>=1&&allowed.length<=10&&allowed.every(x=>x.length>=1&&x.length<=80&&x.trim()&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(x)),'Укажите 1–10 непустых значений по одному на строку, до 80 символов.');
   assert(new Set(allowed).size===allowed.length,'Допустимые значения повторяются.');
   allowed.sort();
  }
  const id=JSON.stringify([r.type,a,b,c,tol.toString(),literal,min===null?null:min.toString(),max===null?null:max.toString(),allowed]);assert(!ids.has(id),'Одинаковое правило повторяется.');ids.add(id);
  const op={mul:'×',sum:'+',sub:'−',le:'≤',ge:'≥'}[r.type];
  const label=lengthRule?headers[a]+' — длина текста ['+min.toString()+'; '+max.toString()+'] (кодовые точки Unicode, пробелы значимы)':listed?headers[a]+' — одно из точных текстовых значений: '+JSON.stringify(allowed)+' (регистр и пробелы значимы)':range?headers[a]+' в диапазоне ['+fmt(min,S)+'; '+fmt(max,S)+'] (включительно)':typed?'Тип столбца '+headers[a]+': '+typeLabel+' (пустые отдельно)':total?'Итог столбца '+headers[c]+' (последняя строка: '+headers[a]+' = «'+literal+'», допуск '+fmt(tol)+')':arith?headers[a]+' '+op+' '+headers[b]+' = '+headers[c]+' (допуск '+fmt(tol)+')':cmp?headers[a]+' '+op+' '+headers[b]:cond?'Если '+headers[a]+' = «'+literal+'», '+headers[c]+' заполнено':headers[a]+' ≥ 0';
  return {i:i+1,type:r.type,a,b,c,tol,literal,label,arith,cmp,cond,total,range,min,max,listed,allowed,lengthRule,typed,expectedType,typeLabel,ok:0,failed:0,unverified:0,skipped:0};
 });
 const scalar=x=>x&&x.t==='n'&&!x.z?decimal(x.v):null;
 const loc=(row,col)=>XLSX.utils.encode_cell({r:row-1,c:col});
 for(const r of rules){
  if(r.total){
   assert(t.rows.length>=2&&!t.blank.length,'Итог: нужны данные и последняя итоговая строка без полностью пустых строк.');
   const matches=t.rows.filter(row=>row.values[r.a]?.t==='s'&&row.values[r.a].v===r.literal);
   const last=t.rows[t.rows.length-1];assert(matches.length===1&&matches[0]===last,'Итог: точная метка должна встречаться один раз, в последней строке.');
   const detail='Правило '+r.i+': '+r.label+'. ';
   const values=t.rows.map(row=>scalar(row.values[r.c]));
   const invalid=values.map((v,i)=>v===null?i:-1).filter(i=>i>=0);
   if(invalid.length){r.unverified++;const bad=t.rows[invalid[0]];add(bad.row,r.c,'Правило не проверено',detail+'Некорректных чисел: '+invalid.length+'. Первая ячейка '+loc(bad.row,r.c)+'. Требуются числа General до ±1 млрд, до 4 дробных знаков; сумма не рассчитана.');continue;}
   const actual=values[values.length-1],expected=values.slice(0,-1).reduce((a,b)=>a+b,0n),diff=actual-expected,abs=diff<0n?-diff:diff;
   if(abs*S>r.tol){r.failed++;add(last.row,r.c,'Арифметическая ошибка',detail+'Сумма '+(values.length-1)+' строк: '+fmt(expected,S)+', указано '+fmt(actual,S)+', разница '+fmt(diff,S)+'.');}else r.ok++;
   continue;
  }
  for(const row of t.rows){
  const v=row.values;
  const detail='Правило '+r.i+': '+r.label+'. ';
  const unknown=(col,msg)=>{r.unverified++;add(row.row,col,'Правило не проверено',detail+msg)};
  const violation=(col,msg)=>{r.failed++;add(row.row,col,r.arith?'Арифметическая ошибка':'Логическая ошибка',detail+msg)};
  if(r.typed){
   const x=v[r.a];
   if(missing(x)){r.skipped++;continue;}
   const valid=x.t===r.expectedType&&(x.t!=='n'||!x.z);
   if(valid)r.ok++;
   else {r.failed++;const actual=x.t==='n'&&x.z?'число с форматированием (не General)':({n:'число General',s:'текст',b:'логическое TRUE/FALSE'}[x.t]||'неизвестно');add(row.row,r.a,'Несоответствие типа',detail+'Ожидалось: '+r.typeLabel+'; фактически: '+actual+'. Без преобразования.');}
   continue;
  }
  if(r.lengthRule){
   const x=v[r.a];
   if(missing(x)){r.skipped++;continue;}
   if(x.t!=='s'){unknown(r.a,'Требуется непустой текст; значение другого типа не проверено.');continue;}
   const n=BigInt(Array.from(x.v).length);
   if(n<r.min||n>r.max)violation(r.a,'Длина текста '+n.toString()+', допустимо от '+r.min.toString()+' до '+r.max.toString()+' включительно. Без исправления.');else r.ok++;
   continue;
  }
  if(r.listed){
   const x=v[r.a];
   if(missing(x)){r.skipped++;continue;}
   if(x.t!=='s'){unknown(r.a,'Требуется непустой текст; значение другого типа не проверено.');continue;}
   if(!r.allowed.includes(x.v))violation(r.a,'Точное текстовое значение отсутствует в заданном списке. Без исправления.');else r.ok++;
   continue;
  }
  if(r.range){
   const x=scalar(v[r.a]);
   if(x===null){unknown(r.a,'Требуется число General до ±1 млрд и до 4 дробных знаков; значение не проверено.');continue;}
   if(x<r.min||x>r.max)violation(r.a,'Указано '+fmt(x,S)+', допустимо от '+fmt(r.min,S)+' до '+fmt(r.max,S)+' включительно.');else r.ok++;
   continue;
  }
  if(r.cond){
   const x=v[r.a];if(missing(x)||x.t!=='s'){unknown(r.a,'Условие требует непустой текст.');continue;}
   if(x.v!==r.literal){r.skipped++;continue;}
   if(missing(v[r.c]))violation(r.c,'Условие выполнено, обязательное значение отсутствует.');else r.ok++;
   continue;
  }
  const cols=[r.a,r.b,r.c].filter(x=>x>=0),values=cols.map(i=>scalar(v[i])),bad=values.findIndex(x=>x===null);
  if(bad>=0){unknown(cols[bad],'Значение должно быть числом General, до ±1 млрд и до 4 дробных знаков (текст/дата/пустая/иной формат не пересчитываются).');continue;}
  const [a,b,c]=values;
  if(r.arith){
   const expected=r.type==='mul'?a*b:r.type==='sum'?(a+b)*S:(a-b)*S,actual=c*S,diff=actual-expected,abs=diff<0n?-diff:diff;
   if(abs>r.tol)violation(r.c,'Ожидалось '+fmt(expected)+', указано '+fmt(actual)+', разница '+fmt(diff)+'; входы '+loc(row.row,r.a)+', '+loc(row.row,r.b)+'.');else r.ok++;
  }else if(r.cmp){
   if(r.type==='le'?a>b:a<b)violation(r.a,'Значения '+fmt(a,S)+' и '+fmt(b,S)+', сравнение с '+loc(row.row,r.b)+' нарушено.');else r.ok++;
  }else if(a<0n)violation(r.a,'Отрицательное значение '+fmt(a,S)+'.');else r.ok++;
 }
 }
 for(const r of rules)assert(r.ok+r.failed+r.unverified+r.skipped===(r.total?1:t.rows.length),'Контроль полноты правил не совпал.');
 return rules;
}
// Exact header dictionary only. No rule is silently executed or inferred from values.
function auditSuggestions(files){
 assert(files.length===1&&/\.xlsx$/i.test(files[0].name),'Выберите один XLSX.');
 const tabs=sheetsOf(files[0],0);assert(tabs.length===1,'Нужен один видимый лист.');
 const headers=tabs[0].header.map(x=>x.v);
 assert(headers.every(h=>h===h.trim()&&h.length<=80&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(h)),'Неоднозначные заголовки.');
 const aliases=[['количество','кол-во','qty','quantity'],['цена','цена за единицу','unit price'],['сумма','amount']];
 const matches=aliases.map(g=>headers.filter(h=>g.includes(h.toLowerCase())));
 if(matches.some(g=>g.length!==1))return {rule:null,reason:matches.some(g=>g.length>1)?'Несколько подходящих столбцов.':'Не все три однозначных заголовка найдены.'};
 const [a,b,c]=matches.map(g=>g[0]);
 return {rule:{type:'mul',a,b,c,tolerance:'0'}};
}
async function suggestAuditRules(input,signal){
 return excelAudit(await loadInput(input,signal),{},signal,'audit-suggest');
}
function auditReport(files,settings){
 assert(files.length===1&&/\.xlsx$/i.test(files[0].name),'Выберите один XLSX.');
 const tabs=sheetsOf(files[0],0);assert(tabs.length===1,'Проверка отчёта: нужен один видимый лист.');
 const t=tabs[0],headers=t.header.map(x=>x.v);
 assert(headers.every(h=>h===h.trim()&&h.length<=80&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(h)),'Заголовки должны быть короткими однострочными без крайних пробелов.');
 const key=settings?.key,required=settings?.required;
 assert(typeof key==='string'&&headers.includes(key),'Указанного ключевого заголовка нет: проверьте точное написание.');
 assert(Array.isArray(required)&&required.length>=1&&required.length<=9&&new Set(required).size===required.length&&required.every(h=>typeof h==='string'&&h!==key&&headers.includes(h)),'Обязательные поля должны быть разными точными заголовками, не включая ключ (от 1 до 9).');
 const ki=headers.indexOf(key),ri=required.map(h=>headers.indexOf(h)),groups=new Map(),issues=[];
 const missing=x=>x===null||(x.t==='s'&&!x.v.trim());
 const loc=(row,col)=>XLSX.utils.encode_cell({r:row-1,c:col});
 const add=(row,col,type,detail='')=>issues.push({row,col,coordinate:col===-1?String(row):loc(row,col),type,field:col===-1?'—':headers[col],detail});
 for(const n of t.blank)add(n,-1,'Пустая строка');
 for(const r of t.rows){
  const k=r.values[ki];
  if(missing(k))add(r.row,ki,'Пустой ключ');
  else{
   assert(!k.z&&['s','n'].includes(k.t),'Ключ должен быть текстом или числом General, без дат, специальных форматов и логических значений.');
   const id=JSON.stringify([k.t,k.v]);
   if(!groups.has(id))groups.set(id,[]);
   groups.get(id).push(r.row);
  }
  for(const i of ri)if(missing(r.values[i]))add(r.row,i,'Пропуск обязательного поля');
 }
 for(const rows of groups.values())if(rows.length>1)for(const row of rows)add(row,ki,'Повтор ключа','Первая ячейка группы: '+loc(rows[0],ki)+'; записей '+rows.length);
 const rules=auditRules(t,headers,settings,add,missing);
 issues.sort((a,b)=>a.row-b.row||a.col-b.col||a.type.localeCompare(b.type,'ru'));
 const counts={blank:t.blank.length,empty:issues.filter(i=>i.type==='Пустой ключ').length,duplicate:issues.filter(i=>i.type==='Повтор ключа').length,required:issues.filter(i=>i.type==='Пропуск обязательного поля').length};
 const report=['Источник: '+t.source+'.','Ключ: '+key+'. Обязательные поля: '+required.join(', ')+'.','Непустых строк данных: '+t.rows.length+'; полностью пустых строк внутри диапазона: '+counts.blank+'.','Пустых ключей: '+counts.empty+'; строк с повторяющимся ключом: '+counts.duplicate+'; пропусков обязательных полей: '+counts.required+'.','Проверено только заполнение и точное совпадение ключей (текст отличается от числа; регистр и непустые пробелы значимы). 0 и FALSE считаются заполненными значениями. Пустые строки отмечаются отдельно и не считаются записями.','Исходный XLSX не изменён. Проверка не подтверждает правильность сумм, расчётов или бизнес-данных.'];
 if(rules.length){report[report.length-1]='Исходный XLSX не изменён. Проверяются только явно заданные правила, не общая деловая правильность и не формулы Excel.';for(const r of rules)report.push('Правило '+r.i+': '+r.label+'; верно '+r.ok+', нарушено '+r.failed+', не проверено '+r.unverified+', условие не применимо '+r.skipped+'.');}
 const headings=['Ячейка / строка','Проблема','Столбец','Подробность'];
 const details=issues.map(i=>[i.coordinate,i.type,i.field,i.detail]);
 const body=report.join('\n')+'\n\n'+headings.join('\t')+'\n'+details.map(x=>x.join('\t')).join('\n')+'\n';
 // Export the same issue list with real source coordinates and explicit typed values;
 // never convert user text (including formula-like strings) into executable formulas.
 const byRow=new Map(t.rows.map(r=>[r.row,r.values]));
 const typeOf=x=>x?({'s':'Текст','n':'Число','b':'Логическое'}[x.t]||'Неизвестно'):'Пусто';
 const valueOf=x=>!x?null:x.t==='s'?str(x.v):x.t==='n'?num(x.v):{t:'b',v:x.v};
 const excelHead=['Исходная строка','Ячейка / строка','Проблема','Столбец','Тип ключа','Ключ','Тип значения','Значение','Подробность'];
 const excelRows=[excelHead.map(str),...issues.map(i=>{
  const row=byRow.get(i.row),k=row?.[ki]??null,v=i.col<0?null:row?.[i.col]??null;
  return [num(i.row),str(i.coordinate),str(i.type),str(i.field),str(typeOf(k)),valueOf(k),str(typeOf(v)),valueOf(v),str(i.detail)];
 })];
 const control=[[str('Показатель'),str('Значение')],[str('Источник'),str(t.source)],[str('Ключ'),str(key)],[str('Обязательные поля'),str(required.join(', '))],
  [str('Непустые строки'),num(t.rows.length)],[str('Пустые строки'),num(counts.blank)],[str('Пустые ключи'),num(counts.empty)],
  [str('Повтор ключа'),num(counts.duplicate)],[str('Пропуски'),num(counts.required)],[str('Всего замечаний'),num(issues.length)],
  [str('Ограничение'),str('Только заполнение и точное совпадение ключей. Не проверка деловой правильности.')]];
 if(rules.length){control[control.length-1]=[str('Ограничение'),str('Проверка заполнения, ключей и явных правил. Не общая деловая правильность/формулы Excel.')];for(const r of rules){control.push([str('Правило '+r.i),str(r.label)],[str('Верно '+r.i),num(r.ok)],[str('Нарушено '+r.i),num(r.failed)],[str('Не проверено '+r.i),num(r.unverified)],[str('Не применимо '+r.i),num(r.skipped)]);}}
 const auditXlsxBytes=makeBook([{name:'Замечания',rows:excelRows},{name:'Контроль',rows:control}]);
 const base='Проверка отчёта — '+safeName(files[0].name.replace(/\.xlsx$/i,''));
 report.push('Всего замечаний: '+issues.length+'. В предпросмотре до 50; полный перечень в TXT и Excel.');
 return {bytes:new TextEncoder().encode(body),name:base+'.txt',mime:'text/plain;charset=utf-8',auditXlsxBytes,auditXlsxName:base+'.xlsx',freeAudit:true,ruleAudit:rules.length>0,preview:[{name:'Замечания (до 50; полное содержание в TXT и Excel)',rows:[headings,...details.slice(0,50)]}],report};
}
// Exact whole-row deduplication; no business-key matching and no discarded records.
function deduplicateRows(files){
 assert(files.length===1&&/\.xlsx$/i.test(files[0].name),'Выберите один XLSX.');
 const tabs=sheetsOf(files[0],0);assert(tabs.length===1,'Нужен один видимый лист.');
 const t=tabs[0],headers=t.header.map(v=>v.v);
 assert(!t.cols.includes(headerNorm('Первая строка группы')),'Зарезервированное имя колонки: Первая строка группы.');
 assert(t.rows.every(r=>r.values.every(v=>!v||!v.z)),'Числа со специальными форматами и даты не поддерживаются: нужен General.');
 const seen=new Map(),kept=[t.header.concat(str('Исходная строка'))],dups=[t.header.concat([str('Исходная строка'),str('Первая строка группы')])];
 for(const r of t.rows){
  const id=JSON.stringify(r.values),first=seen.get(id);
  if(first!==undefined)dups.push(r.values.concat([num(r.row),num(first)]));
  else{seen.set(id,r.row);kept.push(r.values.concat(num(r.row)));}
 }
 const blanks=[[str('Исходная строка')],...t.blank.map(n=>[num(n)])];
 assert(kept.length-1+dups.length-1+blanks.length-1===t.rows.length+t.blank.length,'Контроль строк не совпал.');
 const report=['Источник: '+t.source+'.','Строк с данными: '+t.rows.length+'. Оставлено: '+(kept.length-1)+'; точных дублей: '+(dups.length-1)+'; полностью пустых: '+t.blank.length+'.','Сравниваются все ячейки с точным типом и значением. Регистр, пробелы и ведущие нули значимы. Совпадение только артикула не означает дубликат.','Сохраняется первая строка, все повторные строки находятся на отдельном листе с координатами. Пустые строки также перечислены. Исходный файл не изменяется; оформление нового файла базовое.'];
 const control=[[str('Показатель'),str('Значение')],[str('Источник'),str(t.source)],[str('Строк с данными'),num(t.rows.length)],[str('Оставлено'),num(kept.length-1)],[str('Точные дубли'),num(dups.length-1)],[str('Пустые строки'),num(t.blank.length)],[str('Всего учтено строк'),num(t.rows.length+t.blank.length)]];
 const bytes=makeBook([{name:'Оставлено',rows:kept},{name:'Дубли',rows:dups},{name:'Пустые строки',rows:blanks},{name:'Контроль',rows:control}]);
 return {bytes,name:'Без точных дублей — '+safeName(files[0].name.replace(/\.xlsx$/i,''))+'.xlsx',mime:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',freeDedup:true,report,preview:[{name:'Оставлено (до 25 строк)',rows:kept.slice(0,26).map(r=>r.map(v=>v?.v??''))},{name:'Дубли (до 25 строк)',rows:dups.slice(0,26).map(r=>r.map(v=>v?.v??''))}]};
}
async function excelAudit(files,settings,signal,kind='audit'){
 assert(files.length===1&&/\.xlsx$/i.test(files[0].name),'Выберите один XLSX.');
 const z=await verifyXlsxInput(files[0],signal);
 assert(!Object.values(z.files).some(f=>!f.dir&&/^xl\/(?:externalLinks|drawings|charts|embeddings|activeX|pivotTables|vbaProject|tables)/i.test(f.name)),'Объекты, внешние ссылки, структурированные таблицы и сводные не поддерживаются.');
 const S='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const parts=Object.values(z.files).filter(f=>!f.dir&&/^xl\/worksheets\/[^/]+\.xml$/i.test(f.name));
 assert(parts.length===1,'Проверка отчёта: нужен один видимый лист.');
 const d=xml(await parts[0].async('string'),parts[0].name);
 const ref=d.getElementsByTagNameNS(S,'dimension')[0]?.getAttribute('ref');
 const m=/^A1:([B-J])([1-9][0-9]{0,2})$/.exec(ref||'');
 assert(m&&Number(m[2])>=2&&Number(m[2])<=501,'Отчёт: таблица с A1, от 2 до 10 столбцов и не более 500 строк данных.');
 assert(![...d.getElementsByTagNameNS(S,'row'),...d.getElementsByTagNameNS(S,'col')].some(x=>['1','true'].includes(x.getAttribute('hidden'))),'Скрытые строки/столбцы не поддерживаются.');
 assert(!['f','mergeCells','hyperlinks','autoFilter','sheetProtection','conditionalFormatting'].some(k=>d.getElementsByTagNameNS(S,k).length),'Формулы, объединения, ссылки, фильтры, защита и условное оформление не поддерживаются.');
 checkAbort(signal);
 return workerJob(kind,files,settings,signal);
}

async function loadInput(input,signal,maxFiles=10){
 assert(Array.isArray(input)&&input.length>0&&input.length<=maxFiles,'Количество файлов превышает лимит '+maxFiles+'.');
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
   w=new Worker(kind==='pptx'?'/pptx-worker.js':kind==='pdfmerge'||kind==='pdfsplit'||kind==='pdfrotate'?'/pdf-page-worker.js':'/spreadsheet-worker.js');signal?.addEventListener('abort',cancel,{once:true});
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
 const files=await loadInput(input,signal,kind==='batch'?25:10);
 const inputHash=await hash(new TextEncoder().encode(JSON.stringify([kind,settings,await Promise.all(files.map(async f=>[f.name,await hash(f.bytes)]))])));
 checkAbort(signal);let result;
 if(kind==='merge'||kind==='reconcile'){
  for(const f of files)if(/\.xlsx$/i.test(f.name))await verifyXlsxInput(f,signal);
  result=await workerJob(kind,files,settings,signal);
 }else if(kind==='word')result=settings?.profile==='lunn-diagnostic'?await journalDiagnostic(files,signal):settings?.profile==='lunn-body'?await lunnBody(files,signal):await word(files,settings,signal);
 else if(kind==='pdf')result=await pdf(files,signal);
 else if(kind==='ocr')result=await ocr(files,settings,signal);
 else if(kind==='pdfmerge'||kind==='pdfsplit'||kind==='pdfrotate')result=await pdfPages(kind,files,settings,signal);
 else if(kind==='batch')result=await patchBatch(files,settings,signal);
 else if(kind==='pptx')result=await pptxFromTable(files,settings,signal);
 else if(kind==='audit'||kind==='dedup'||kind==='csvout')result=await excelAudit(files,settings,signal,kind);
 else fail('Услуга ещё не включена.');
 checkAbort(signal);result.inputHash=inputHash;result.outputHash=await hash(result.bytes);if(result.freeAudit){assert(result.auditXlsxBytes instanceof Uint8Array,'Excel-отчёт не сформирован.');result.auditXlsxHash=await hash(result.auditXlsxBytes);}checkAbort(signal);return result;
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

// CSV is a text interchange format, not XLSX. Refuse lossy formats and executable-looking
// text, keep every source row (even when all selected cells are empty), preserve order.
function selectedCSV(files,settings){
 assert(files.length===1&&/\.xlsx$/i.test(files[0].name),'Выберите один XLSX.');
 const tables=sheetsOf(files[0],0);assert(tables.length===1,'Нужен один видимый лист.');
 const t=tables[0],headers=t.header.map(c=>c.v),selected=settings?.columns,sep=settings?.separator;
 assert(Array.isArray(selected)&&selected.length>=2&&selected.length<=10&&selected.every(x=>typeof x==='string'&&x.length>0)&&new Set(selected).size===selected.length,'Укажите 2–10 разных точных заголовков в нужном порядке.');
 assert(sep===';'||sep===',','Выберите разделитель CSV.');
 const idx=selected.map(x=>{const i=headers.indexOf(x);assert(i>=0,'Не найден точный заголовок «'+x+'».');return i});
 assert(!t.blank.length,'Полностью пустые строки исходника: '+t.blank.join(', ')+'. Уточните диапазон, чтобы не пропустить строки.');
 const value=(c,at)=>{
  if(empty(c))return '';
  assert(!c.z,'Форматированное число или дата '+at+': нужен обычный формат General; CSV не сохраняет оформление.');
  if(c.t==='n'){const x=String(c.v);assert(Math.abs(c.v)<=1e12&&/^-?\d+(?:\.\d{1,6})?$/.test(x),'Число '+at+' вне точного поддерживаемого десятичного диапазона.');return x}
  if(c.t==='b')return c.v?'TRUE':'FALSE';
  assert(c.t==='s','Неподдерживаемый тип '+at+'.');
  const v=c.v;
  assert(!/^[\s\uFEFF]*[=+\-@＝＋－＠]/u.test(v)&&!/^\s*[\x00-\x1f]/.test(v)&&!/[\u202a-\u202e\u2066-\u2069]/u.test(v),'Потенциально исполняемый или управляющий текст '+at+'; CSV остановлен без изменения значения.');
  return v;
 };
 const make=(values,row)=>idx.map(i=>value(values[i],XLSX.utils.encode_cell({r:row-1,c:i})));
 const rows=[make(t.header,1),...t.rows.map(r=>make(r.values,r.row))];
 const q=v=>'"'+v.replace(/"/g,'""')+'"';
 const raw='\uFEFF'+rows.map(r=>r.map(q).join(sep)).join('\r\n')+'\r\n';
 const bytes=new TextEncoder().encode(raw);assert(bytes.length<=5*1024*1024,'CSV больше 5 МБ.');
 // Separate state-machine parser; compare each character, including quotes, delimiters
 // and internal line breaks. CSV cannot preserve Excel's cell type metadata.
 const reread=parseCSV(bytes).map(r=>r.map(c=>c?.v??''));
 assert(same(rows,reread),'Контрольное чтение CSV не совпало по значениям и порядку.');
 return {bytes,name:'Колонки — '+safeName(files[0].name.replace(/\.xlsx$/i,''))+'.csv',mime:'text/csv;charset=utf-8',freeCsv:true,report:['Выбрано '+idx.length+' из '+headers.length+' столбцов в указанном порядке; строк данных: '+t.rows.length+'.','Полное обратное чтение CSV совпало со всеми выбранными текстовыми значениями, включая кавычки, разделители, нули и пустые выделенные ячейки.','UTF-8 с BOM, разделитель '+(sep===';'?'точка с запятой':'запятая')+', перенос записи CRLF. Числа General записаны десятичным текстом, TRUE/FALSE — текстом.','CSV не хранит типы и оформление Excel. Для сохранения ведущих нулей при открытии в Excel используйте импорт текста и назначьте тип столбца «Текст». Не открывайте двойным щелчком для контроля. Исходник не изменён.'],preview:[{name:'Все выбранные строки и столбцы',rows}]};
}
function spreadsheetCompute(kind,files,settings){if(kind==='merge')return merge(files);if(kind==='reconcile')return reconcile(files,settings);if(kind==='suggest')return computeSuggestions(files);if(kind==='audit-suggest')return auditSuggestions(files);if(kind==='audit')return auditReport(files,settings);if(kind==='dedup')return deduplicateRows(files);if(kind==='csvout')return selectedCSV(files,settings);fail('Неизвестная табличная операция.');}
// Business documents: only explicitly labelled source fields and explicit placeholder tokens.
const BUSINESS_FIELDS={
 name:'Наименование',inn:'ИНН',kpp:'КПП',ogrn:'ОГРН / ОГРНИП',address:'Юридический адрес',
 bank:'Банк',bik:'БИК',account:'Расчётный счёт',corr:'Корреспондентский счёт',director:'Руководитель',phone:'Телефон',email:'Электронная почта'
};
const BUSINESS_LABELS={
 name:['наименование','полное наименование','наименование организации','организация','название организации','контрагент'],
 inn:['инн'],kpp:['кпп'],ogrn:['огрн','огрнип','огрн / огрнип'],address:['юридический адрес','юр. адрес','юр адрес','адрес'],
 bank:['банк','наименование банка','банк получателя'],bik:['бик'],account:['расчетный счет','расч. счет','р/с','рс','р.с.'],
 corr:['корреспондентский счет','корр. счет','к/с','кс','к.с.'],director:['руководитель','генеральный директор','директор','фио руководителя'],
 phone:['телефон','тел.'],email:['электронная почта','email','e-mail','почта']
};
const BUSINESS_MANUAL={number:'Номер документа',date:'Дата документа',product:'Товар / услуга',qty:'Количество',price:'Цена',net:'Сумма без НДС',total:'Стоимость / сумма',vat:'НДС (как в шаблоне)'};
// Invoice preview: explicit net unit price, fractional quantity and per-line VAT.
function invoiceCalculate(rows){
 assert(Array.isArray(rows)&&rows.length>=1&&rows.length<=20,'Введите от 1 до 20 позиций.');
 const fixed=(v,scale,max,label,positive=false)=>{
  assert(typeof v==='string'&&new RegExp('^\\d{1,10}(?:[.,]\\d{1,'+scale+'})?$').test(v),label+': введите число без пробелов и знаков, до '+scale+' дробных цифр.');
  const [a,b='']=v.replace(',','.').split('.'),n=BigInt(a)*10n**BigInt(scale)+BigInt(b.padEnd(scale,'0'));
  assert(n<=max&&(!positive||n>0n),label+': число вне допустимого диапазона.');return n;
 };
 const round=(n,d)=>(n+d/2n)/d;
 const money=n=>String(n/100n)+','+String(n%100n).padStart(2,'0');
 let net=0n,vat=0n;
 const lines=rows.map((r,i)=>{
  const label='Позиция '+(i+1);
  assert(r&&typeof r.name==='string'&&r.name.trim()&&businessSafeValue(r.name)&&r.name.length<=200,label+': укажите название.');
  const qty=fixed(r.qty,3,1000000000n,label+' количество',true);
  const price=fixed(r.price,2,100000000000n,label+' цена без НДС');
  const rate=fixed(r.rate,2,10000n,label+' ставка НДС');
  const n=round(qty*price,1000n),v=round(n*rate,10000n);
  net+=n;vat+=v;
  return {name:r.name.trim(),qty:r.qty.replace('.',','),price:money(price),rate:r.rate.replace('.',','),net:money(n),vat:money(v),total:money(n+v)};
 });
 return {lines,net:money(net),vat:money(vat),total:money(net+vat)};
}
const businessNorm=s=>headerNorm(s).replace(/ё/g,'е').replace(/\s+/g,' ').replace(/[:：]$/,'').trim();
const businessLabels=new Map(Object.entries(BUSINESS_LABELS).flatMap(([k,ls])=>ls.map(l=>[businessNorm(l),k])));
const businessToken=/\{\{([a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)?)\}\}/g;
function businessSafeValue(v){return typeof v==='string'&&v.length<=1000&&!/[\x00-\x1f\x7f{}]/.test(v)}
function businessFormat(key,v){
 const tests={inn:/^(?:\d{10}|\d{12})$/,kpp:/^\d{4}[A-Z0-9]{2}\d{3}$/,ogrn:/^(?:\d{13}|\d{15})$/,bik:/^\d{9}$/,account:/^\d{20}$/,corr:/^\d{20}$/};
 return !tests[key]||tests[key].test(v);
}
async function businessDocx(f,signal){
 await verifyActualZip(f.bytes,signal);const z=await JSZip.loadAsync(f.bytes,{checkCRC32:true});await verifyZipXml(z);await verifyWordSafety(z,signal);
 const part=z.file('word/document.xml');assert(part,'Нет основного документа Word.');
 return {z,raw:await part.async('string')};
}
function businessParagraph(p){return Array.from(p.getElementsByTagNameNS(W,'t')).map(t=>t.textContent).join('')}
function businessRowsWord(raw){
 const doc=xml(raw,'word/document.xml');const rows=[];
 for(const p of doc.getElementsByTagNameNS(W,'p')){
  if(p.parentElement?.localName==='tc')continue;
  const line=businessParagraph(p);if(line.trim())rows.push([line]);
 }
 for(const tr of doc.getElementsByTagNameNS(W,'tr')){
  const cells=Array.from(tr.children).filter(n=>n.namespaceURI===W&&n.localName==='tc');
  if(cells.length>0)rows.push(cells.map(cell=>Array.from(cell.getElementsByTagNameNS(W,'p')).map(businessParagraph).join(' ').trim()));
 }
 return rows;
}
async function businessRowsPdf(f,signal){
 assert(new TextDecoder().decode(f.bytes.slice(0,5))==='%PDF-','Неверная сигнатура PDF.');
 pdfjsLib.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.min.js';
 const task=pdfjsLib.getDocument({data:f.bytes.slice(),isEvalSupported:false,disableFontFace:true,useSystemFonts:true,disableAutoFetch:true});
 task.onPassword=()=>task.destroy().catch(()=>{});
 const cancel=()=>task.destroy().catch(()=>{});signal?.addEventListener('abort',cancel,{once:true});
 try{
  const doc=await task.promise;assert(doc.numPages>0&&doc.numPages<=5,'Карточка PDF: не более пяти страниц.');
  let rows=[];
  for(let i=1;i<=doc.numPages;i++){
   checkAbort(signal);const p=await doc.getPage(i);try{
    const items=(await p.getTextContent({disableCombineTextItems:true})).items.filter(x=>typeof x.str==='string'&&x.str.trim());
    assert(items.length>0&&items.length<=1000,'Нет текстового слоя или слишком сложная страница PDF. Скан пока не распознаётся.');
    const lines=[];
    for(const x of items){assert(Math.abs(x.transform[1])<0.01&&Math.abs(x.transform[2])<0.01,'Повернутый текст PDF не поддерживается.');
     const y=x.transform[5];let line=lines.find(l=>Math.abs(l.y-y)<1.5);if(!line){line={y,items:[]};lines.push(line)}line.items.push(x);}
    lines.sort((a,b)=>b.y-a.y);
    for(const line of lines){line.items.sort((a,b)=>a.transform[4]-b.transform[4]);let a=line.items.map(x=>x.str.trim());rows.push(a)}
   }finally{p.cleanup()}
  }
  return rows;
 }finally{signal?.removeEventListener('abort',cancel);await task.destroy().catch(()=>{})}
}
async function businessRead(input,signal){
 const [f]=await loadInput([input],signal,1);let rows=[];
 if(/\.docx$/i.test(f.name)){rows=businessRowsWord((await businessDocx(f,signal)).raw)}
 else if(/\.xlsx$/i.test(f.name)){
  const info=await batchDoc(f,signal);assert(!info.doc.getElementsByTagNameNS(SML,'f').length,'Формулы в карточке не поддерживаются.');const book=XLSX.read(f.bytes,{type:'array',cellFormula:true,cellNF:true});const sh=book.Sheets[info.name],r=XLSX.utils.decode_range(sh['!ref']);
  assert(r.e.r-r.s.r<200&&r.e.c-r.s.c<10,'Карточка XLSX: до 200 строк и 10 столбцов.');
  for(let i=r.s.r;i<=r.e.r;i++){let row=[];for(let j=r.s.c;j<=r.e.c;j++){const c=sh[XLSX.utils.encode_cell({r:i,c:j})];assert(!c?.f,'Формулы в карточке не поддерживаются.');row.push(c?.t==='s'?String(c.v):c&&c.v!==undefined&&c.v!==null&&c.v!==''?{nonText:true}:null)}rows.push(row)}
 }else if(/\.pdf$/i.test(f.name))rows=await businessRowsPdf(f,signal);else fail('Карточка: DOCX, XLSX или текстовый PDF.');
 const candidates=Object.fromEntries(Object.keys(BUSINESS_FIELDS).map(k=>[k,new Set()]));
 const notices=[],invalid=new Set();
 const reject=(k,i,why)=>{invalid.add(k);notices.push(BUSINESS_FIELDS[k]+' (запись '+(i+1)+'): '+why+' Поле оставлено пустым — проверьте вручную.');};
 for(const [i,raw] of rows.entries()){
  const present=raw.filter(v=>typeof v==='string'?v.trim():v?.nonText);
  const row=present.filter(v=>typeof v==='string').map(v=>v.trim());if(!row.length)continue;
  let k=null,v=null;
  if(typeof present[0]==='string'&&present.some(v=>typeof v!=='string')){
   k=businessLabels.get(businessNorm(present[0]));
   if(k){reject(k,i,'Нет точного текстового значения в XLSX.');continue;}
  }
  if(row.length===2&&businessLabels.has(businessNorm(row[0]))){k=businessLabels.get(businessNorm(row[0]));v=row[1]}
  else{const line=row.join(' ');const m=/^([^:：]{1,60})[:：]\s*(.+)$/.exec(line);if(m){k=businessLabels.get(businessNorm(m[1]));v=m[2].trim()}}
  if(k&&v){if(businessSafeValue(v)&&businessFormat(k,v))candidates[k].add(v);else reject(k,i,'Значение не принято автоматически.');}
 }
 const fields={}, conflicts=[];
 for(const [k,set] of Object.entries(candidates)){if(set.size===1&&!invalid.has(k))fields[k]=[...set][0];else if(set.size>1)conflicts.push(BUSINESS_FIELDS[k]);}
 if(!Object.keys(fields).length)notices.push('Однозначные реквизиты не найдены. Заполните поля вручную по оригиналу.');
 if(conflicts.length)notices.push('Два разных значения: '+conflicts.join(', ')+'. Поля оставлены пустыми.');
 checkAbort(signal);return {fields,notices};
}
function businessReplace(s,values,edits,loc){
 const result=s.replace(businessToken,(whole,k)=>{
  assert(Object.hasOwn(values,k),'Неизвестный маркер '+whole+' в '+loc+'.');
  const v=values[k];assert(businessSafeValue(v)&&v.trim(),'Заполните '+whole+' по оригиналу или вручную.');
  const [side,field]=k.split('.');if(field)assert(businessFormat(field,v),'Проверьте формат '+whole+'.');
  edits.push({location:loc,token:k,value:v});return v;
 });
 assert(!/\{\{|\}\}/.test(result),'Некорректный или разорванный маркер в '+loc+'.');return result;
}
// Bounded ordinary Word templates: explicit addresses in simple top-level tables and paragraphs.
function wordCellTargets(doc){
 const body=doc.getElementsByTagNameNS(W,'body')[0];assert(body,'Нет основного текста Word.');
 const children=(el,tag)=>Array.from(el.children).filter(n=>n.namespaceURI===W&&n.localName===tag);
 const all=Array.from(doc.getElementsByTagNameNS(W,'tbl')),tables=children(body,'tbl');
 assert(tables.length<=20&&tables.length===all.length,'Нужны обычные таблицы основного текста без вложения (до 20).');
 assert(!['sdt','ins','del','moveFrom','moveTo','gridSpan','vMerge','hMerge','gridBefore','gridAfter','vanish','webHidden'].some(k=>doc.getElementsByTagNameNS(W,k).length),'Сложные, объединённые, скрытые или изменяемые таблицы не поддерживаются.');
 const out=new Map();let count=0;
 tables.forEach((table,ti)=>{
  const rows=children(table,'tr');assert(rows.length>0&&rows.length<=100,'Таблица: до 100 строк.');
  const grid=children(table,'tblGrid')[0],width=grid?children(grid,'gridCol').length:0;
  assert(width>0&&width<=20,'Таблица: до 20 столбцов.');
  rows.forEach((row,ri)=>{
   const cells=children(row,'tc');assert(cells.length===width,'Неровная структура таблицы.');
   count+=cells.length;assert(count<=2000,'Шаблон: до 2000 ячеек.');
   cells.forEach((cell,ci)=>{
    const p=children(cell,'p')[0];
    if(!p||Array.from(cell.children).some(n=>n!==p&&!(n.namespaceURI===W&&n.localName==='tcPr')))return;
    if(Array.from(p.children).some(n=>n.namespaceURI!==W||!['pPr','r'].includes(n.localName)))return;
    const runs=children(p,'r');if(runs.length>1)return;
    const run=runs[0]||null;
    if(run&&Array.from(run.children).some(n=>n.namespaceURI!==W||n.localName!=='rPr'))return;
    if(cell.textContent.trim())return;
    const addr='T'+(ti+1)+':R'+(ri+1)+':C'+(ci+1);
    const context=cells.map((x,j)=>j===ci?'[пусто]':Array.from(x.getElementsByTagNameNS(W,'t')).map(t=>t.textContent).join('').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,80)).join(' | ').slice(0,220);
    out.set(addr,{addr,context,p,run});
   });
  });
 });
 // Only an empty paragraph or one complete, whitelisted label followed by a colon.
 // No inferred field assignment. Paragraph numbers include all direct body paragraphs.
 const paragraphs=children(body,'p');assert(paragraphs.length<=300,'Шаблон: до 300 обычных абзацев.');
 const labels=new Set([...businessLabels.keys(),'продавец','покупатель','номер договора','номер счета','дата','товар','услуга','стоимость','сумма','итого','количество','цена','ндс','без ндс','к оплате','предмет договора']);
 const text=p=>p?Array.from(p.getElementsByTagNameNS(W,'t')).map(t=>t.textContent).join('').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,90):'';
 paragraphs.forEach((p,pi)=>{
  if(Array.from(p.children).some(n=>n.namespaceURI!==W||!['pPr','r'].includes(n.localName)))return;
  const runs=children(p,'r');if(runs.length>1)return;
  const run=runs[0]||null,ts=run?children(run,'t'):[];
  if(run&&Array.from(run.children).some(n=>n.namespaceURI!==W||!['rPr','t'].includes(n.localName)))return;
  let prefix='';
  if(ts.length===1){
   const v=ts[0].textContent;
   if(v.length>80||v!==v.trim()||!v.endsWith(':')||!labels.has(businessNorm(v)))return;
   prefix=' ';
  }else if(ts.length!==0||p.textContent.trim())return;
  const addr='P'+(pi+1),context=prefix?'Метка: '+text(p)+' [добавить значение]':'[пустой абзац] До: '+text(paragraphs[pi-1])+' | После: '+text(paragraphs[pi+1]);
  out.set(addr,{addr,context,p,run,prefix});
 });
 return out;
}
async function checkWordMapping(parsed){
 const settings=parsed.z.file('word/settings.xml');
 if(settings){const d=xml(await settings.async('string'),'word/settings.xml');assert(!d.getElementsByTagNameNS(W,'documentProtection').length,'Защищённый документ Word пока не поддерживается.');}
 const d=xml(parsed.raw,'word/document.xml');
 assert(!/\{\{|\}\}/.test(Array.from(d.getElementsByTagNameNS(W,'t')).map(t=>t.textContent).join('')),'Выберите режим маркеров для размеченного документа.');
 return d;
}
async function inspectWordCells(input,signal){
 const [f]=await loadInput([input],signal,1);assert(/\.docx$/i.test(f.name),'Выберите DOCX без маркеров.');
 const d=await checkWordMapping(await businessDocx(f,signal));checkAbort(signal);
 return Array.from(wordCellTargets(d).values()).map(({addr,context})=>({addr,context}));
}
function patchWordCells(doc,assignments,map,edits){
 assert(Array.isArray(assignments)&&assignments.length>=1&&assignments.length<=20,'Укажите от 1 до 20 соответствий Word.');
 const targets=wordCellTargets(doc),seen=new Set(),undo=[],serializer=new XMLSerializer(),before=serializer.serializeToString(doc);
 for(const {addr,key} of assignments){
  assert(typeof addr==='string'&&/^(?:T[1-9][0-9]*:R[1-9][0-9]*:C[1-9][0-9]*|P[1-9][0-9]*)$/.test(addr)&&!seen.has(addr),'Неверный или повторный адрес Word: '+addr);
  seen.add(addr);assert(Object.hasOwn(map,key),'Неизвестное поле.');
  const target=targets.get(addr);assert(target,'Адрес '+addr+' должен быть показанной простой ячейкой, пустым абзацем или незаполненной меткой Word.');
  const value=businessReplace('{{'+key+'}}',map,edits,addr+' ('+target.context+')');
  const r=target.run||doc.createElementNS(W,'w:r'),t=doc.createElementNS(W,'w:t');
  t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=(target.prefix||'')+value;r.append(t);
  if(!target.run)target.p.append(r);
  undo.push(target.run?t:r);
 }
 const output=serializer.serializeToString(doc),expected=Array.from(doc.getElementsByTagNameNS(W,'t')).map(t=>t.textContent);
 for(const node of undo)node.remove();
 assert(serializer.serializeToString(doc)===before,'Изменены посторонние узлы Word.');
 const verified=xml(output,'Word mapping output');
 assert(same(expected,Array.from(verified.getElementsByTagNameNS(W,'t')).map(t=>t.textContent)),'Контроль текста Word не совпал.');
 return {output,expected};
}
// Only exact party-qualified labels; never infer a party from a generic "ИНН".
const EXCEL_GUIDE_LABELS=new Map();
for(const [party,word] of [['seller','продавца'],['buyer','покупателя']]){
 for(const [field,aliases] of Object.entries(BUSINESS_LABELS))
  for(const alias of aliases)if(!(field==='address'&&alias==='адрес')&&!(field==='name'&&alias==='контрагент'))EXCEL_GUIDE_LABELS.set(businessNorm(alias+' '+word),party+'.'+field);
 EXCEL_GUIDE_LABELS.set(word==='продавца'?'продавец':'покупатель',party+'.name');
}
for(const [label,key] of [['номер документа','number'],['номер договора','number'],['номер счета','number'],['дата документа','date'],['предмет договора','product']])
 EXCEL_GUIDE_LABELS.set(label,key);
function guidedExcelTargets(info,sh){
 assert(!['mergeCells','sheetProtection','autoFilter','tableParts','conditionalFormatting','dataValidations','hyperlinks','drawing','legacyDrawing'].some(k=>info.doc.getElementsByTagNameNS(SML,k).length),'Подсказки: нужен простой лист без объединений, защиты, таблиц, ссылок или объектов.');
 assert(!info.doc.getElementsByTagNameNS(SML,'f').length,'Шаблон с формулами не поддерживается.');
 const cells=Array.from(info.doc.getElementsByTagNameNS(SML,'c'));assert(cells.length===info.cells.size&&cells.length<=3000,'Повторные адреса или слишком большой шаблон.');
 const range=XLSX.utils.decode_range(info.dimension);
 const columns=Array.from(info.doc.getElementsByTagNameNS(SML,'col'));
 const visible=(node,pos)=>node.parentElement?.localName==='row'&&Number(node.parentElement.getAttribute('r'))===pos.r+1&&!['1','true'].includes(node.parentElement.getAttribute('hidden'))&&!columns.some(n=>['1','true'].includes(n.getAttribute('hidden'))&&pos.c+1>=Number(n.getAttribute('min'))&&pos.c+1<=Number(n.getAttribute('max')));
 const inRange=pos=>pos.r>=range.s.r&&pos.r<=range.e.r&&pos.c>=range.s.c&&pos.c<=range.e.c;
 const targets=[],keys=new Set();
 for(const [addr,node] of info.cells){
  const cell=sh[addr];if(cell?.t!=='s')continue;
  assert(!/\{\{|\}\}/.test(String(cell.v)),'Для шаблона с маркерами выберите режим маркеров.');
  const key=EXCEL_GUIDE_LABELS.get(businessNorm(String(cell.v)));if(!key)continue;
  assert(!keys.has(key),'Повторная метка реквизита «'+cell.v+'». Используйте ручное сопоставление.');keys.add(key);
  const label=literal(info,addr,false).value;
  assert(label===cell.v&&label.length<=80&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(label),'Нестандартная метка '+addr+'.');
  const pos=XLSX.utils.decode_cell(addr);
  assert(inRange(pos)&&visible(node,pos)&&pos.c<16383,'Скрытая или недопустимая метка '+addr+'.');
  const next={r:pos.r,c:pos.c+1},target=XLSX.utils.encode_cell(next),blank=info.cells.get(target);
  assert(blank&&inRange(next)&&visible(blank,next)&&blank.parentElement===node.parentElement&&blank.children.length===0&&/^[1-9]\d*$/.test(blank.getAttribute('s')||'')&&(!blank.hasAttribute('t')||blank.getAttribute('t')==='n')&&(!sh[target]||sh[target].t==='z'),'Рядом с меткой '+addr+' («'+label+'») нет существующей видимой пустой оформленной ячейки '+target+'.');
  literal(info,target,true);rawCell(info.rx,target);
  targets.push({addr:target,key,context:addr+' «'+label+'» → '+target});
 }
 assert(targets.length<=20,'До 20 однозначных меток; используйте ручное сопоставление.');
 return targets;
}
async function inspectExcelGuide(input,signal){
 const [f]=await loadInput([input],signal,1),info=await batchDoc(f,signal);
 const book=XLSX.read(f.bytes,{type:'array',cellFormula:true,cellNF:true});
 const targets=guidedExcelTargets(info,book.Sheets[info.name]);checkAbort(signal);return targets;
}
async function businessPrepare(template,values,signal,assignments=null,invoice=null,excelGuide=false){
 const [f]=await loadInput([template],signal,1);
 if(excelGuide)assert(/\.xlsx$/i.test(f.name)&&invoice===null&&Array.isArray(assignments),'Подсказки применимы только к обычному XLSX без позиций.');
 const map={};for(const side of ['seller','buyer'])for(const k of Object.keys(BUSINESS_FIELDS))map[side+'.'+k]=values[side+'.'+k]??'';
 for(const k of Object.keys(BUSINESS_MANUAL))map[k]=values[k]??'';
 const itemKeys=['name','qty','price','rate','net','vat','total'];
 if(invoice!==null){
  assert(assignments===null&&/\.xlsx$/i.test(f.name),'Позиции поддерживаются только в XLSX с явными маркерами.');
  assert(Array.isArray(invoice.lines)&&invoice.lines.length>=1&&invoice.lines.length<=20,'Неверное число позиций.');
  for(const k of ['net','vat','total'])assert(map[k]===invoice[k],'Перенесите подтверждённые итоги.');
  invoice.lines.forEach((line,i)=>{for(const k of itemKeys){assert(businessSafeValue(line[k])&&line[k].trim(),'Пустое поле позиции.');map['item'+(i+1)+'.'+k]=line[k]}});
 }

 if(/\.pdf$/i.test(f.name)){
  assert(invoice===null,'PDF: товарные строки не поддерживаются.');
  return await globalThis.fillBusinessPdf(f,map,businessReplace,signal,assignments);
 }
 let z,edits=[],changed=new Set(),expected=null,ext,mime;
 if(/\.docx$/i.test(f.name)){
  ext='docx';mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const parsed=await businessDocx(f,signal);z=parsed.z;const doc=xml(parsed.raw,'word/document.xml');
  for(const part of Object.values(z.files).filter(x=>!x.dir&&/^word\/.*\.xml$/i.test(x.name)&&x.name!=='word/document.xml')){
   const d=xml(await part.async('string'),part.name);const txt=Array.from(d.getElementsByTagNameNS(W,'t')).map(n=>n.textContent).join('');
   assert(!/\{\{|\}\}/.test(txt),'Маркеры вне основного текста (колонтитулы и др.) пока не поддерживаются.');
  }
  if(assignments!==null){
   const d=await checkWordMapping(parsed),patch=patchWordCells(d,assignments,map,edits);
   expected=patch.expected;z.file('word/document.xml',patch.output);changed.add('word/document.xml');
  }else{
  for(const [i,p] of Array.from(doc.getElementsByTagNameNS(W,'p')).entries()){
   const ts=Array.from(p.getElementsByTagNameNS(W,'t'));
   const before=ts.map(t=>t.textContent).join('');if(!/\{\{|\}\}/.test(before))continue;
   const replacement=businessReplace(before,map,[],'абзац '+(i+1));
   for(const t of ts){if(!/\{\{|\}\}/.test(t.textContent))continue;
    assert(t.parentElement?.localName==='r'&&t.parentElement.parentElement===p,'Маркеры в поле Word, ссылке или сложной разметке не поддерживаются.');
    const after=businessReplace(t.textContent,map,edits,'абзац '+(i+1));
    t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=after;
   }
   assert(ts.map(t=>t.textContent).join('')===replacement,'Маркер разорван между фрагментами Word. В шаблоне введите его одним непрерывным фрагментом.');
  }
  expected=Array.from(doc.getElementsByTagNameNS(W,'t')).map(t=>t.textContent);
  z.file('word/document.xml',new XMLSerializer().serializeToString(doc));changed.add('word/document.xml');
  }
 }else if(/\.xlsx$/i.test(f.name)){
  ext='xlsx';mime='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const info=await batchDoc(f,signal);assert(!info.doc.getElementsByTagNameNS(SML,'f').length,'Формулы в шаблоне счёта пока не поддерживаются.');z=info.z;const book=XLSX.read(f.bytes,{type:'array',cellFormula:true,cellNF:true});const sh=book.Sheets[info.name],patches=[];expected=[];
  if(excelGuide){const targets=guidedExcelTargets(info,sh);assert(targets.length>0&&same(assignments,targets.map(({addr,key})=>({addr,key}))),'Карта подсказок не совпадает с текущим шаблоном. Проверьте его заново.');}
  if(invoice!==null){
   assert(!['mergeCells','sheetProtection','autoFilter','tableParts','conditionalFormatting','dataValidations'].some(k=>info.doc.getElementsByTagNameNS(SML,k).length),'Таблица позиций: сложные, объединённые или защищённые листы пока не поддерживаются.');
   const locations=new Map(), columns=Array.from(info.doc.getElementsByTagNameNS(SML,'col'));
   for(const [addr,node] of info.cells){
    const cell=sh[addr];if(cell?.t!=='s')continue;
    const value=String(cell.v),tokens=[...value.matchAll(businessToken)].map(m=>m[1]);
    for(const key of tokens.filter(k=>k.startsWith('item')||['net','vat','total'].includes(k))){
     assert(value==='{{'+key+'}}'&&!locations.has(key)&&Object.hasOwn(map,key),'Маркер позиции или итога должен быть отдельной уникальной ячейкой: '+key);
     const pos=XLSX.utils.decode_cell(addr);
     assert(!['1','true'].includes(node.parentElement?.getAttribute('hidden'))&&!columns.some(n=>['1','true'].includes(n.getAttribute('hidden'))&&pos.c+1>=Number(n.getAttribute('min'))&&pos.c+1<=Number(n.getAttribute('max'))),'Скрытые ячейки позиций или итогов не поддерживаются.');
     locations.set(key,pos);
    }
   }
   let first=null,baseCols=null;
   for(let i=1;i<=invoice.lines.length;i++){
    const positions=itemKeys.map(k=>locations.get('item'+i+'.'+k));
    assert(positions.every(Boolean),'В шаблоне не хватает всех 7 маркеров позиции '+i+'.');
    const row=positions[0].r,cols=positions.map(p=>p.c);
    assert(positions.every(p=>p.r===row),'Все поля одной позиции должны быть в одной строке.');
    if(i===1){first=row;baseCols=cols;}else assert(row===first+i-1&&same(cols,baseCols),'Строки позиций должны идти подряд в одинаковых колонках.');
   }
   for(const k of ['net','vat','total'])assert(locations.has(k)&&!(locations.get(k).r>=first&&locations.get(k).r<first+invoice.lines.length),'Итоги должны быть в отдельных ячейках вне строк позиций.');
  }
  if(assignments!==null){
   assert(Array.isArray(assignments)&&assignments.length>0&&assignments.length<=20,'Укажите от 1 до 20 соответствий.');
   assert(!['mergeCells','sheetProtection','autoFilter','tableParts','conditionalFormatting','dataValidations'].some(k=>info.doc.getElementsByTagNameNS(SML,k).length),'Ручная подстановка: объединённые, защищённые или сложные листы пока не поддерживаются.');
   const used=new Set();
   for(const {addr,key} of assignments){
    assert(typeof addr==='string'&&/^[A-Z]{1,3}[1-9][0-9]{0,6}$/.test(addr)&&!used.has(addr),'Неверный или повторный адрес ячейки: '+addr);
    used.add(addr);assert(Object.hasOwn(map,key),'Неизвестное поле.');
    const node=info.cells.get(addr),cell=sh[addr];
    assert(node&&node.children.length===0&&(!node.hasAttribute('t')||node.getAttribute('t')==='n')&&(!cell||cell.t==='z'),'Ячейка '+addr+' должна быть существующей пустой ячейкой шаблона (например, с рамкой).');
    const pos=XLSX.utils.decode_cell(addr),range=XLSX.utils.decode_range(info.dimension);
    assert(pos.r>=range.s.r&&pos.r<=range.e.r&&pos.c>=range.s.c&&pos.c<=range.e.c,'Адрес вне области шаблона.');
    const parent=node.parentElement;assert(parent?.localName==='row'&&!['1','true'].includes(parent.getAttribute('hidden')),'Скрытая строка не поддерживается.');
    assert(!Array.from(info.doc.getElementsByTagNameNS(SML,'col')).some(n=>['1','true'].includes(n.getAttribute('hidden'))&&pos.c+1>=Number(n.getAttribute('min'))&&pos.c+1<=Number(n.getAttribute('max'))),'Скрытая колонка не поддерживается.');
    const after=businessReplace('{{'+key+'}}',map,edits,addr);
    const raw=rawCell(info.rx,addr),copy=node.cloneNode(false);copy.setAttribute('t','inlineStr');
    const is=info.doc.createElementNS(SML,'is'),t=info.doc.createElementNS(SML,'t');t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=after;is.append(t);copy.append(is);
    patches.push({...raw,addr,replacement:new XMLSerializer().serializeToString(copy),shared:false});expected.push([addr,after]);
   }
  }else for(const [addr,node] of info.cells){
   const cell=sh[addr];assert(!cell?.f,'Формулы в шаблоне счёта пока не поддерживаются.');
   if(cell?.t!=='s'||!/\{\{|\}\}/.test(String(cell.v)))continue;
   const {value}=literal(info,addr,false);const after=businessReplace(value,map,edits,addr);
   const raw=rawCell(info.rx,addr);const copy=node.cloneNode(false);copy.setAttribute('t','inlineStr');
   const is=info.doc.createElementNS(SML,'is'),t=info.doc.createElementNS(SML,'t');t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=after;is.append(t);copy.append(is);
   patches.push({...raw,addr,replacement:new XMLSerializer().serializeToString(copy),shared:node.getAttribute('t')==='s'});expected.push([addr,after]);
  }
  let rx=info.rx;for(const p of patches.sort((a,b)=>b.start-a.start))rx=rx.slice(0,p.start)+p.replacement+rx.slice(p.end);
  if(assignments!==null||invoice!==null){let undo=rx;for(const x of [...patches].reverse()){const token=rawCell(undo,x.addr);assert(token.raw===x.replacement,'Не совпала запись.');undo=undo.slice(0,token.start)+x.raw+undo.slice(token.end);}assert(undo===info.rx,'Изменены посторонние данные листа.');}
  xml(rx,SHEET);z.file(SHEET,rx);changed.add(SHEET);
  const converted=patches.filter(p=>p.shared).length;
  if(converted&&info.sharedDoc?.documentElement.hasAttribute('count')){
   const tag=/<sst(?=\s|>)[^>]*>/.exec(info.sharedRaw);assert(tag,'Не найден счётчик общих строк.');
   const pattern=/\bcount\s*=\s*(['"])(\d+)\1/;const cm=pattern.exec(tag[0]);assert(cm&&Number(cm[2])===info.sharedCount,'Некорректный счётчик общих строк.');
   z.file('xl/sharedStrings.xml',info.sharedRaw.slice(0,tag.index)+tag[0].replace(pattern,'count="'+(info.sharedCount-converted)+'"')+info.sharedRaw.slice(tag.index+tag[0].length));changed.add('xl/sharedStrings.xml');
  }
 }else fail('Шаблон должен быть DOCX, XLSX или поддерживаемой PDF-формой.');
 assert(edits.length>0&&edits.length<=300,'Нужен шаблон с 1–300 явными маркерами вида {{seller.name}} или ручными соответствиями.');
 const bytes=await z.generateAsync({type:'uint8array',compression:'DEFLATE'});await verifyActualZip(bytes,signal);
 const out=await JSZip.loadAsync(bytes,{checkCRC32:true});const original=await JSZip.loadAsync(f.bytes,{checkCRC32:true});
 const names=o=>Object.values(o.files).filter(x=>!x.dir).map(x=>x.name).sort();
 assert(same(names(out),names(original)),'Изменился состав архива.');
 for(const p of names(original)){checkAbort(signal);if(!changed.has(p))assert(await hash(await original.file(p).async('uint8array'))===await hash(await out.file(p).async('uint8array')),'Изменена незапланированная часть: '+p);}
 if(ext==='docx'){
  const doc=xml(await out.file('word/document.xml').async('string'),'output DOCX');
  assert(same(expected,Array.from(doc.getElementsByTagNameNS(W,'t')).map(t=>t.textContent)),'Текст результата не прошёл проверку.');
 }else{
  const outBook=XLSX.read(bytes,{type:'array',cellFormula:true});const sheet=outBook.Sheets[outBook.SheetNames[0]];
  for(const [addr,v] of expected)assert(sheet[addr]?.t==='s'&&sheet[addr].v===v&&!sheet[addr].f,'Ячейка '+addr+' не прошла проверку.');
 }
 return {bytes,edits,ext,mime,outputHash:await hash(bytes)};
}

globalThis.OfficeQA={process,hash,zipGuard,suggestKeys,suggestAuditRules,spreadsheetCompute,ocrWorkbook,pptTable,businessRead,businessPrepare,inspectWordCells,inspectExcelGuide,businessFields:BUSINESS_FIELDS,businessManual:BUSINESS_MANUAL,invoiceCalculate};
})();

