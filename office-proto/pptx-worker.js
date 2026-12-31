/* QA: pinned MIT PptxGenJS, local only. One editable data table per slide. */
'use strict';
importScripts('/vendor/jszip.js','/vendor/xlsx.js','/core.js','/vendor/pptxgen.js');
self.onmessage=async e=>{
 try{
  const {kind,files}=e.data;
  if(kind!=='pptx')throw Error('Неверная операция.');
  const plan=OfficeQA.pptTable(files),P=globalThis.PptxGenJS||globalThis.pptxgen;
  if(typeof P!=='function')throw Error('Модуль PowerPoint недоступен.');
  const ppt=new P();ppt.layout='LAYOUT_WIDE';ppt.author='Рабочий офис QA';ppt.subject='Таблица из Excel';ppt.title='Данные';ppt.lang='ru-RU';
  for(const [i,p] of plan.entries()){
   const slide=ppt.addSlide();
   slide.background={color:'F4F7FA'};
   slide.addText('Данные · '+(i+1)+' / '+plan.length,{x:.65,y:.35,w:12,h:.7,fontSize:30,fontFace:'Arial',bold:true,color:'17324D',margin:0});
   const rows=p.rows.map((r,ri)=>r.map(v=>({text:v,options:{bold:ri===0,color:ri===0?'FFFFFF':'172B40',fill:{color:ri===0?'1B536B':ri%2?'FFFFFF':'E8F0F4'}}})));
   slide.addTable(rows,{x:.65,y:1.35,w:12,colW:Array(rows[0].length).fill(12/rows[0].length),rowH:.68,autoPage:false,fontFace:'Arial',fontSize:15,margin:[4,5,4,5],valign:'mid',border:{type:'solid',pt:.6,color:'BCCED8'}});
   slide.addText('Строки '+(i*6+1)+'–'+(i*6+p.rows.length-1)+' · Исходные данные без расчётов',{x:.65,y:6.8,w:12,h:.35,fontFace:'Arial',fontSize:12,margin:0,color:'486477'});
  }
  const bytes=new Uint8Array(await ppt.write({outputType:'uint8array',compression:true}));
  self.postMessage({ok:true,result:{bytes,plan}},[bytes.buffer]);
 }catch(e){self.postMessage({ok:false,error:e?.message||String(e)})}
};
