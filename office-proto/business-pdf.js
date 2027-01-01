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
globalThis.businessPdf=businessPdf;
})();
