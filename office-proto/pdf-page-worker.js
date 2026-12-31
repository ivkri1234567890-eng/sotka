/* Browser worker; pinned pdf-lib UMD served locally. No network except same-origin module. */
importScripts('/vendor/pdf-lib.js');
const {PDFDocument,PDFDict,PDFArray,PDFName,PDFRawStream,degrees}=PDFLib;
const assert=(x,m)=>{if(!x)throw Error(m)};
const bannedKeys=new Set(['/AcroForm','/XFA','/Annots','/AA','/OpenAction','/JavaScript','/JS','/Launch','/EmbeddedFiles','/AF','/Outlines','/Names','/Perms','/DSS','/RichMedia','/AcroForm','/SubmitForm','/ImportData','/Collection','/Encrypt']);
const bannedValues=new Set(['/JavaScript','/Launch','/SubmitForm','/ImportData','/GoToR','/Rendition','/RichMedia','/Sig','/Filespec','/EmbeddedFile','/Annot','/XFA']);
function inspect(doc){
 const seen=new Set();let visits=0;
 function walk(x,depth=0){
  if(!x||seen.has(x))return;seen.add(x);assert(depth<=64&&++visits<=100000,'Слишком сложная структура PDF.');
  if(x instanceof PDFName){assert(!bannedValues.has(x.asString()),'Активный или интерактивный компонент PDF.');}
  else if(x instanceof PDFRawStream){walk(x.dict,depth+1)}
  else if(x instanceof PDFDict){
   for(const [k,v] of x.entries()){
    const n=k.asString();assert(!bannedKeys.has(n),'PDF содержит интерактивные элементы, подписи, оглавление или вложения; нужна отдельная обработка.');
    walk(v,depth+1);
   }
   if(x.get(PDFName.of('Subtype'))?.asString?.()==='/Image'){
    const w=x.get(PDFName.of('Width'))?.asNumber?.(),h=x.get(PDFName.of('Height'))?.asNumber?.();
    assert(Number.isFinite(w)&&Number.isFinite(h)&&w>0&&h>0&&w*h<=20000000,'Слишком большое или нераспознанное изображение PDF.');
   }
  }else if(x instanceof PDFArray){for(let i=0;i<x.size();i++)walk(x.get(i),depth+1)}
 }
 for(const [,o] of doc.context.enumerateIndirectObjects())walk(o);
}
function range(text,n){
 const s=String(text||'').trim();assert(s&&s.length<=100&&/^[1-9]\d*(?:-[1-9]\d*)?(?:\s*,\s*[1-9]\d*(?:-[1-9]\d*)?)*$/.test(s),'Укажите страницы: например 1,3-4.');
 let result=[],seen=new Set();for(const x of s.split(',')){
  const [a,b]=x.trim().split('-').map(Number),last=b??a;assert(Number.isSafeInteger(a)&&Number.isSafeInteger(last)&&a<=last&&last<=n,'Страница или диапазон вне файла.');
  for(let i=a;i<=last;i++){assert(!seen.has(i)&&result.length<20,'Страницы не должны повторяться; до 20 на выходе.');seen.add(i);result.push(i-1);}
 }return result;
}
self.onmessage=async e=>{
 try{
  const {kind,files,settings}=e.data;
  assert(kind==='pdfmerge'?files.length===2&&settings?.confirmed===true:kind==='pdfsplit'||kind==='pdfrotate'?files.length===1:false,'Неверный состав PDF.');
  const docs=[];for(const f of files){
   assert(/\.pdf$/i.test(f.name)&&new TextDecoder().decode(f.bytes.subarray(0,5))==='%PDF-','Выберите корректный PDF.');
   let d;try{d=await PDFDocument.load(f.bytes,{ignoreEncryption:false,updateMetadata:false,throwOnInvalidObject:true})}catch{throw Error('Повреждённый или зашифрованный PDF не поддерживается.')}
   assert(!d.isEncrypted&&d.getPageCount()>0&&d.getPageCount()<=20,'До 20 обычных страниц в исходнике.');
   inspect(d);docs.push(d);
  }
  const rotating=kind==='pdfrotate';
  const chosen=rotating?new Set(range(settings.range,docs[0].getPageCount())):null;
  if(rotating)assert([90,180,270].includes(settings.angle),'Выберите угол 90°, 180° или 270°.');
  const plan=kind==='pdfmerge'?docs.flatMap((d,i)=>d.getPageIndices().map(p=>[i,p])):rotating?docs[0].getPageIndices().map(p=>[0,p]):range(settings.range,docs[0].getPageCount()).map(p=>[0,p]);
  assert(plan.length>0&&plan.length<=20,'Итоговый PDF: до 20 страниц.');
  let out;
  if(rotating){out=docs[0];for(const p of chosen){const page=out.getPage(p),a=page.getRotation().angle;assert(Number.isFinite(a)&&a%90===0,'Неподдерживаемый исходный угол PDF.');page.setRotation(degrees(((a+settings.angle)%360+360)%360));}}
  else {out=await PDFDocument.create();for(const [i,p] of plan){const [page]=await out.copyPages(docs[i],[p]);out.addPage(page);}}
  const bytes=await out.save({useObjectStreams:false,addDefaultPage:false,updateFieldAppearances:false});
  assert(bytes.length>0&&bytes.length<=20*1024*1024,'Итоговый PDF слишком велик.');
  const reopened=await PDFDocument.load(bytes,{ignoreEncryption:false,updateMetadata:false,throwOnInvalidObject:true});assert(reopened.getPageCount()===plan.length,'Количество страниц после повторного чтения не совпало.');inspect(reopened);
  self.postMessage({ok:true,result:{bytes,plan}},[bytes.buffer]);
 }catch(e){self.postMessage({ok:false,error:String(e?.message||e)})}
};
