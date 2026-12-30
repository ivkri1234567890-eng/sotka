/* PDF -> Excel tab */
(() => {
'use strict';
const $=id=>document.getElementById(id), core=window.PomPdfExcel, ocr=window.PomPdfOcr;
let generation=0, job=null, pages=[], current=0, filename='', busy=false, ocrSession=null, renderTask=null;
const status=s=>$('pxStatus').textContent=s;
function reset(){generation++;if(ocrSession){ocrSession.cancel();ocrSession=null;}if(renderTask){renderTask.cancel();renderTask=null;}if(job){Promise.resolve(job.destroy()).catch(()=>{});job=null;}
  pages=[];current=0;filename='';busy=false;$('pxResult').hidden=true;$('pxTable').replaceChildren();$('pxSave').disabled=true;$('pxRun').disabled=!$('pxFile').files.length;$('pxNumbers').checked=false;$('pxAccept').checked=false;$('pxReviewed').checked=false;$('pxHybridAccept').checked=false;$('pxHybrid').hidden=true;$('pxCancel').hidden=true;$('pxImage').removeAttribute('src');$('pxImageBox').hidden=true;status('');}
// Inspect image painting operators rather than assume any text makes a page complete.
async function imageCheck(page){
  try{
    const imageOps=new Set(Object.entries(pdfjsLib.OPS||{}).filter(([name])=>/^paint(?:Image|InlineImage|Jpeg|SolidColorImageMask)/.test(name)).map(([,id])=>id));
    if(!imageOps.size)return 'unknown';
    const list=await page.getOperatorList();
    return list.fnArray.some(op=>imageOps.has(op))?'raster':null;
  }catch(e){return 'unknown';}
}
function syncSave(){const nonempty=pages.some(p=>p.data.length);const missing=pages.some(p=>!p.data.length),hasOcr=pages.some(p=>p.ocr);const flagged=pages.map((p,i)=>p.imageCheck?i+1:null).filter(Boolean);$('pxConfirm').hidden=!missing;$('pxReviewBox').hidden=!hasOcr;$('pxHybrid').hidden=!flagged.length;$('pxHybridPages').textContent=flagged.join(', ');$('pxHybridOCR').disabled=busy;$('pxSave').disabled=busy||!nonempty||(missing&&!$('pxAccept').checked)||(hasOcr&&!$('pxReviewed').checked)||(flagged.length>0&&!$('pxHybridAccept').checked);}
function render(){
  const p=pages[current];if(!p)return;const rowCount=p.data.length, cols=p.cuts.length+1;
  $('pxPage').value=String(current);$('pxCuts').value=p.cuts.join('; ');
  $('pxPageInfo').textContent='Строк: '+rowCount+' · Столбцов: '+cols;
  $('pxImageBox').hidden=!p.thumb;$('pxImageBox').open=false;if(p.thumb)$('pxImage').src=p.thumb;else $('pxImage').removeAttribute('src');
  $('pxWarning').textContent=!rowCount?(p.ocr?'OCR не нашёл текста. Попробуйте более чёткий скан.':'На странице нет извлекаемого текста. OCR не выполнен.'):[
    p.ocr?'OCR: '+p.total+' слов, низкая уверенность у '+p.low+'. Это не гарантия точности.':'',
    p.imageCheck?'Возможен пропуск таблицы в изображении: извлечён только текстовый слой. Проверьте оригинал или повторите с OCR.':'',
    p.rotated?'Есть повернутый текст; проверьте порядок.':'',
    p.crossing||p.collisions?'Есть фрагменты на границах столбцов или несколько фрагментов в ячейках. Сверьте результат.':'',
    p.ocr?'Сверьте цифры и артикулы с исходным изображением.':'Сверьте строки и числа с оригиналом. Для встроенных изображений выберите OCR всех страниц.'
  ].filter(Boolean).join(' ');
  const table=$('pxTable');table.replaceChildren();const head=table.createTHead().insertRow();for(let i=0;i<cols;i++){const th=document.createElement('th');th.textContent=core.col(i);head.append(th);}
  const body=table.createTBody(), size=100;let start=Number($('pxChunk').value)||0;start=Math.max(0,Math.min(start,Math.max(0,Math.floor((rowCount-1)/size)*size)));$('pxChunk').value=String(start);
  for(let i=start;i<Math.min(rowCount,start+size);i++){
    const tr=body.insertRow();p.data[i].forEach((v,j)=>{const td=tr.insertCell();let input=document.createElement('textarea');input.rows=1;input.className='pxcell';if(p.ocr&&p.lowCells?.[i]?.[j]){input.classList.add('pxlow');input.title='Низкая уверенность OCR, проверьте ячейку';}input.value=v;input.setAttribute('aria-label','Строка '+(i+1)+', столбец '+core.col(j));input.addEventListener('input',()=>{if(p.data[i][j]!==input.value)p.edited=true;p.data[i][j]=input.value;if(p.ocr){if(p.lowCells?.[i])p.lowCells[i][j]=false;input.classList.remove('pxlow');input.removeAttribute('title');$('pxReviewed').checked=false;syncSave();}});td.append(input);});
  }
  $('pxRowsInfo').textContent=rowCount?(start+1)+'–'+Math.min(rowCount,start+size)+' из '+rowCount:'Нет строк';
  $('pxPrev').disabled=start===0;$('pxNext').disabled=start+size>=rowCount;
  syncSave();
}
$('pxFile').addEventListener('change',reset);$('pxMode').addEventListener('change',reset);$('pxLang').addEventListener('change',reset);
$('pxCancel').onclick=()=>{reset();status('Обработка отменена. Исходный файл не изменён.');};
$('pxRun').onclick=async()=>{
  const file=$('pxFile').files[0],mode=$('pxMode').value,language=$('pxLang').value;reset();if(!file)return;
  const seq=generation;busy=true;$('pxRun').disabled=true;$('pxCancel').hidden=false;status('Читаем файл…');
  let task,localOcr=null,nOcr=0;const out=[];let cells=0;
  const assertCurrent=()=>{if(seq!==generation)throw Error('Отменено');};
  function append(p){Object.assign(p,core.grid(p));cells+=p.data.length*(p.cuts.length+1);if(cells>60000)throw Error('Слишком много ячеек. Разделите PDF на несколько файлов.');out.push(p);}
  async function recognize(canvas,number){
    assertCurrent();
    try{
      if(++nOcr>10)throw Error('Не более 10 страниц OCR за один раз. Разделите PDF или выберите только текст.');
      status('OCR: страница '+number+'. Подготовка модели…');
      if(!localOcr){
        localOcr=ocr.session(language,m=>{if(seq!==generation)return;const pct=Number.isFinite(m.progress)?' '+Math.round(m.progress*100)+'%':'';status('OCR: страница '+(out.length+1)+(m.status==='recognizing text'?' · распознавание'+pct:' · загрузка/подготовка'+pct));});
        ocrSession=localOcr;
      }
      const words=await localOcr.recognize(canvas);assertCurrent();
      const p=core.layout(words.items,words.viewport,words.transform);
      Object.assign(p,{ocr:true,total:words.total,low:words.low,confidence:words.confidence,thumb:ocr.thumb(canvas)});
      return p;
    }finally{canvas.width=canvas.height=1;}
  }
  try{
    if(!core||!ocr||!window.pdfjsLib||!window.JSZip)throw Error('Не загрузился модуль обработки. Обновите страницу.');
    if(file.size>20*1024*1024)throw Error('Выберите файл до 20 МБ');
    const data=new Uint8Array(await file.arrayBuffer());assertCurrent();const kind=ocr.kind(data);
    if(!kind)throw Error('Неподдерживаемый файл. Выберите PDF, JPG, PNG или WebP.');
    if(kind==='pdf'){
      task=pdfjsLib.getDocument({data,isEvalSupported:false,disableFontFace:true,useSystemFonts:true,disableAutoFetch:true});
      job=task;task.onPassword=()=>{Promise.resolve(task.destroy()).catch(()=>{});};
      const doc=await task.promise;assertCurrent();
      if(doc.numPages>60)throw Error('Не более 60 страниц за один раз. Разделите PDF.');
      if(mode==='ocr'&&doc.numPages>10)throw Error('Не более 10 страниц OCR за один раз. Разделите PDF.');
      for(let i=1;i<=doc.numPages;i++){
        assertCurrent();status('Страница '+i+' из '+doc.numPages+'…');
        const page=await doc.getPage(i);assertCurrent();let p;
        try{
          if(mode!=='ocr'){
            const viewport=page.getViewport({scale:1}),content=await page.getTextContent({disableCombineTextItems:true});assertCurrent();
            p=core.layout(content.items,viewport,pdfjsLib.Util.transform);
            if(p.tokenCount){p.imageCheck=await imageCheck(page);assertCurrent();}
          }
          if(mode==='ocr'||(mode==='auto'&&!p.tokenCount)){
            if(nOcr>=10)throw Error('В этом PDF более 10 страниц для OCR. Разделите PDF.');
            const canvas=await ocr.pdfCanvas(page,t=>{renderTask=t;});renderTask=null;assertCurrent();p=await recognize(canvas,i);
          }
          append(p);
        }finally{page.cleanup();}
      }
    }else{
      if(mode==='text')throw Error('Для фото выберите Авто или OCR всех страниц');
      const canvas=await ocr.imageCanvas(file);assertCurrent();append(await recognize(canvas,1));
    }
    assertCurrent();pages=out;filename=file.name.replace(/\.(pdf|png|jpe?g|webp)$/i,'')||'Таблица';current=0;
    $('pxPage').replaceChildren(...pages.map((p,i)=>{const opt=document.createElement('option');opt.value=i;opt.textContent='Страница '+(i+1)+(p.ocr?' · OCR':p.imageCheck?' · проверьте изображения':'')+(p.data.length?'':' (без текста)');return opt;}));
    $('pxChunk').value='0';$('pxResult').hidden=false;busy=false;
    const missing=pages.filter(p=>!p.data.length).length;
    status(missing===pages.length?(mode==='text'?'Текст не извлечён. Выберите «Авто» или «OCR всех страниц».':'Текст не распознан. Попробуйте более чёткое изображение.'):'Готово: '+pages.length+' стр., OCR: '+nOcr+(missing?'. Без текста: '+missing+'.':'')+(pages.some(p=>p.imageCheck)?'. Возможен пропуск изображений — требуется сверка.':''));
    render();
  }catch(e){if(seq===generation){pages=[];$('pxResult').hidden=true;status('Не удалось обработать файл: '+(e?.name==='PasswordException'?'снимите пароль с копии PDF':(e.message||'повреждённый или защищённый файл')));}}
  finally{
    if(localOcr){localOcr.cancel();if(ocrSession===localOcr)ocrSession=null;}
    if(task){try{await task.destroy();}catch(e){}if(job===task)job=null;}
    if(seq===generation){busy=false;renderTask=null;$('pxRun').disabled=false;$('pxCancel').hidden=true;syncSave();}
  }
};
$('pxPage').onchange=()=>{current=Number($('pxPage').value);$('pxChunk').value='0';render();};
$('pxPrev').onclick=()=>{$('pxChunk').value=String(Math.max(0,Number($('pxChunk').value)-100));render();};
$('pxNext').onclick=()=>{$('pxChunk').value=String(Number($('pxChunk').value)+100);render();};
$('pxApply').onclick=()=>{
  try{const cuts=core.parseCuts($('pxCuts').value),p=pages[current];if(!p)return;
    if(cuts.length===p.cuts.length&&cuts.every((v,i)=>v===p.cuts[i])){status('Границы столбцов не изменились. Ручные правки сохранены.');return;}
    const newCells=pages.reduce((sum,q,i)=>sum+q.data.length*((i===current?cuts:q.cuts).length+1),0);
    if(newCells>60000)throw Error('Слишком много ячеек; уменьшите число столбцов');
    if(p.edited&&!window.confirm('При пересчёте столбцов ручные правки этой страницы будут сброшены. Продолжить?')){$('pxCuts').value=p.cuts.join('; ');status('Пересчёт отменён. Ручные правки сохранены.');return;}
    const grid=core.grid(p,cuts);p.cuts=cuts;Object.assign(p,grid);p.edited=false;if(p.ocr)$('pxReviewed').checked=false;$('pxChunk').value='0';render();status('Столбцы пересчитаны для страницы '+(current+1)+'.');
  }catch(e){status(e.message);}
};
$('pxAccept').onchange=syncSave;$('pxReviewed').onchange=syncSave;$('pxHybridAccept').onchange=syncSave;
$('pxHybridOCR').onclick=()=>{if(busy||!$('pxFile').files.length)return;if(pages.some(p=>p.edited)&&!window.confirm('Повторное OCR сбросит ручные правки всех страниц. Продолжить?')){status('Повторное OCR отменено. Ручные правки сохранены.');return;}$('pxMode').value='ocr';$('pxRun').click();};
$('pxSave').onclick=async()=>{
  const seq=generation;if(!pages.some(p=>p.data.length)||busy||$('pxSave').disabled)return;
  busy=true;syncSave();try{
    const bytes=await core.workbook(JSZip,pages,$('pxNumbers').checked);if(seq!==generation)return;
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');
    a.href=url;a.download=filename.replace(/[\\/:*?"<>|]/g,'_')+'.xlsx';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);status('Excel сформирован. Проверьте лист «Проверка».');
  }catch(e){if(seq===generation)status('Не удалось сохранить Excel: '+e.message);}
  finally{if(seq===generation){busy=false;syncSave();}}
};
})();
