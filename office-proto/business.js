(()=>{'use strict';
const $=id=>document.getElementById(id),Q=OfficeQA,fields=new Map();
let type='contract',seq=0,controller=null,result=null;
const msg=s=>$('businessStatus').textContent=s;
function clearResult(){seq++;controller?.abort(Error('Ввод изменён.'));controller=null;result=null;$('businessPDFStatus').textContent='';$('businessReview').hidden=true;$('businessReviewed').checked=false;$('businessDownload').disabled=true;$('businessPreview').replaceChildren();controls();}
function controls(){
 $('businessRead').disabled=!!controller||!$('sellerCard').files[0]||!$('buyerCard').files[0];
 $('businessBuild').disabled=!!controller||!$('businessTemplate').files[0];
 $('businessCancel').hidden=!controller;
 $('businessDownload').disabled=!result||!$('businessReviewed').checked;
 $('businessPDF').disabled=!!controller||!result||!$('businessReviewed').checked;
}
function addField(parent,key,label){
 const el=document.createElement('label');el.textContent=label;
 const i=document.createElement('input');i.autocomplete='off';i.maxLength=1000;i.dataset.businessField=key;i.placeholder='{{'+key+'}}';
 i.addEventListener('input',()=>{clearResult();msg('Данные изменены. Подготовьте результат заново.');});el.append(i);parent.append(el);fields.set(key,i);
}
for(const side of ['seller','buyer'])for(const [k,label] of Object.entries(Q.businessFields))addField($(side+'Fields'),side+'.'+k,label);
for(const [k,label] of Object.entries(Q.businessManual))addField($('manualFields'),k,label+' (если нужен в шаблоне)');
function addMapping(){
 if($('businessMappings').children.length>=20)return;
 const row=document.createElement('div');row.className='business-fields';
 const l=document.createElement('label');l.textContent='Адрес пустой ячейки';
 const addr=document.createElement('input');addr.placeholder='B4';addr.maxLength=10;addr.dataset.mapAddr='';l.append(addr);
 const k=document.createElement('label');k.textContent='Какое поле вставить';
 const select=document.createElement('select');select.dataset.mapKey='';
 for(const [key,i] of fields){const opt=document.createElement('option');opt.value=key;opt.textContent=(key.startsWith('seller.')?'Продавец · ':key.startsWith('buyer.')?'Покупатель · ':'')+i.parentElement.firstChild.textContent;select.append(opt);}
 k.append(select);const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Убрать ячейку';remove.onclick=()=>{row.remove();clearResult();};
 for(const el of [addr,select])el.addEventListener('input',()=>clearResult());
 row.append(l,k,remove);$('businessMappings').append(row);clearResult();
}
$('businessMode').onchange=()=>{clearResult();$('businessMapping').hidden=$('businessMode').value!=='cells';if(!$('businessMapping').hidden&&!$('businessMappings').children.length)addMapping();};
$('businessAddMapping').onclick=addMapping;
function choose(kind){
 clearResult();type=kind;$('businessTitle').textContent=kind==='invoice'?'Счёт на оплату':'Заполнение договора';
 $('businessType').value=kind;msg('Загрузите карточки и шаблон. Реквизиты можно исправить вручную.');
}
document.querySelectorAll('[data-business]').forEach(a=>a.addEventListener('click',()=>choose(a.dataset.business)));
$('businessType').addEventListener('change',()=>choose($('businessType').value));
for(const side of ['seller','buyer'])$(side+'Card').addEventListener('change',()=>{
 clearResult();for(const [k,i] of fields)if(k.startsWith(side+'.'))i.value='';
 $(side+'Notice').textContent='';msg('Карточка изменена. Распознайте реквизиты заново.');
});
$('businessTemplate').addEventListener('change',()=>{clearResult();$('businessMappings').replaceChildren();if($('businessMode').value==='cells')addMapping();msg('Шаблон выбран. Сверьте реквизиты и подготовьте документ.');});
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
 if(controller||!$('businessTemplate').files[0])return;
 clearResult();const c=new AbortController();controller=c;const run=seq;controls();msg('Проверяю шаблон и заполняю маркеры…');
 try{
  const values=Object.fromEntries([...fields].map(([k,i])=>[k,i.value.trim()]));
  const assignments=$('businessMode').value==='cells'?[...$('businessMappings').children].map(row=>({addr:row.querySelector('[data-map-addr]').value.trim().toUpperCase(),key:row.querySelector('[data-map-key]').value})):null;
  const r=await Q.businessPrepare($('businessTemplate').files[0],values,c.signal,assignments);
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
 const r=result,run=seq;if(controller||!r||!$('businessReviewed').checked)return;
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
 clearResult();$('businessMode').value='markers';$('businessMapping').hidden=true;$('businessMappings').replaceChildren();for(const id of ['sellerCard','buyerCard','businessTemplate'])$(id).value='';
 for(const i of fields.values())i.value='';$('sellerNotice').textContent='';$('buyerNotice').textContent='';controls();msg('Начните новую операцию.');
};
controls();
})();
