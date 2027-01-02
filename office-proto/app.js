(()=>{'use strict';
const $=id=>document.getElementById(id),ops={
 word:{price:299,scope:'Word: готовый DOCX, один раздел. Базовый профиль полей и шрифтов. Не пишем или переписываем текст, не обещаем принятие журналом. Сначала проверяем сохранность.'},
 merge:{price:299,scope:'Excel: сложить строки одинаковых по смыслу таблиц XLSX/UTF-8 CSV в один свод. Заголовок — первая строка данных, порядок колонок может отличаться. Все листы одинаковой структуры; формулы и неоднозначные заголовки блокируются.'},
 reconcile:{price:299,scope:'Сверка двух файлов по одному уникальному ключу. Оба файла выбираются отдельно: сначала старый отчёт, затем новый. Разные порядки строк и столбцов допустимы; повторяющиеся/пустые ключи блокируются.'},
 batch:{price:299,scope:'Пакет по эталону: один лист, до 24 XLSX, явно выбранные обычные текстовые ячейки. Номера, VIN, суммы и формулы должны оставаться вне списка изменений. До TEST-заказа покажем все различия.'},
 audit:{price:0,scope:'Бесплатная проверка Excel: один видимый лист XLSX, таблица от A1, до 500 строк и 10 столбцов. Укажите точный заголовок ключа и обязательные поля. Найдём пустые/повторные ключи, пропуски, пустые строки и нарушения явно выбранных арифметических и логических правил. Без формул, фильтров и скрытых данных; исходник не изменяется.'},
 csvout:{price:0,scope:'Excel → CSV: один видимый XLSX, таблица от A1, 2–10 выбранных столбцов в нужном порядке, до 500 строк. Явно укажите заголовки и разделитель. Формулы, форматированные числа, даты, скрытые данные и потенциально исполняемый текст блокируются. CSV не хранит типы Excel.'},
 dedup:{price:0,scope:'Бесплатно: убрать только полностью одинаковые строки из одного видимого XLSX (A1, 2–10 столбцов, до 500 строк). Первое совпадение остаётся, все остальные идут на отдельный лист с исходными номерами. Данные с одинаковым кодом, но разными значениями остаются. Формулы, даты и скрытые данные не поддерживаются; оформление новое, исходник не изменяется.'},
 pptx:{price:0,scope:'Excel → PowerPoint: один видимый XLSX-лист, таблица A1, 2–5 столбцов и до 24 строк. Обычный короткий текст, числа General и TRUE/FALSE; без формул, дат, скрытых строк и объектов. На каждом слайде — редактируемая таблица без расчётов.'},
 pdfmerge:{price:0,scope:'Объединить два обычных PDF в указанном порядке. До 20 страниц в результате, без форм, подписей и вложений.'},
 pdfsplit:{price:0,scope:'Извлечь выбранные страницы одного обычного PDF. Укажите номера в нужном порядке, например 3,1-2. До 20 страниц.'},
 pdfrotate:{price:0,scope:'Повернуть только выбранные страницы обычного PDF на 90°, 180° или 270° по часовой стрелке. Все страницы и их порядок сохраняются, исходник не меняется. До 20 страниц; без подписей, форм, вложений и оглавления.'},
 ocr:{price:0,scope:'Локальное распознавание русского и английского: один PNG/JPEG или PDF до 3 страниц. Только простые заполненные таблицы, до 1500 ячеек. Исправьте результат и сверьте каждое значение. Первый запуск загрузит модели с этого сайта, исходник не отправляется.'},
 pdf:{price:0,scope:'PDF → Excel: только однозначные таблицы с текстовым слоем (до 10 страниц). Изображения и OCR пока не входят в этот тест. Сверьте полный предпросмотр.'}};
let kind='word',rev=0,result=null,receipt=null,working=false,order=null,activeController=null,orderIntent=null,ocrEditRev=0;
const diagnosticMode=()=>kind==='word'&&$('profile').value==='lunn-diagnostic';
const lunnScope="Вестник НГЛУ: один раздел, явные УДК, аннотации RU/EN, ключевые слова, 4 нумерованных заголовка и двуязычный список. Форматируем лишь обычные абзацы от 60 знаков и поля; остальное вручную. Это не полная подготовка к подаче.";
const status=(s,err=false)=>{$('status').textContent=s;$('status').className=err?'error':''};
function settings(){return kind==='word'?{profile:$('profile').value}:kind==='reconcile'?{key:$('key').value.trim()}:kind==='batch'?{edit:$('editCells').value.trim(),protect:$('protectCells').value.trim(),confirmed:$('batchConfirm').checked}:kind==='pdfmerge'?{confirmed:$('pdfOrder').checked}:kind==='pdfsplit'?{range:$('pdfRange').value.trim()}:kind==='pdfrotate'?{range:$('pdfRange').value.trim(),angle:Number($('pdfAngle').value)}:kind==='audit'?{key:$('auditKey').value.trim(),required:$('auditRequired').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),rules:readAuditRules()}:kind==='csvout'?{columns:$('csvCols').value.split(/\r?\n/).filter(x=>x!==''),separator:$('csvSep').value}:kind==='ocr'?{lang:'rus+eng'}:{mode:'strict'}}
async function post(route,body){const c=new AbortController(),timer=setTimeout(()=>c.abort(Error('Нет ответа TEST-сервера.')),10000);try{let r=await fetch('/api/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:c.signal});let j=await r.json();if(!r.ok)throw Error(j.error||'Ошибка QA сервера');return j}finally{clearTimeout(timer)}}
function inputFiles(){return kind==='pdfmerge'?[$('pdfFirst').files[0],$('pdfSecond').files[0]].filter(Boolean):kind==='batch'?[$('referenceFile').files[0],...$('targetFiles').files].filter(Boolean):kind==='reconcile'?[$('oldFile').files[0],$('newFile').files[0]].filter(Boolean):[...$('files').files]}
function both(){return !!($('oldFile').files[0]&&$('newFile').files[0])}
function batchReady(){return !!($('referenceFile').files[0]&&$('targetFiles').files.length>0&&$('targetFiles').files.length<=24&&$('editCells').value.trim()&&$('protectCells').value.trim())}
function canRun(){return !working&&(kind==='csvout'?inputFiles().length===1&&!!$('csvCols').value.trim()&&[';',','].includes($('csvSep').value):kind==='audit'?inputFiles().length===1&&!!$('auditKey').value.trim()&&!!$('auditRequired').value.trim():kind==='pdfmerge'?!!($('pdfFirst').files[0]&&$('pdfSecond').files[0]&&$('pdfOrder').checked):kind==='pdfsplit'?inputFiles().length===1&&!!$('pdfRange').value.trim():kind==='pdfrotate'?inputFiles().length===1&&!!$('pdfRange').value.trim()&&['90','180','270'].includes($('pdfAngle').value):kind==='batch'?batchReady()&&$('batchConfirm').checked:kind==='reconcile'?both()&&!!$('key').value.trim()&&$('keyConfirm').checked:inputFiles().length>0)}
function controls(){const b=both();$('suggestAudit').disabled=kind!=='audit'||inputFiles().length!==1||working;$('applyAuditSuggestion').disabled=working;$('pdfOrder').disabled=!(kind==='pdfmerge'&&$('pdfFirst').files[0]&&$('pdfSecond').files[0])||working;$('batchConfirm').disabled=!batchReady()||working;$('keyConfirm').disabled=!b||!$('key').value.trim()||working;$('swap').disabled=!b||working;$('suggest').disabled=!b||working;$('run').disabled=!canRun();$('cancelRun').hidden=!(working&&activeController)}
function discard(){clearAuditSuggestion();$('csvControls').hidden=true;$('csvReviewed').checked=false;$('csvDownload').disabled=true;$('dedupDownload').hidden=true;$('auditDownload').hidden=true;$('auditXlsxDownload').hidden=true;$('pptxControls').hidden=true;$('pptxReviewed').checked=false;$('pptxDownload').disabled=true;$('pdfDownload').hidden=true;ocrEditRev++;$('ocrControls').hidden=true;$('ocrReviewed').checked=false;$('ocrDownload').disabled=true;$('freeDiagnostic').hidden=true;$('checkoutControls').hidden=false;if(activeController){activeController.abort(Error('Обработка отменена.'));activeController=null}if(order){post('cancel',{id:order.id,secret:order.secret}).catch(()=>{})}order=null;orderIntent=null;result=null;receipt=null;rev++;working=false;$('reviewPanel').hidden=true;$('resultPanel').hidden=true;$('reviewed').checked=false;$('pay').disabled=true;$('download').disabled=true;$('reportDownload').disabled=true;$('preview').replaceChildren();$('report').replaceChildren();controls()}
let auditCandidate=null;
function clearAuditSuggestion(){auditCandidate=null;$('applyAuditSuggestion').hidden=true;$('auditSuggestion').textContent='Подсказка не запускает проверку.';}
function clearCandidates(){$('candidatesBox').hidden=true;$('keyCandidates').replaceChildren(new Option('Выберите столбец',''));$('suggestion').textContent='Укажите столбец с уникальным кодом, например артикул или VIN.'}
function updateList(){const items=kind==='pdfmerge'?[$('pdfFirst').files[0],$('pdfSecond').files[0]].map((f,i)=>[f,'PDF '+(i+1)+': ']).filter(([f])=>f):kind==='batch'?[[$('referenceFile').files[0],'Эталон: '],...[...$('targetFiles').files].map((f,i)=>[f,'Файл '+(i+1)+': '])].filter(([f])=>f):kind==='reconcile'?[$('oldFile').files[0],$('newFile').files[0]].map((f,i)=>[f,i===0?'Старый: ':'Новый: ']).filter(([f])=>f):inputFiles().map((f,i)=>[f,kind==='batch'?(i===0?'Эталон: ':'Файл '+i+': '):'']);$('list').replaceChildren(...items.map(([f,label])=>{let x=document.createElement('li');x.textContent=label+f.name+' ('+f.size+' Б)';return x}));controls()}
function choose(k){if(!(k in ops))return;discard();kind=k;for(const id of ['files','oldFile','newFile','referenceFile','targetFiles','editCells','protectCells','pdfFirst','pdfSecond','pdfRange','pdfAngle','auditKey','auditRequired','csvCols','csvSep'])$(id).value='';resetAuditRules();$('pdfOrder').checked=false;$('key').value='';$('keyConfirm').checked=false;$('batchConfirm').checked=false;clearCandidates();$('files').accept=k==='word'?'.docx':k==='pdf'||k==='pdfsplit'||k==='pdfrotate'?'.pdf':k==='ocr'?'.pdf,.png,.jpg,.jpeg':k==='pptx'||k==='audit'||k==='dedup'||k==='csvout'?'.xlsx':'.xlsx,.csv';$('files').multiple=k==='merge';$('profileBox').hidden=k!=='word';$('genericFiles').hidden=k==='reconcile'||k==='batch'||k==='pdfmerge';$('pdfMergeBox').hidden=k!=='pdfmerge';$('pdfRangeBox').hidden=k!=='pdfsplit'&&k!=='pdfrotate';$('pdfRangeLabel').textContent=k==='pdfrotate'?'Какие страницы повернуть (порядок сохранится)':'Номера страниц в нужном порядке';$('pdfAngleBox').hidden=k!=='pdfrotate';$('auditBox').hidden=k!=='audit';$('csvBox').hidden=k!=='csvout';$('compareInputs').hidden=k!=='reconcile';$('batchInputs').hidden=k!=='batch';$('scope').textContent=diagnosticMode()?'Бесплатная диагностика Вестника НГЛУ: проверяем наблюдаемые признаки, не меняем DOCX и не принимаем оплату.':k==='word'&&$('profile').value==='lunn-body'?lunnScope:ops[k].scope;document.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.kind===k?'true':'false'));updateList();status(k==='reconcile'?'Загрузите старый и новый отчёты.':k==='batch'?'Загрузите эталон и пачку.':'Выберите файл.');}
document.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>choose(b.dataset.kind));
$('csvCols').oninput=$('csvSep').onchange=()=>{discard();status('Параметры CSV изменены. Подготовьте результат заново.');};
$('files').onchange=()=>{discard();if(kind==='audit'){resetAuditRules();$('auditKey').value='';$('auditRequired').value='';}updateList();status(inputFiles().length?'Файлы выбраны. Проверьте результат до TEST-заказа.':'Выберите файл.')};
function readAuditRules(){return [...$('auditRules').querySelectorAll('fieldset')].map(f=>({type:f.querySelector('select').value,a:f.querySelector('[data-field=a]').value.trim(),b:f.querySelector('[data-field=b]').value,c:f.querySelector('[data-field=c]').value.trim(),tolerance:f.querySelector('[data-field=tolerance]').value.trim(),values:f.querySelector('[data-field=values]').value})).filter(r=>r.type).map(r=>({...r,b:['required_if','column_total'].includes(r.type)?r.b:r.b.trim()}))}
function addAuditRule(){
 const box=$('auditRules');if(box.children.length>=5)return;
 const f=document.createElement('fieldset');f.style.margin='10px 0';
 f.innerHTML='<legend>Правило</legend><label>Тип проверки<select><option value="">Выберите тип</option><option value="mul">Умножение: А × Б = В</option><option value="sum">Сложение: А + Б = В</option><option value="sub">Вычитание: А − Б = В</option><option value="le">А не больше Б</option><option value="ge">А не меньше Б</option><option value="nonneg">А не отрицательное</option><option value="required_if">Если А равно тексту, В обязательно заполнено</option><option value="column_total">Сумма столбца = последняя итоговая строка</option><option value="number_range">Число от минимума до максимума</option><option value="text_list">Текст из списка допустимых значений</option><option value="text_length">Длина текста (Unicode)</option><option value="type_number">Тип: число General</option><option value="type_text">Тип: текст</option><option value="type_boolean">Тип: логическое TRUE/FALSE</option></select></label><label data-label="a"><span>А — заголовок</span><input data-field="a" autocomplete="off" placeholder="Количество"></label><label data-label="b"><span>Б — заголовок</span><input data-field="b" autocomplete="off" placeholder="Цена"></label><label data-label="c"><span>В — заголовок</span><input data-field="c" autocomplete="off" placeholder="Сумма"></label><label data-label="values">Допустимые значения (1–10, по одному на строку; регистр и пробелы значимы; один перенос в конце допустим)<textarea data-field="values" rows="4" autocomplete="off" placeholder="Новый&#10;Оплачен&#10;Закрыт"></textarea></label><label data-label="tolerance">Допуск (например 0.01)<input data-field="tolerance" inputmode="decimal" value="0" autocomplete="off"></label><button type="button" class="secondary">Удалить правило</button>';
 const sel=f.querySelector('select'),label=x=>f.querySelector('[data-label='+x+']');
 const refresh=()=>{const t=sel.value,arith=['mul','sum','sub'].includes(t),total=t==='column_total',range=t==='number_range',lengthRule=t==='text_length';label('a').hidden=!t;label('b').hidden=!(arith||['le','ge','required_if','column_total','number_range','text_length'].includes(t));label('c').hidden=!(arith||t==='required_if'||total||range||lengthRule);label('tolerance').hidden=!(arith||total);label('values').hidden=t!=='text_list';label('a').querySelector('span').textContent=total?'Столбец метки итоговой строки':'А — заголовок';label('c').querySelector('span').textContent=lengthRule?'Максимум длины (1–1000)':range?'Максимум (включительно)':total?'Столбец суммируемых чисел':'В — заголовок';label('b').querySelector('span').textContent=lengthRule?'Минимум длины (1–1000)':range?'Минимум (включительно)':total?'Точная метка последней строки':t==='required_if'?'Точный текст условия':'Б — заголовок';label('b').querySelector('input').placeholder=lengthRule?'17':range?'-10.25':total?'Итого':t==='required_if'?'Оплачено':'Цена';label('c').querySelector('input').placeholder=lengthRule?'17':range?'100.5':'Сумма';};
 f.addEventListener('input',()=>{refresh();discard();status('Правило изменено. Запустите проверку заново.');});
 sel.addEventListener('change',()=>{refresh();discard();});
 f.querySelector('button').onclick=()=>{f.remove();$('addAuditRule').disabled=box.children.length>=5;discard();};
 box.append(f);refresh();$('addAuditRule').disabled=box.children.length>=5;
}
$('suggestAudit').onclick=async()=>{
 if(working||kind!=='audit'||inputFiles().length!==1)return;
 discard();const token=rev,files=inputFiles(),controller=new AbortController();activeController=controller;working=true;controls();
 $('auditSuggestion').textContent='Проверяю заголовки…';
 try{
  const answer=await OfficeQA.suggestAuditRules(files,controller.signal);
  if(rev!==token)return;
  if(!answer.rule){$('auditSuggestion').textContent=answer.reason+' Укажите правило вручную.';return;}
  auditCandidate=answer.rule;
  const r=answer.rule;
  $('auditSuggestion').textContent='Предложение: «'+r.a+'» × «'+r.b+'» = «'+r.c+'», точное сравнение (допуск 0). Проверьте смысл столбцов и при необходимости измените допуск. Это не гарантия правильности расчёта.';
  $('applyAuditSuggestion').hidden=false;
 }catch(e){if(rev===token)$('auditSuggestion').textContent='Подсказка недоступна: '+e.message;}
 finally{if(rev===token){activeController=null;working=false;controls();}}
};
$('applyAuditSuggestion').onclick=()=>{
 if(working||!auditCandidate||kind!=='audit')return;
 const r=auditCandidate,box=$('auditRules');
 if(readAuditRules().some(x=>x.type==='mul'&&x.a===r.a&&x.b===r.b&&x.c===r.c)){clearAuditSuggestion();$('auditSuggestion').textContent='Это правило уже добавлено.';return;}
 let field=[...box.querySelectorAll('fieldset')].find(f=>!f.querySelector('select').value);
 if(!field&&box.children.length<5){addAuditRule();field=box.lastElementChild;}
 if(!field){clearAuditSuggestion();$('auditSuggestion').textContent='Достигнут предел пяти правил. Удалите ненужное правило и повторите подбор.';return;}
 field.querySelector('select').value=r.type;
 for(const k of ['a','b','c','tolerance'])field.querySelector('[data-field='+k+']').value=r[k];
 field.querySelector('select').dispatchEvent(new Event('input',{bubbles:true}));
 $('rulesDetails').open=true;
 status('Правило добавлено по вашему подтверждению. Можно изменить его до запуска проверки.');
};
function resetAuditRules(){$('auditRules').replaceChildren();$('rulesDetails').open=false;addAuditRule();}
$('addAuditRule').onclick=()=>{addAuditRule();discard();};
for(const id of ['auditKey','auditRequired','csvCols','csvSep'])$(id).oninput=()=>{discard();status('Параметры изменены. Запустите проверку заново.');};
function pdfChanged(){discard();$('pdfOrder').checked=false;updateList();status('Проверьте порядок двух PDF.');}
for(const id of ['pdfFirst','pdfSecond'])$(id).onchange=pdfChanged;
$('pdfOrder').onchange=()=>{discard();controls();status('Порядок '+($('pdfOrder').checked?'подтверждён.':'требует подтверждения.'))};
$('pdfRange').oninput=()=>{discard();status('Укажите нужные страницы и нажмите проверить.');};
$('pdfAngle').onchange=()=>{discard();status('Угол изменён. Запустите проверку заново.');};
function batchChanged(){discard();$('batchConfirm').checked=false;updateList();status('Проверьте списки ячеек и подтвердите их.');}
for(const id of ['referenceFile','targetFiles'])$(id).onchange=batchChanged;
for(const id of ['editCells','protectCells'])$(id).oninput=batchChanged;
$('batchConfirm').onchange=()=>{discard();controls();status($('batchConfirm').checked?'Готово к проверке пакета.':'Подтвердите адреса ячеек.')};
function comparisonChanged(){discard();$('keyConfirm').checked=false;$('key').value='';clearCandidates();updateList();status(both()?'Оба отчёта выбраны. Подберите столбец и подтвердите порядок.':'Загрузите оба отчёта.')}
for(const id of ['oldFile','newFile'])$(id).onchange=comparisonChanged;
$('swap').onclick=()=>{if(!both()||working)return;const l=$('oldFile').files[0],r=$('newFile').files[0];try{const a=new DataTransfer(),b=new DataTransfer();a.items.add(r);b.items.add(l);$('oldFile').files=a.files;$('newFile').files=b.files;comparisonChanged();status('Файлы поменялись местами. Подтвердите новый порядок и ключ.')}catch(e){$('oldFile').value='';$('newFile').value='';comparisonChanged();status('Перестановка не поддерживается этим браузером. Выберите оба файла заново.',true)}};
function keyChanged(){$('keyConfirm').checked=false;discard();controls();status('Подтвердите новый ключ и порядок файлов.')}
$('key').oninput=keyChanged;
$('keyCandidates').onchange=()=>{if($('keyCandidates').value){$('key').value=$('keyCandidates').value;keyChanged()}};
$('keyConfirm').onchange=()=>{discard();controls();status($('keyConfirm').checked?'Готово к сверке.':'Подтвердите порядок и ключевой столбец.')};
$('profile').oninput=()=>{discard();$('scope').textContent=diagnosticMode()?'Бесплатная диагностика Вестника НГЛУ: проверяем наблюдаемые признаки, не меняем DOCX и не принимаем оплату.':$('profile').value==='lunn-body'?lunnScope:ops.word.scope;status('Параметры изменились. Подготовьте результат заново.')};
$('suggest').onclick=async()=>{if(working||!both())return;discard();const token=rev,files=inputFiles(),controller=new AbortController();activeController=controller;$('keyConfirm').checked=false;clearCandidates();working=true;controls();$('suggestion').textContent='Проверяю общие столбцы…';try{const rows=await OfficeQA.suggestKeys(files,controller.signal);if(token!==rev)return;
 if(!rows.length){$('suggestion').textContent='Однозначный непустой уникальный ключ не найден. Проверьте исходные таблицы или укажите ключ вручную.';return}
 for(const r of rows){$('keyCandidates').append(new Option(r.name+' — совпало '+r.overlap+' (старый '+r.old+', новый '+r.new+')',r.name))}
 $('candidatesBox').hidden=false;const likely=rows.filter(r=>r.likely&&r.overlap>0);
 if(likely.length===1){$('key').value=likely[0].name;$('keyCandidates').value=likely[0].name;$('suggestion').textContent='Предложен «'+likely[0].name+'»: совпало '+likely[0].overlap+'. Проверьте, что этот столбец действительно идентифицирует записи.'}
 else $('suggestion').textContent='Найдено возможных ключей: '+rows.length+'. Выберите тот, который действительно идентифицирует запись. Уникальность сама по себе недостаточна.';
 }catch(e){if(token===rev)$('suggestion').textContent='Подбор остановлен: '+e.message}
 finally{if(token===rev){activeController=null;working=false;controls()}}};
$('reset').onclick=()=>choose(kind);
$('cancelRun').onclick=()=>{if(!activeController)return;discard();status('Обработка отменена. Можно запустить заново с теми же файлами.');controls()};
function preview(r){$('report').replaceChildren(...r.report.map(s=>{let li=document.createElement('li');li.textContent=s;return li}));$('preview').replaceChildren();
 for(const p of r.preview){let h=document.createElement('strong');h.textContent=p.name;let w=document.createElement('div');w.className='table-scroll';let t=document.createElement('table');
  for(const rows of p.rows){let tr=document.createElement('tr');for(const v of rows){let td=document.createElement('td');td.textContent=String(v??'');tr.append(td)}t.append(tr)}w.append(t);$('preview').append(h,w)}
 $('csvControls').hidden=!r.freeCsv;$('csvReviewed').checked=false;$('csvDownload').disabled=true;$('dedupDownload').hidden=!r.freeDedup;$('auditDownload').hidden=!r.freeAudit;$('auditXlsxDownload').hidden=!r.freeAudit;$('pptxControls').hidden=!r.freePptx;$('pptxReviewed').checked=false;$('pptxDownload').disabled=true;$('pdfDownload').hidden=!r.freePdf;$('freeDiagnostic').hidden=!r.diagnostic;$('checkoutControls').hidden=!!(r.diagnostic||r.ocr||r.freePdf||r.freePptx||r.freeAudit||r.freeDedup||r.freeCsv);$('ocrControls').hidden=!r.ocr;
 if(r.ocr)renderOcr(r);
 $('quote').textContent=r.freeCsv?'Бесплатный CSV: все строки показаны. Сверьте выбранные заголовки, порядок и значения; типы Excel не сохраняются.':r.freeDedup?'Бесплатно: скачайте XLSX. Листы «Оставлено», «Дубли», «Пустые строки» и «Контроль» позволяют проверить каждую строку.':r.freeAudit?r.ruleAudit?'Бесплатная проверка заполнения и заданных правил. Скачайте ошибки и непроверенные значения в TXT или Excel.':'Бесплатная проверка заполнения. Скачайте полный отчёт в TXT или Excel. Это не проверка деловой правильности отчёта.':r.freePptx?'Бесплатный PowerPoint: сверьте все таблицы с Excel. Числа отображаются текстом; файл не претендует на автоматический анализ.':r.freePdf?'Бесплатный PDF: проверьте список страниц перед скачиванием.':r.ocr?'Бесплатное распознавание: исправьте таблицу и подтвердите сверку с исходником. Не используйте результат без проверки.':r.diagnostic?'Бесплатная предварительная диагностика. Исходный DOCX не изменён. Это НЕ вердикт о готовности статьи.': 'Тестовый тариф: '+ops[kind].price+' ₽. Реальная оплата отключена. Результат уже сформирован, контроль выполнен в заявленном объёме.';
 $('reviewPanel').hidden=false;$('reviewed').checked=false;$('pay').disabled=true;
}
$('run').onclick=async()=>{if(!canRun())return;discard();const token=rev,k=kind,s=settings(),files=inputFiles(),controller=new AbortController();activeController=controller;working=true;controls();status(k==='ocr'?'Распознаём локально. Первый запуск может занять несколько минут…':'Готовим результат…');
 let timer;
 try{let r=await Promise.race([OfficeQA.process(k,files,s,controller.signal),new Promise((_,rej)=>{timer=setTimeout(()=>{const e=Error('Время обработки истекло; результат не принят.');controller.abort(e);rej(e)},k==='ocr'?240000:45000)})]);if(rev!==token)return;result=r;working=false;preview(r);status(r.ocr?'OCR подготовлен. Проверьте и исправьте таблицу.':r.diagnostic?'Диагностика подготовлена. Скачайте бесплатный чек-лист.':'Результат подготовлен и проверен. Ознакомьтесь с предпросмотром.');}
 catch(e){if(rev!==token)return;working=false;status('Остановлено: '+(e.message||String(e)),true)}
 finally{clearTimeout(timer);if(rev===token){activeController=null;working=false;controls()}}
};
$('reviewed').onchange=()=>{$('pay').disabled=!result||result.diagnostic||result.ocr||result.freePdf||result.freePptx||result.freeAudit||result.freeDedup||result.freeCsv||!$('reviewed').checked||working||!!receipt};
$('pay').onclick=async()=>{if(working||!result||result.diagnostic||result.ocr||result.freePdf||result.freePptx||result.freeAudit||result.freeDedup||result.freeCsv||!$('reviewed').checked||receipt)return;const token=rev,r=result,k=kind,price=ops[k].price;working=true;controls();$('pay').disabled=true;status('Проверяем локальный TEST-заказ…');
 if(!orderIntent)orderIntent=Array.from(crypto.getRandomValues(new Uint8Array(24))).map(v=>v.toString(16).padStart(2,'0')).join('');
 const bound={intent:orderIntent,kind:k,inputHash:r.inputHash,outputHash:r.outputHash,price,reviewed:true};
 try{const prepared=await post('prepare',bound);if(rev!==token){post('cancel',{id:prepared.id,secret:prepared.secret}).catch(()=>{});return}order=prepared;
 const paid=await post('pay',{...bound,id:prepared.id,secret:prepared.secret});if(rev!==token)return;
 if(paid.mode!=='TEST_ONLY'||paid.state!=='paid'||paid.kind!==k||paid.inputHash!==r.inputHash||paid.outputHash!==r.outputHash||paid.price!==price||!paid.receipt)throw Error('Тестовый заказ не соответствует результату.');
 receipt=paid;order=null;$('receipt').textContent='TEST '+paid.receipt.slice(0,12)+'. Реальных списаний 0 ₽.';$('resultPanel').hidden=false;$('download').disabled=false;$('reportDownload').disabled=false;status('TEST-заказ подтверждён. Скачайте файлы.');
 }catch(e){if(rev===token){status('TEST-заказ пока не подтверждён: '+e.message+'. Повторите подтверждение для того же результата; новый ID не создаётся.',true)}}
 finally{if(rev===token){working=false;controls();$('pay').disabled=!!receipt||!$('reviewed').checked}}
};
function save(bytes,name,mime){const u=URL.createObjectURL(new Blob([bytes],{type:mime}));let a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000)}

function renderOcr(r){
 $('ocrReviewed').checked=false;$('ocrDownload').disabled=true;
 for(const [pi,p] of r.pages.entries()){
  const title=document.createElement('h3');title.textContent='Страница '+(pi+1);
  const details=document.createElement('details'),summary=document.createElement('summary'),img=document.createElement('img');
  summary.textContent='Изображение страницы (уменьшенная копия; используйте оригинал для точной проверки)';img.src=p.thumbnail;img.alt='Страница '+(pi+1);img.className='ocr-source';details.append(summary,img);
  const wrap=document.createElement('div');wrap.className='table-scroll';const table=document.createElement('table');
  p.data.forEach((row,ri)=>{const tr=document.createElement('tr');row.forEach((value,ci)=>{
   const td=document.createElement('td'),edit=document.createElement('textarea');edit.className='ocr-cell'+(p.lowCells[ri]?.[ci]?' ocr-low':'');edit.value=value;edit.maxLength=32767;edit.rows=2;edit.setAttribute('aria-label','Страница '+(pi+1)+', строка '+(ri+1)+', столбец '+(ci+1));
   edit.dataset.page=String(pi);edit.dataset.row=String(ri);edit.dataset.col=String(ci);
   edit.oninput=()=>{if(result!==r)return;p.data[ri][ci]=edit.value;ocrEditRev++;$('ocrReviewed').checked=false;$('ocrDownload').disabled=true;status('Ячейка изменена. Снова подтвердите сверку всех значений.')};
   td.append(edit);tr.append(td)});table.append(tr)});wrap.append(table);$('preview').append(title,details,wrap);
 }
}
$('ocrReviewed').onchange=()=>{$('ocrDownload').disabled=!result?.ocr||!$('ocrReviewed').checked||working;};
$('ocrDownload').onclick=async()=>{
 const r=result,t=rev,g=ocrEditRev;if(!r?.ocr||!$('ocrReviewed').checked||working)return;
 working=true;controls();$('ocrDownload').disabled=true;
 // Snapshot edited values, regenerate then independently check exact XLSX values.
 const pages=r.pages.map(p=>({...p,data:p.data.map(row=>row.slice())}));
 try{const bytes=await OfficeQA.ocrWorkbook(pages);if(t!==rev||g!==ocrEditRev||!$('ocrReviewed').checked)return;
  save(bytes,r.name,r.mime);status('Проверенная таблица сохранена. OCR может содержать ошибки, если сверка выполнена не полностью.');
 }catch(e){if(t===rev)status('Сохранение остановлено: '+e.message,true);}
 finally{if(t===rev){working=false;controls();$('ocrDownload').disabled=!$('ocrReviewed').checked;}}
};

$('pptxReviewed').onchange=()=>{$('pptxDownload').disabled=!result?.freePptx||!$('pptxReviewed').checked||working};
$('pptxDownload').onclick=async()=>{const r=result,t=rev;if(!r?.freePptx||!$('pptxReviewed').checked||working)return;if(await OfficeQA.hash(r.bytes)!==r.outputHash||t!==rev||!$('pptxReviewed').checked)return;save(r.bytes,r.name,r.mime)};
$('csvReviewed').onchange=()=>{$('csvDownload').disabled=!result?.freeCsv||!$('csvReviewed').checked||working};
$('csvDownload').onclick=async()=>{const r=result,t=rev;if(!r?.freeCsv||!$('csvReviewed').checked||working)return;if(await OfficeQA.hash(r.bytes)!==r.outputHash||t!==rev||!$('csvReviewed').checked)return;save(r.bytes,r.name,r.mime)};
$('dedupDownload').onclick=async()=>{const r=result,t=rev;if(!r?.freeDedup||working)return;if(await OfficeQA.hash(r.bytes)!==r.outputHash||t!==rev)return;save(r.bytes,r.name,r.mime)};
$('auditDownload').onclick=async()=>{const r=result,t=rev;if(!r?.freeAudit)return;if(await OfficeQA.hash(r.bytes)!==r.outputHash||t!==rev)return;save(r.bytes,r.name,r.mime)};
$('auditXlsxDownload').onclick=async()=>{const r=result,t=rev;if(!r?.freeAudit||working)return;if(await OfficeQA.hash(r.auditXlsxBytes)!==r.auditXlsxHash||t!==rev)return;save(r.auditXlsxBytes,r.auditXlsxName,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')};
$('pdfDownload').onclick=async()=>{const r=result,t=rev;if(!r?.freePdf)return;if(await OfficeQA.hash(r.bytes)!==r.outputHash||t!==rev)return;save(r.bytes,r.name,r.mime)};
$('freeDiagnostic').onclick=async()=>{const r=result,t=rev;if(!r?.diagnostic)return;if(await OfficeQA.hash(r.bytes)!==r.outputHash||t!==rev)return;save(r.bytes,r.name,r.mime)};
$('download').onclick=async()=>{const r=result,t=rev;if(!r||!receipt||receipt.outputHash!==r.outputHash)return;if(await OfficeQA.hash(r.bytes)!==r.outputHash||t!==rev||!receipt){if(t===rev)status('Контрольная сумма изменилась. Скачивание отменено.',true);return}save(r.bytes,r.name,r.mime)};
$('reportDownload').onclick=()=>{if(!result||!receipt)return;save('QA TEST, реальные списания 0 ₽\n'+result.report.join('\n')+'\nSHA-256 результата: '+result.outputHash,'Протокол проверки.txt','text/plain;charset=utf-8')};
choose('word');
})();
