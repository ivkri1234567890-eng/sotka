(()=>{'use strict';
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main',S='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const guard=(ok,msg)=>{if(!ok)throw Error(msg)};
const abort=s=>{if(s?.aborted)throw Error('Обработка отменена.')};
const parse=s=>{const d=new DOMParser().parseFromString(s,'application/xml');guard(!d.querySelector('parsererror'),'Ошибка XML.');return d};
const elements=(d,ns,n)=>[...d.getElementsByTagNameNS(ns,n)];
const children=(n)=>[...n.children];
const textOK=s=>{guard(typeof s==='string'&&s.trim()===s&&/^[\x20-\x7E\u0400-\u04FF\u00AB\u00BB\u00B0\u00A7\u00B1\u2013-\u2014\u2018-\u201D\u2022\u2116\u20BD]*$/u.test(s)&&!s.includes('  '),'PDF: неподдерживаемые символы или пробелы. Скачайте исходный формат.');return s};
function rowsWord(d){
 const body=elements(d,W,'body')[0];guard(body,'Нет основного текста.');
 const forbidden=['drawing','pict','object','fldSimple','fldChar','instrText','hyperlink','footnoteReference','endnoteReference','commentReference','sdt','ins','del','numPr','vanish','specVanish','bidi','rtl','sym','tab','br','cr','vMerge','gridSpan','altChunk','oMath','oMathPara'];
 guard(!forbidden.some(n=>elements(d,W,n).length),'PDF: сложная разметка Word. Скачайте DOCX.');
 function p(n){
  guard(children(n).every(x=>x.namespaceURI===W&&['pPr','r'].includes(x.localName)),'PDF: сложный абзац.');
  for(const r of children(n).filter(x=>x.localName==='r'))guard(children(r).every(x=>x.namespaceURI===W&&['rPr','t'].includes(x.localName)),'PDF: нетекстовый фрагмент.');
  return textOK(elements(n,W,'t').map(x=>x.textContent).join(''));
 }
 const lines=[];
 for(const n of children(body)){
  guard(n.namespaceURI===W,'PDF: неизвестный объект.');
  if(n.localName==='p'){const v=p(n);if(v)lines.push(v)}
  else if(n.localName==='tbl'){
   guard(children(n).every(x=>['tblPr','tblGrid','tr'].includes(x.localName)),'PDF: сложная таблица.');
   for(const tr of children(n).filter(x=>x.localName==='tr')){
    guard(children(tr).every(x=>['trPr','tc'].includes(x.localName)),'PDF: сложная строка.');
    const cells=children(tr).filter(x=>x.localName==='tc');
    guard(cells.length>=1&&cells.length<=8,'PDF: таблица до 8 столбцов.');
    const values=cells.map(tc=>{guard(children(tc).every(x=>['tcPr','p'].includes(x.localName)),'PDF: вложенная таблица.');const ps=children(tc).filter(x=>x.localName==='p');guard(ps.length===1,'PDF: ячейка должна иметь один абзац.');return p(ps[0])});
    guard(values.every(v=>v&&!v.includes('|')),'PDF: пустые или неоднозначные ячейки. Скачайте DOCX.');
    lines.push(values.join(' | '));
   }
  }else guard(n.localName==='sectPr','PDF: нестандартный объект Word.');
 }
 return lines;
}
async function readLines(r,signal){
 const z=await JSZip.loadAsync(r.bytes,{checkCRC32:true});abort(signal);
 if(r.ext==='docx'){
  guard(!Object.keys(z.files).some(n=>/^word\/(?:media\/|embeddings\/|comments|footnotes|endnotes|header|footer)/i.test(n)),'PDF: рисунки, примечания, сноски и колонтитулы не поддерживаются.');
  return rowsWord(parse(await z.file('word/document.xml').async('string')));
 }
 guard(r.ext==='xlsx','PDF: неизвестный формат.');
 guard(!Object.keys(z.files).some(n=>/^xl\/(?:drawings\/|media\/|comments|tables\/|charts\/)/i.test(n)),'PDF: дополнительные объекты Excel не поддерживаются.');
 const d=parse(await z.file('xl/worksheets/sheet1.xml').async('string'));
 guard(!['mergeCell','f','hyperlink','headerFooter','drawing','legacyDrawing'].some(n=>elements(d,S,n).length),'PDF: сложный лист Excel.');
 guard(![...elements(d,S,'row'),...elements(d,S,'col')].some(x=>['1','true'].includes(x.getAttribute('hidden'))),'PDF: скрытые строки или столбцы.');
 const b=XLSX.read(r.bytes,{type:'array',cellNF:true,cellFormula:true}),sh=b.Sheets[b.SheetNames[0]],range=XLSX.utils.decode_range(sh['!ref']);
 guard(range.e.r-range.s.r<200&&range.e.c-range.s.c<8,'PDF: до 200 строк и 8 столбцов.');
 const lines=[];
 for(let i=range.s.r;i<=range.e.r;i++){
  const vals=[];
  for(let j=range.s.c;j<=range.e.c;j++){
   const adr=XLSX.utils.encode_cell({r:i,c:j}),c=sh[adr];
   if(!c||c.v===''){vals.push('');continue}
   guard(c.t==='s'||(c.t==='n'&&Number.isSafeInteger(c.v)&&c.z==='General'),'PDF: числовой формат, формула или иной тип не поддерживается.');
   vals.push(textOK(String(c.v)));
  }
  if(vals.every(x=>!x))continue;
  guard(vals.every(x=>x&&!x.includes('|')),'PDF: пустая или неоднозначная ячейка. Скачайте XLSX.');
  lines.push(vals.join(' | '));
 }
 return lines;
}
async function businessPdf(r,signal){
 const lines=await readLines(r,signal);
 guard(lines.length>0&&lines.length<=400&&lines.join('\n').length<=20000,'PDF: слишком длинный документ.');
 const [fontRes,licenseRes]=await Promise.all([fetch('/vendor/dejavu-sans.ttf',{signal}),fetch('/vendor/dejavu-license.txt',{signal})]);
 guard(fontRes.ok&&licenseRes.ok,'Не удалось загрузить локальный шрифт.');
 const fontBytes=new Uint8Array(await fontRes.arrayBuffer());
 guard(await OfficeQA.hash(fontBytes)==='7da195a74c55bef988d0d48f9508bd5d849425c1770dba5d7bfc6ce9ed848954','Шрифт не прошёл проверку.');
 const license=await licenseRes.text();
 const doc=await PDFLib.PDFDocument.create();doc.registerFontkit(fontkit);
 const font=await doc.embedFont(fontBytes,{subset:false});
 const glyphs=new Set(font.getCharacterSet());
 const heading='Текстовая копия заполненного документа';
 const size=11,margin=42,width=595.28-2*margin,step=17;
 const pages=[];let page=null,y=0;
 function newPage(){page=doc.addPage([595.28,841.89]);y=793;pages.push([]);guard(pages.length<=15,'PDF: не более 15 страниц.');}
 function draw(line){abort(signal);guard([...line].every(c=>glyphs.has(c.codePointAt(0))),'PDF: отсутствует символ шрифта.');if(!page||y<48)newPage();page.drawText(line,{x:margin,y,size,font});pages.at(-1).push(line);y-=step;}
 draw(heading);
 for(const row of lines){
  let line='';
  for(const word of row.split(' ')){
   guard(font.widthOfTextAtSize(word,size)<=width,'PDF: очень длинное слово; скачайте исходный формат.');
   const next=line?line+' '+word:word;
   if(line&&font.widthOfTextAtSize(next,size)>width){draw(line);line=word}else line=next;
  }
  if(line)draw(line);
 }
 doc.setTitle(heading);doc.setSubject(license);doc.setProducer('Рабочий офис QA — DejaVu Sans');
 const bytes=await doc.save();abort(signal);
 pdfjsLib.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.min.js';
 const task=pdfjsLib.getDocument({data:bytes.slice(),isEvalSupported:false,disableAutoFetch:true});const stop=()=>task.destroy().catch(()=>{});signal?.addEventListener('abort',stop,{once:true});
 try{
  const pdf=await task.promise;guard(pdf.numPages===pages.length,'PDF: число страниц не совпало.');
  for(let i=0;i<pages.length;i++){
   abort(signal);const p=await pdf.getPage(i+1);try{
    const rows=[];
    for(const item of (await p.getTextContent()).items){
     if(typeof item.str!=='string'||!item.str)continue;
     const yy=item.transform[5],x=item.transform[4];
     guard(x>=margin-1&&x+item.width<=595.28-margin+1&&yy>=47&&yy<=794,'PDF: текст вне страницы.');
     const last=rows.at(-1);if(last&&Math.abs(last.y-yy)<0.5)last.text+=item.str;else rows.push({y:yy,text:item.str});
    }
    guard(JSON.stringify(rows.map(x=>x.text))===JSON.stringify(pages[i]),'PDF: контроль текста не совпал. Скачайте исходный формат.');
   }finally{p.cleanup()}
  }
 }finally{signal?.removeEventListener('abort',stop);await task.destroy().catch(()=>{})}
 return {bytes,outputHash:await OfficeQA.hash(bytes),pages:pages.length};
}
// Restricted fillable AcroForm PDF, never overlays ordinary documents or signed forms.
async function inspectFormPdf(bytes,signal){
 abort(signal);
 pdfjsLib.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.min.js';
 const task=pdfjsLib.getDocument({data:bytes.slice(),isEvalSupported:false,disableAutoFetch:true,disableFontFace:true,useSystemFonts:true,maxImageSize:20000000});let render=null;
 const stop=()=>{try{render?.cancel()}catch{};task.destroy().catch(()=>{})};task.onPassword=stop;signal?.addEventListener('abort',stop,{once:true});
 try{
  const pdf=await task.promise;guard(pdf.numPages>=1&&pdf.numPages<=5,'Форма PDF: не более 5 страниц.');
  const pages=[],fields=new Map();
  for(let i=1;i<=pdf.numPages;i++){
   abort(signal);const p=await pdf.getPage(i);let canvas;
   try{
    const v=p.getViewport({scale:1});guard(p.rotate===0&&v.width>=50&&v.height>=50&&v.width<=1500&&v.height<=1500,'PDF: нестандартная геометрия страницы.');
    const ann=await p.getAnnotations({intent:'display'});guard(ann.length<=20,'PDF: слишком много полей.');
    const boxes=[];
    for(const a of ann){
     guard(a.subtype==='Widget'&&a.fieldType==='Tx'&&typeof a.fieldName==='string'&&!fields.has(a.fieldName),'PDF: только простые уникальные текстовые поля.');
     const r=a.rect;guard(Array.isArray(r)&&r.length===4&&r.every(Number.isFinite)&&r[0]>=p.view[0]&&r[1]>=p.view[1]&&r[2]<=p.view[2]&&r[3]<=p.view[3]&&r[2]>r[0]&&r[3]>r[1],'PDF: поле вне страницы.');
     guard(!boxes.some(b=>!(r[2]<=b[0]||b[2]<=r[0]||r[3]<=b[1]||b[3]<=r[1])),'PDF: поля пересекаются.');boxes.push(r);
     guard(typeof a.fieldValue==='string'||a.fieldValue==null,'PDF: неожиданный тип поля.');
     fields.set(a.fieldName,{page:i,rect:r,value:a.fieldValue??''});
    }
    const tc=await p.getTextContent({disableCombineTextItems:true});
    const scale=Math.min(1,720/v.width,1024/v.height),vp=p.getViewport({scale});
    canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.floor(vp.width));canvas.height=Math.max(1,Math.floor(vp.height));
    const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    render=p.render({canvasContext:ctx,viewport:vp,annotationMode:0,background:'rgb(255,255,255)'});await render.promise;render=null;abort(signal);
    pages.push({view:p.view,geometry:[v.width,v.height],text:await OfficeQA.hash(new TextEncoder().encode(JSON.stringify(tc.items.map(t=>[t.str,t.transform,t.width,t.height])))),pixels:await OfficeQA.hash(new Uint8Array(ctx.getImageData(0,0,canvas.width,canvas.height).data.buffer))});
   }finally{render=null;if(canvas)canvas.width=canvas.height=1;p.cleanup()}
  }
  return {pages,fields};
 }finally{signal?.removeEventListener('abort',stop);await task.destroy().catch(()=>{})}
}
async function loadBusinessForm(f,signal){
 guard(new TextDecoder().decode(f.bytes.slice(0,5))==='%PDF-','Неверная сигнатура PDF.');
 abort(signal);const L=PDFLib,doc=await L.PDFDocument.load(f.bytes,{updateMetadata:false,ignoreEncryption:false,throwOnInvalidObject:true});
 const N=L.PDFName.of;
 guard(!doc.isEncrypted&&doc.catalog.has(N('AcroForm')),'PDF: нужен незашифрованный интерактивный шаблон AcroForm.');
 const deny=new Set(['/AA','/OpenAction','/JavaScript','/JS','/XFA','/EmbeddedFiles','/EmbeddedFile','/RichMedia','/Launch','/Perms','/ByteRange','/Sig','/SigFlags','/A','/URI','/SubmitForm','/ImportData','/RichValue','/RV','/CO']);
 const visited=new Set();
 const inspect=o=>{
  if(!o||visited.has(o))return;visited.add(o);
  if(o instanceof L.PDFDict){for(const [k,v] of o.entries()){guard(!deny.has(k.toString()),'PDF: подписи, действия, вложения или сложная форма не поддерживаются.');inspect(v)}}
  else if(o instanceof L.PDFArray){for(let j=0;j<o.size();j++)inspect(o.get(j))}
  else if(o instanceof L.PDFRawStream)inspect(o.dict);
 };
 for(const [,o] of doc.context.enumerateIndirectObjects())inspect(o);
 const form=doc.getForm();guard(!form.hasXFA(),'PDF: XFA не поддерживается.');const fields=form.getFields();
 guard(fields.length>=1&&fields.length<=20,'PDF: от 1 до 20 пустых именованных полей.');
 const original=await inspectFormPdf(f.bytes,signal);
 guard(original.fields.size===fields.length,'PDF: скрытое, повторное или неполное поле.');
 const targets=[];
 for(const [i,field] of fields.entries()){
  abort(signal);const name=field.getName(),old=original.fields.get(name);
  guard(typeof name==='string'&&name.length>=1&&name.length<=120&&name===name.trim()&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069{}]/u.test(name),'PDF: небезопасное или слишком длинное имя поля.');
  guard(field instanceof L.PDFTextField&&field.acroField.getFlags()===0&&old&&old.value===''&&(field.getText()??'')==='','PDF: только пустые обычные поля без специальных флагов.');
  const widgets=field.acroField.getWidgets();guard(widgets.length===1,'PDF: одно видимое поле на имя.');
  const w=widgets[0],flags=w.getFlags(),rect=w.getRectangle(),rotation=w.getAppearanceCharacteristics()?.getRotation()??0;
  guard((flags===0||flags===4)&&rotation===0&&rect.width>=30&&rect.height>=20,'PDF: скрытое, повернутое или слишком маленькое поле.');
  targets.push({addr:'F'+(i+1),name,old,rect,field});
 }
 return {doc,fields,original,targets};
}
async function inspectBusinessPdf(file,signal){
 guard(file&&typeof file.name==='string'&&/\.pdf$/i.test(file.name)&&file.size>0&&file.size<=10*1024*1024,'Выберите PDF размером до 10 МБ.');
 const f={name:file.name,bytes:new Uint8Array(await file.arrayBuffer())};abort(signal);
 const {targets}=await loadBusinessForm(f,signal);
 return targets.map(t=>({addr:t.addr,context:'Стр. '+t.old.page+' · '+t.name+' · x '+Math.round(t.rect.x)+', y '+Math.round(t.rect.y)+' (от левого нижнего угла, pt)'}));
}
async function fillBusinessPdf(f,map,replace,signal,assignments=null){
 const L=PDFLib,{doc,fields,original,targets}=await loadBusinessForm(f,signal);
 const links=new Map();
 if(assignments!==null){
  guard(Array.isArray(assignments)&&assignments.length===targets.length,'PDF: сопоставьте все показанные поля.');
  for(const a of assignments){
   guard(a&&typeof a.addr==='string'&&targets.some(t=>t.addr===a.addr)&&!links.has(a.addr)&&typeof a.key==='string'&&Object.hasOwn(map,a.key),'PDF: неизвестный, повторный или незаполненный адрес.');
   links.set(a.addr,a.key);
  }
 }
 const fontRes=await fetch('/vendor/dejavu-sans.ttf',{signal});guard(fontRes.ok,'Не удалось загрузить локальный шрифт.');
 const fontBytes=new Uint8Array(await fontRes.arrayBuffer());guard(await OfficeQA.hash(fontBytes)==='7da195a74c55bef988d0d48f9508bd5d849425c1770dba5d7bfc6ce9ed848954','Шрифт не прошёл проверку.');
 doc.registerFontkit(fontkit);const font=await doc.embedFont(fontBytes,{subset:false}),glyphs=new Set(font.getCharacterSet()),edits=[],expected=new Map();
 for(const {field,name,addr,old,rect} of targets){
  abort(signal);const key=assignments===null?name:links.get(addr);
  guard(Object.hasOwn(map,key)&&!expected.has(name),'PDF: неизвестное или повторное имя поля '+name+'.');
  const value=textOK(replace('{{'+key+'}}',map,edits,'PDF, страница '+old.page+', '+addr+' — '+name));
  guard([...value].every(c=>glyphs.has(c.codePointAt(0)))&&font.widthOfTextAtSize(value,10)<=rect.width-12&&(field.getMaxLength()==null||value.length<=field.getMaxLength()),'PDF: значение не помещается или символ не поддерживается: '+key+'.');
  field.setText(value);field.setFontSize(10);field.updateAppearances(font);expected.set(name,value);
 }
 abort(signal);const bytes=await doc.save({useObjectStreams:false,updateFieldAppearances:false,addDefaultPage:false});
 guard(bytes.length<=10*1024*1024,'PDF: результат превышает лимит.');
 const reopened=await L.PDFDocument.load(bytes,{updateMetadata:false,throwOnInvalidObject:true});
 const outputFields=reopened.getForm().getFields();guard(outputFields.length===expected.size&&outputFields.every(t=>t instanceof L.PDFTextField&&expected.get(t.getName())===t.getText()),'PDF: повторное чтение формы не совпало.');
 const output=await inspectFormPdf(bytes,signal);
 guard(JSON.stringify(original.pages)===JSON.stringify(output.pages)&&output.fields.size===expected.size,'PDF: фон, текст или размеры страниц изменились.');
 for(const [key,old] of original.fields){
  const newField=output.fields.get(key);guard(newField&&newField.value===expected.get(key)&&newField.page===old.page&&JSON.stringify(newField.rect)===JSON.stringify(old.rect),'PDF: независимая проверка поля не совпала: '+key+'.');
 }
 return {bytes,edits,ext:'pdf',mime:'application/pdf',outputHash:await OfficeQA.hash(bytes)};
}
globalThis.fillBusinessPdf=fillBusinessPdf;
globalThis.inspectBusinessPdf=inspectBusinessPdf;

globalThis.businessPdf=businessPdf;
})();
