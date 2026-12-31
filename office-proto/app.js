(()=>{'use strict';
const $=id=>document.getElementById(id),ops={
 word:{price:299,scope:'Word: готовый DOCX, один раздел. Базовый профиль полей и шрифтов. Не пишем или переписываем текст, не обещаем принятие журналом. Сначала проверяем сохранность.'},
 merge:{price:299,scope:'Excel: сложить строки одинаковых по смыслу таблиц XLSX/UTF-8 CSV в один свод. Заголовок — первая строка данных, порядок колонок может отличаться. Все листы одинаковой структуры; формулы и неоднозначные заголовки блокируются.'},
 reconcile:{price:299,scope:'Сверка двух файлов по одному уникальному ключу. Первый — старый, второй — новый. Разные порядки строк и столбцов допустимы; повторяющиеся/пустые ключи блокируются.'},
 pdf:{price:0,scope:'PDF → Excel: только однозначные таблицы с текстовым слоем (до 10 страниц). Изображения и OCR пока не входят в этот тест. Сверьте полный предпросмотр.'}};
let kind='word',rev=0,result=null,receipt=null,working=false,order=null;
const status=(s,err=false)=>{$('status').textContent=s;$('status').className=err?'error':''};
function settings(){return kind==='word'?{profile:$('profile').value}:kind==='reconcile'?{key:$('key').value.trim()}:{mode:'strict'}}
async function post(route,body){let r=await fetch('/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});let j=await r.json();if(!r.ok)throw Error(j.error||'Ошибка QA сервера');return j}
function discard(){if(order){post('cancel',{id:order.id,secret:order.secret}).catch(()=>{})}order=null;result=null;receipt=null;rev++;working=false;$('reviewPanel').hidden=true;$('resultPanel').hidden=true;$('reviewed').checked=false;$('pay').disabled=true;$('download').disabled=true;$('reportDownload').disabled=true;$('preview').replaceChildren();$('report').replaceChildren();$('run').disabled=!$('files').files.length}
function updateList(){const items=[...$('files').files];$('list').replaceChildren(...items.map(f=>{let x=document.createElement('li');x.textContent=f.name+' ('+f.size+' Б)';return x}));$('run').disabled=!items.length;}
function choose(k){if(!(k in ops))return;discard();kind=k;$('files').value='';$('files').accept=k==='word'?'.docx':k==='pdf'?'.pdf':'.xlsx,.csv';$('files').multiple=k==='merge'||k==='reconcile';$('profileBox').hidden=k!=='word';$('keyBox').hidden=k!=='reconcile';$('scope').textContent=ops[k].scope;document.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.kind===k?'true':'false'));updateList();status('Выберите файл.');}
document.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>choose(b.dataset.kind));
$('files').onchange=()=>{discard();updateList();status($('files').files.length?'Файлы выбраны. Проверьте результат до TEST-заказа.':'Выберите файл.')};
for(const id of ['key','profile'])$(id).addEventListener('input',()=>{discard();status('Параметры изменились. Подготовьте результат заново.')});
$('reset').onclick=()=>choose(kind);
function preview(r){$('report').replaceChildren(...r.report.map(s=>{let li=document.createElement('li');li.textContent=s;return li}));$('preview').replaceChildren();
 for(const p of r.preview){let h=document.createElement('strong');h.textContent=p.name;let w=document.createElement('div');w.className='table-scroll';let t=document.createElement('table');
  for(const rows of p.rows){let tr=document.createElement('tr');for(const v of rows){let td=document.createElement('td');td.textContent=String(v??'');tr.append(td)}t.append(tr)}w.append(t);$('preview').append(h,w)}
 $('quote').textContent='Тестовый тариф: '+ops[kind].price+' ₽. Реальная оплата отключена. Результат уже сформирован, контроль выполнен в заявленном объёме.';
 $('reviewPanel').hidden=false;$('reviewed').checked=false;$('pay').disabled=true;
}
$('run').onclick=async()=>{if(working||!$('files').files.length)return;discard();const token=rev,k=kind,s=settings(),files=[...$('files').files];working=true;$('run').disabled=true;status('Готовим результат…');
 let timer;
 try{let r=await Promise.race([OfficeQA.process(k,files,s),new Promise((_,rej)=>{timer=setTimeout(()=>rej(Error('Время обработки истекло; результат не принят.')),45000)})]);if(rev!==token)return;result=r;working=false;preview(r);status('Результат подготовлен и проверен. Ознакомьтесь с предпросмотром.');}
 catch(e){if(rev!==token)return;working=false;status('Остановлено: '+(e.message||String(e)),true)}
 finally{clearTimeout(timer);if(rev===token){working=false;$('run').disabled=!$('files').files.length}}
};
$('reviewed').onchange=()=>{$('pay').disabled=!result||!$('reviewed').checked||working||!!receipt};
$('pay').onclick=async()=>{if(working||!result||!$('reviewed').checked||receipt)return;const token=rev,r=result,k=kind,price=ops[k].price;working=true;$('pay').disabled=true;status('Проверяем локальный TEST-заказ…');
 const bound={kind:k,inputHash:r.inputHash,outputHash:r.outputHash,price,reviewed:true};
 try{const prepared=await post('prepare',bound);if(rev!==token){post('cancel',{id:prepared.id,secret:prepared.secret}).catch(()=>{});return}order=prepared;
 const paid=await post('pay',{...bound,id:prepared.id,secret:prepared.secret});if(rev!==token)return;
 if(paid.mode!=='TEST_ONLY'||paid.state!=='paid'||paid.kind!==k||paid.inputHash!==r.inputHash||paid.outputHash!==r.outputHash||paid.price!==price||!paid.receipt)throw Error('Тестовый заказ не соответствует результату.');
 receipt=paid;order=null;$('receipt').textContent='TEST '+paid.receipt.slice(0,12)+'. Реальных списаний 0 ₽.';$('resultPanel').hidden=false;$('download').disabled=false;$('reportDownload').disabled=false;status('TEST-заказ подтверждён. Скачайте файлы.');
 }catch(e){if(rev===token){if(order)post('cancel',{id:order.id,secret:order.secret}).catch(()=>{});order=null;status('Тестовая оплата не подтверждена: '+e.message,true)}}
 finally{if(rev===token){working=false;$('pay').disabled=!!receipt||!$('reviewed').checked}}
};
function save(bytes,name,mime){const u=URL.createObjectURL(new Blob([bytes],{type:mime}));let a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000)}
$('download').onclick=async()=>{const r=result,t=rev;if(!r||!receipt||receipt.outputHash!==r.outputHash)return;if(await OfficeQA.hash(r.bytes)!==r.outputHash||t!==rev||!receipt){if(t===rev)status('Контрольная сумма изменилась. Скачивание отменено.',true);return}save(r.bytes,r.name,r.mime)};
$('reportDownload').onclick=()=>{if(!result||!receipt)return;save('QA TEST, реальные списания 0 ₽\n'+result.report.join('\n')+'\nSHA-256 результата: '+result.outputHash,'Протокол проверки.txt','text/plain;charset=utf-8')};
choose('word');
})();