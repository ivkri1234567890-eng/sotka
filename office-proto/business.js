(()=>{'use strict';
const $=id=>document.getElementById(id),Q=OfficeQA,fields=new Map();
let type='contract',seq=0,controller=null,result=null,wordTargets=[];
const msg=s=>$('businessStatus').textContent=s;
function clearResult(){seq++;controller?.abort(Error('Ввод изменён.'));controller=null;result=null;$('businessPDFStatus').textContent='';$('businessReview').hidden=true;$('businessReviewed').checked=false;$('businessDownload').disabled=true;$('businessPreview').replaceChildren();controls();}
function guidedMode(){return $('businessMode').value==='excelguide';}
function mappedMode(){return ['wordcells','pdfcells','excelguide'].includes($('businessMode').value);}
function mappingReady(){return wordTargets.length>0&&$('wordMappingConfirmed').checked&&(!['pdfcells','excelguide'].includes($('businessMode').value)||($('businessMappings').children.length===wordTargets.length&&[...$('businessMappings').querySelectorAll('[data-map-key]')].every(x=>x.value)));}
function controls(){
 $('businessRead').disabled=!!controller||!$('sellerCard').files[0]||!$('buyerCard').files[0];
 $('businessBuild').disabled=!!controller||!$('businessTemplate').files[0]||(mappedMode()&&!mappingReady());
 $('inspectWord').disabled=!!controller||!$('businessTemplate').files[0];
 $('businessCancel').hidden=!controller;
 $('businessDownload').disabled=!result||!$('businessReviewed').checked;
 $('businessPDF').disabled=!!controller||!result||result.ext==='pdf'||!$('businessReviewed').checked;
}
function addField(parent,key,label){
 const el=document.createElement('label');el.textContent=label;
 const i=document.createElement('input');i.autocomplete='off';i.maxLength=1000;i.dataset.businessField=key;i.placeholder='{{'+key+'}}';
 i.addEventListener('input',()=>{clearResult();msg('Данные изменены. Подготовьте результат заново.');});el.append(i);parent.append(el);fields.set(key,i);
}
for(const side of ['seller','buyer'])for(const [k,label] of Object.entries(Q.businessFields))addField($(side+'Fields'),side+'.'+k,label);
for(const [k,label] of Object.entries(Q.businessManual))addField($('manualFields'),k,label+' (если нужен в шаблоне)');
let calculated=null,applied=null,appliedItems=false;
function invoiceInvalidate(){
 if(applied){for(const key of ['net','vat','total'])if(fields.get(key).value===applied[key])fields.get(key).value='';applied=null;}
 appliedItems=false;calculated=null;$('invoiceIncludeItems').checked=false;$('invoiceCheck').hidden=true;$('invoiceConfirmed').checked=false;$('invoiceApply').disabled=true;
 $('invoicePreview').replaceChildren();$('invoiceTotals').textContent='';$('invoiceCalcStatus').textContent='Расчёт не подтверждён.';
 clearResult();
}
function addInvoiceRow(){
 if($('invoiceRows').children.length>=20)return;
 const row=document.createElement('div');row.className='business-fields';
 for(const [key,label,hint] of [['name','Товар / услуга','Название'],['qty','Количество','1,5'],['price','Цена без НДС за единицу','100,00'],['rate','Ставка НДС, %','Укажите сами']]){
  const l=document.createElement('label');l.textContent=label;
  const i=document.createElement('input');i.dataset.invoice=key;i.placeholder=hint;i.maxLength=key==='name'?200:16;i.autocomplete='off';if(key!=='name')i.inputMode='decimal';
  i.addEventListener('input',invoiceInvalidate);l.append(i);row.append(l);
 }
 const del=document.createElement('button');del.type='button';del.className='secondary';del.textContent='Убрать позицию';del.onclick=()=>{if($('invoiceRows').children.length>1){row.remove();invoiceInvalidate();}};
 row.append(del);$('invoiceRows').append(row);invoiceInvalidate();
}
function resetInvoice(){invoiceInvalidate();$('invoiceRows').replaceChildren();addInvoiceRow();}
$('invoiceAdd').onclick=addInvoiceRow;
$('invoiceClear').onclick=resetInvoice;
$('invoiceCompute').onclick=()=>{
 invoiceInvalidate();
 try{
  calculated=Q.invoiceCalculate([...$('invoiceRows').children].map(row=>Object.fromEntries([...row.querySelectorAll('[data-invoice]')].map(i=>[i.dataset.invoice,i.value.trim()]))));
  for(const l of calculated.lines){const li=document.createElement('li');li.textContent=l.name+' · Без НДС '+l.net+' · НДС '+l.vat+' · Итого '+l.total;$('invoicePreview').append(li);}
  $('invoiceTotals').textContent='Без НДС: '+calculated.net+' · НДС: '+calculated.vat+' · К оплате: '+calculated.total;
  $('invoiceCheck').hidden=false;$('invoiceCalcStatus').textContent='Сверьте рассчитанные суммы.';
 }catch(e){$('invoiceCalcStatus').textContent='Расчёт не выполнен: '+e.message;}
};
$('invoiceConfirmed').onchange=()=>{$('invoiceApply').disabled=!calculated||!$('invoiceConfirmed').checked;};
$('invoiceIncludeItems').onchange=()=>{
 if(applied){for(const key of ['net','vat','total'])if(fields.get(key).value===applied[key])fields.get(key).value='';applied=null;}
 appliedItems=false;$('invoiceConfirmed').checked=false;$('invoiceApply').disabled=true;clearResult();
};
$('invoiceApply').onclick=()=>{
 if(!calculated||!$('invoiceConfirmed').checked||type!=='invoice')return;
 applied=calculated;appliedItems=$('invoiceIncludeItems').checked;for(const k of ['net','vat','total'])fields.get(k).value=applied[k];
 clearResult();$('invoiceCalcStatus').textContent=appliedItems?'Итоги и позиции подтверждены. Выберите XLSX с нужными маркерами.':'Итоги перенесены. Заполните шаблон и проверьте подстановки.';
};
function addMapping(preset=null,quiet=false){
 if($('businessMappings').children.length>=20)return;
 const row=document.createElement('div');row.className='business-fields';
 const l=document.createElement('label');l.textContent=preset?(guidedMode()?'Подсказка XLSX · ':'Поле PDF · ')+preset.context:$('businessMode').value==='wordcells'?'Адрес поля Word':'Адрес пустой ячейки';
 const addr=document.createElement('input');addr.placeholder=$('businessMode').value==='wordcells'?'T1:R2:C2 или P3':'B4';addr.maxLength=20;addr.dataset.mapAddr='';if(preset){addr.value=preset.addr;addr.readOnly=true;addr.placeholder='';}l.append(addr);
 const k=document.createElement('label');k.textContent='Какое поле вставить';
 const select=document.createElement('select');select.dataset.mapKey='';if(preset){const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Выберите реквизит';select.append(placeholder);}
 for(const [key,i] of fields){const opt=document.createElement('option');opt.value=key;opt.textContent=(key.startsWith('seller.')?'Продавец · ':key.startsWith('buyer.')?'Покупатель · ':'')+i.parentElement.firstChild.textContent;select.append(opt);}
 if(preset&&guidedMode()){select.value=preset.key;select.disabled=true;}
 k.append(select);const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Убрать ячейку';remove.onclick=()=>{row.remove();$('wordMappingConfirmed').checked=false;clearResult();};
 for(const el of [addr,select])el.addEventListener('input',()=>{ $('wordMappingConfirmed').checked=false;clearResult();});
 if(preset)row.append(l,k);else row.append(l,k,remove);$('businessMappings').append(row);$('wordMappingConfirmed').checked=false;if(!quiet)clearResult();
}
function resetWordMapping(){wordTargets=[];$('wordMappingList').replaceChildren();$('wordMappingConfirmed').checked=false;$('wordMappingStatus').textContent='';}
$('businessMode').onchange=()=>{
 clearResult();resetWordMapping();const mode=$('businessMode').value;
 $('businessMappings').replaceChildren();$('businessMapping').hidden=mode==='markers';$('wordMappingInfo').hidden=!mappedMode();$('excelMappingInfo').hidden=mode!=='cells';$('wordMappingHelp').hidden=mode!=='wordcells';$('pdfMappingHelp').hidden=mode!=='pdfcells';$('excelGuideHelp').hidden=mode!=='excelguide';$('inspectWord').textContent=mode==='excelguide'?'Найти подписанные ячейки Excel':mode==='pdfcells'?'Показать поля PDF':'Показать поля Word';$('businessAddMapping').hidden=['pdfcells','excelguide'].includes(mode);
 if(!['markers','pdfcells','excelguide'].includes(mode))addMapping();controls();
};
$('wordMappingConfirmed').onchange=()=>{clearResult();};
$('inspectWord').onclick=async()=>{
 if(controller||!$('businessTemplate').files[0]||!mappedMode())return;
 const pdfMode=$('businessMode').value==='pdfcells',guide=guidedMode();clearResult();resetWordMapping();if(pdfMode||guide)$('businessMappings').replaceChildren();const c=new AbortController(),run=seq;controller=c;controls();$('wordMappingStatus').textContent=guide?'Ищу однозначные подписи Excel…':pdfMode?'Проверяю PDF-форму…':'Проверяю таблицы…';
 try{
  const list=await (guide?Q.inspectExcelGuide:pdfMode?globalThis.inspectBusinessPdf:Q.inspectWordCells)($('businessTemplate').files[0],c.signal);if(run!==seq||c.signal.aborted)return;
  wordTargets=list;
  if(pdfMode||guide)for(const t of list)addMapping(t,true);
  for(const t of list){const li=document.createElement('li');li.textContent=t.addr+' — '+t.context;$('wordMappingList').append(li);}
  $('wordMappingStatus').textContent=list.length?'Найдено подходящих полей: '+list.length+'.':'Нет подходящих незаполненных полей.';
 }catch(e){if(run===seq)$('wordMappingStatus').textContent='Шаблон не принят: '+e.message;}
 finally{if(run===seq){controller=null;controls();}}
};
$('businessAddMapping').onclick=()=>addMapping();
function choose(kind){
 if(kind!==type){resetInvoice();$('invoiceCalc').hidden=kind!=='invoice';}clearResult();type=kind;$('businessTitle').textContent=kind==='invoice'?'Счёт на оплату':'Заполнение договора';
 $('businessType').value=kind;msg('Загрузите карточки и шаблон. Реквизиты можно исправить вручную.');
}
document.querySelectorAll('[data-business]').forEach(a=>a.addEventListener('click',()=>choose(a.dataset.business)));
$('businessType').addEventListener('change',()=>choose($('businessType').value));
for(const side of ['seller','buyer'])$(side+'Card').addEventListener('change',()=>{
 clearResult();for(const [k,i] of fields)if(k.startsWith(side+'.'))i.value='';
 $(side+'Notice').textContent='';msg('Карточка изменена. Распознайте реквизиты заново.');
});
$('businessTemplate').addEventListener('change',()=>{clearResult();resetWordMapping();$('businessMappings').replaceChildren();if(!['markers','pdfcells','excelguide'].includes($('businessMode').value))addMapping();controls();msg('Шаблон выбран. Сверьте реквизиты и подготовьте документ.');});
$('businessRead').onclick=async()=>{
 if(controller||!$('sellerCard').files[0]||!$('buyerCard').files[0])return;
 clearResult();const c=new AbortController();controller=c;const run=seq;controls();msg('Читаю карточки…');
 try{
  const parsed=[];
  for(const side of ['seller','buyer'])parsed.push([side,await Q.businessRead($(side+'Card').files[0],c.signal)]);
  if(run!==seq||c.signal.aborted)return;
  for(const [side,p] of parsed){
   for(const k of Object.keys(Q.businessFields))fields.get(side+'.'+k).value=p.fields[k]??'';
   $(side+'Notice').textContent=p.notices.join(' ');
  }
  msg('Реквизиты предложены. Сверьте их с оригиналом; пустые поля заполните вручную.');
 }catch(e){if(run===seq)msg('Не удалось прочитать карточки: '+e.message);}
 finally{if(run===seq){controller=null;controls();}}
};
$('businessBuild').onclick=async()=>{
 if(controller||!$('businessTemplate').files[0]||(mappedMode()&&!mappingReady()))return;
 clearResult();const c=new AbortController();controller=c;const run=seq;controls();msg('Проверяю шаблон и заполняю маркеры…');
 try{
  if(applied&&['net','vat','total'].some(k=>fields.get(k).value!==applied[k]))throw Error('Итоги изменены вручную после расчёта. Сбросьте расчёт или перенесите итоги заново.');
  const values=Object.fromEntries([...fields].map(([k,i])=>[k,i.value.trim()]));
  const assignments=$('businessMode').value!=='markers'?[...$('businessMappings').children].map(row=>({addr:row.querySelector('[data-map-addr]').value.trim().toUpperCase(),key:row.querySelector('[data-map-key]').value})):null;
  if($('businessMode').value==='wordcells'&&(!/\.docx$/i.test($('businessTemplate').files[0].name)||!assignments.every(a=>wordTargets.some(t=>t.addr===a.addr))))throw Error('Выбирайте только показанные адреса Word.');
  const mode=$('businessMode').value,isPdf=/\.pdf$/i.test($('businessTemplate').files[0].name);
  if((mode==='pdfcells'&&!isPdf)||(isPdf&&!['markers','pdfcells'].includes(mode)))throw Error('Для PDF выберите режим PDF или точные имена полей.');
  const r=await Q.businessPrepare($('businessTemplate').files[0],values,c.signal,assignments,appliedItems?applied:null,guidedMode());
  if(run!==seq||c.signal.aborted)return;
  result=r;const list=$('businessPreview');
  for(const e of r.edits){const li=document.createElement('li');li.textContent=e.location+' · {{'+e.token+'}} → '+e.value;list.append(li);}
  $('businessReview').hidden=false;msg('Заполнено полей: '+r.edits.length+'. Скачивание после проверки всех подстановок.');
 }catch(e){if(run===seq)msg('Документ не создан: '+e.message);}
 finally{if(run===seq){controller=null;controls();}}
};
$('businessCancel').onclick=()=>{clearResult();msg('Обработка отменена. Файлы не изменены.');};
$('businessReviewed').onchange=controls;
$('businessDownload').onclick=async()=>{
 const r=result,run=seq;if(!r||!$('businessReviewed').checked)return;
 if(await Q.hash(r.bytes)!==r.outputHash||run!==seq||r!==result||!$('businessReviewed').checked)return;
 const url=URL.createObjectURL(new Blob([r.bytes],{type:r.mime})),a=document.createElement('a');a.href=url;a.download=(type==='invoice'?'Счёт на оплату':'Договор')+'.'+r.ext;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
};
$('businessPDF').onclick=async()=>{
 const r=result,run=seq;if(controller||!r||r.ext==='pdf'||!$('businessReviewed').checked)return;
 const c=new AbortController();controller=c;controls();$('businessPDFStatus').textContent='Создаю и сверяю текстовую PDF-копию…';
 try{
  const p=await businessPdf(r,c.signal);
  if(await Q.hash(p.bytes)!==p.outputHash||run!==seq||r!==result||!$('businessReviewed').checked||c.signal.aborted)return;
  const url=URL.createObjectURL(new Blob([p.bytes],{type:'application/pdf'})),a=document.createElement('a');a.href=url;a.download=(type==='invoice'?'Счёт на оплату':'Договор')+' — текстовая копия.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  $('businessPDFStatus').textContent='Текст сверён, страниц: '+p.pages+'. Проверьте PDF визуально.';
 }catch(e){if(run===seq)$('businessPDFStatus').textContent='PDF не создан: '+e.message;}
 finally{if(run===seq){controller=null;controls();}}
};
$('businessReset').onclick=()=>{
 resetInvoice();clearResult();resetWordMapping();$('businessMode').value='markers';$('businessMapping').hidden=true;$('businessMappings').replaceChildren();for(const id of ['sellerCard','buyerCard','businessTemplate'])$(id).value='';
 for(const i of fields.values())i.value='';$('sellerNotice').textContent='';$('buyerNotice').textContent='';controls();msg('Начните новую операцию.');
};
addInvoiceRow();controls();
})();
