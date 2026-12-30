/* PDF -> Excel tab */
(() => {
'use strict';
const $=id=>document.getElementById(id), core=window.PomPdfExcel;
let generation=0, job=null, pages=[], current=0, filename='', busy=false;
const status=s=>$('pxStatus').textContent=s;
function reset(){generation++;if(job){Promise.resolve(job.destroy()).catch(()=>{});job=null;}
  pages=[];current=0;filename='';busy=false;$('pxResult').hidden=true;$('pxTable').replaceChildren();$('pxSave').disabled=true;$('pxRun').disabled=!$('pxFile').files.length;$('pxNumbers').checked=false;$('pxAccept').checked=false;status('');}
function syncSave(){const nonempty=pages.some(p=>p.data.length);const missing=pages.some(p=>!p.data.length);$('pxConfirm').hidden=!missing;$('pxSave').disabled=busy||!nonempty||(missing&&!$('pxAccept').checked);}
function render(){
  const p=pages[current];if(!p)return;const rowCount=p.data.length, cols=p.cuts.length+1;
  $('pxPage').value=String(current);$('pxCuts').value=p.cuts.join('; ');
  $('pxPageInfo').textContent='Строк: '+rowCount+' · Столбцов: '+cols;
  $('pxWarning').textContent=!rowCount?'На странице нет извлекаемого текста. OCR не выполнен.':[
    p.rotated?'Есть повернутый текст; проверьте порядок.':'',
    p.crossing||p.collisions?'Есть фрагменты на границах столбцов или несколько фрагментов в ячейках. Сверьте результат.':'',
    'Сверьте строки и числа с оригиналом. Изображения не распознаются.'
  ].filter(Boolean).join(' ');
  const table=$('pxTable');table.replaceChildren();const head=table.createTHead().insertRow();for(let i=0;i<cols;i++){const th=document.createElement('th');th.textContent=core.col(i);head.append(th);}
  const body=table.createTBody(), size=100;let start=Number($('pxChunk').value)||0;start=Math.max(0,Math.min(start,Math.max(0,Math.floor((rowCount-1)/size)*size)));$('pxChunk').value=String(start);
  for(let i=start;i<Math.min(rowCount,start+size);i++){
    const tr=body.insertRow();p.data[i].forEach((v,j)=>{const td=tr.insertCell();let input=document.createElement('textarea');input.rows=1;input.className='pxcell';input.value=v;input.setAttribute('aria-label','Строка '+(i+1)+', столбец '+core.col(j));input.addEventListener('input',()=>{p.data[i][j]=input.value;});td.append(input);});
  }
  $('pxRowsInfo').textContent=rowCount?(start+1)+'–'+Math.min(rowCount,start+size)+' из '+rowCount:'Нет строк';
  $('pxPrev').disabled=start===0;$('pxNext').disabled=start+size>=rowCount;
  syncSave();
}
$('pxFile').addEventListener('change',reset);
$('pxRun').onclick=async()=>{
  const file=$('pxFile').files[0];reset();if(!file)return;
  const seq=generation;busy=true;$('pxRun').disabled=true;status('Читаем PDF…');
  let task;
  try{
    if(!core||!window.pdfjsLib||!window.JSZip)throw Error('Не загрузился модуль обработки PDF. Обновите страницу.');
    if(file.size>20*1024*1024)throw Error('Выберите PDF до 20 МБ');
    const data=new Uint8Array(await file.arrayBuffer());if(seq!==generation)return;
    if(!new TextDecoder().decode(data.slice(0,1024)).includes('%PDF-'))throw Error('Файл не похож на PDF');
    task=pdfjsLib.getDocument({data,isEvalSupported:false,disableFontFace:true,useSystemFonts:true,disableAutoFetch:true});
    job=task;
    task.onPassword=()=>{Promise.resolve(task.destroy()).catch(()=>{});};
    const doc=await task.promise;if(seq!==generation)return;
    if(doc.numPages>60)throw Error('Не более 60 страниц за один раз. Разделите PDF.');
    let out=[],cells=0;
    for(let i=1;i<=doc.numPages;i++){
      if(seq!==generation)return;status('Страница '+i+' из '+doc.numPages+'…');
      const page=await doc.getPage(i), viewport=page.getViewport({scale:1});
      const content=await page.getTextContent({disableCombineTextItems:true});
      const p=core.layout(content.items,viewport,pdfjsLib.Util.transform);Object.assign(p,core.grid(p));cells+=p.data.length*(p.cuts.length+1);
      if(cells>60000)throw Error('Слишком много ячеек. Разделите PDF на несколько файлов.');
      out.push(p);page.cleanup();
    }
    if(seq!==generation)return;
    pages=out;filename=file.name.replace(/\.pdf$/i,'')||'PDF';current=0;
    $('pxPage').replaceChildren(...pages.map((p,i)=>{const opt=document.createElement('option');opt.value=i;opt.textContent='Страница '+(i+1)+(p.data.length?'':' (без текста)');return opt;}));
    $('pxChunk').value='0';$('pxResult').hidden=false;busy=false;
    const missing=pages.filter(p=>!p.data.length).length;
    status(missing===pages.length?'Текст не извлечён. Вероятно, это скан или изображение. Для него нужен OCR.':('Готово: '+pages.length+' стр.'+(missing?' Без текста: '+missing+'.':'')));
    render();
  }catch(e){if(seq===generation){pages=[];status('Не удалось обработать PDF: '+(e?.name==='PasswordException'?'снимите пароль с копии PDF':(e.message||'повреждённый или защищённый файл')));}}
  finally{if(task){try{await task.destroy();}catch(e){}if(job===task)job=null;}if(seq===generation){busy=false;$('pxRun').disabled=false;syncSave();}}
};
$('pxPage').onchange=()=>{current=Number($('pxPage').value);$('pxChunk').value='0';render();};
$('pxPrev').onclick=()=>{$('pxChunk').value=String(Math.max(0,Number($('pxChunk').value)-100));render();};
$('pxNext').onclick=()=>{$('pxChunk').value=String(Number($('pxChunk').value)+100);render();};
$('pxApply').onclick=()=>{
  try{const cuts=core.parseCuts($('pxCuts').value),p=pages[current];if(!p)return;
    const newCells=pages.reduce((sum,q,i)=>sum+q.data.length*((i===current?cuts:q.cuts).length+1),0);
    if(newCells>60000)throw Error('Слишком много ячеек; уменьшите число столбцов');
    p.cuts=cuts;Object.assign(p,core.grid(p,cuts));$('pxChunk').value='0';render();status('Столбцы пересчитаны для страницы '+(current+1)+'.');
  }catch(e){status(e.message);}
};
$('pxAccept').onchange=syncSave;
$('pxSave').onclick=async()=>{
  const seq=generation;if(!pages.some(p=>p.data.length)||busy)return;
  busy=true;syncSave();try{
    const bytes=await core.workbook(JSZip,pages,$('pxNumbers').checked);if(seq!==generation)return;
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');
    a.href=url;a.download=filename.replace(/[\\/:*?"<>|]/g,'_')+'.xlsx';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);status('Excel сформирован. Проверьте лист «Проверка».');
  }catch(e){if(seq===generation)status('Не удалось сохранить Excel: '+e.message);}
  finally{if(seq===generation){busy=false;syncSave();}}
};
})();
