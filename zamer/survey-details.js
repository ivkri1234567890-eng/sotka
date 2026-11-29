/* Detailed survey UI, shared-opening persistence, schedules and drawing annotations. */
const Survey=(()=>{
 const S=SurveyLinks,clone=S.clone;
 const sources={unknown:'Неизвестна',measured:'Измерена',document:'По документам'};
 const featureNames={step:'Ступень',threshold:'Порог',podium:'Подиум',level:'Перепад пола',beam:'Балка',box:'Короб',drop:'Перепад потолка',slope:'Наклонный участок'};
 const m=v=>v==null||v===''?'':Eng.formatMm(v),txt=v=>esc(v??'');
 const input=(name,label,value='',mm=false)=>`<label class="f">${txt(label)}${mm?', мм':''}<input name="${name}" ${mm?'inputmode="decimal" data-survey-measure':''} value="${txt(mm?m(value):value)}" maxlength="600"></label>`;
 const select=(name,label,options,value)=>`<label class="f">${txt(label)}<select name="${name}">${Object.entries(options).map(([k,v])=>`<option value="${txt(k)}" ${String(k)===String(value)?'selected':''}>${txt(v)}</option>`).join('')}</select></label>`;
 const check=(name,label,on)=>`<label class="survey-check"><input type="checkbox" name="${name}" ${on?'checked':''}> ${txt(label)}</label>`;
 const value=(form,k)=>form.elements[k]?.value.trim()||'';
 function size(form,k,{required=false,signed=false}={}){const s=value(form,k);if(!s){if(required)throw Error('Заполните размер: '+form.elements[k].closest('label').textContent);return null}if(!/^-?\d+(?:[.,]\d+)?$/.test(s))throw Error('Размер должен быть числом в миллиметрах');const n=Number(s.replace(',','.'))/1000;if(!Number.isFinite(n)||Math.abs(n)>1000||!signed&&n<0)throw Error('Недопустимый размер');return n}
 function restore(target,data){for(const k of Object.keys(target))delete target[k];Object.assign(target,clone(data))}
 const baseWrite=writeDB;let stable=clone(DB);
 writeDB=function(db=DB){
  const old=stable;
  try{
   for(const p of db.projects){resolveFeatures(p);Eng.items(p);S.sync(p,old.projects.find(x=>x.id===p.id));}
   baseWrite(db);stable=clone(db);
  }catch(error){
   // Legacy editors already roll back their own field. Restore every linked room
   // as a group as well, so a failed write cannot leave the opposite door changed.
   if(db===DB)for(const p of db.projects){const prev=old.projects.find(x=>x.id===p.id);if(prev&&(S.links(p).length||S.links(prev).length))restore(p,prev)}
   throw error;
  }
 };
 function transaction(p,fn){const old=clone(p);try{fn();validate(p);S.sync(p,old);if(!save())throw Error('Изменения не сохранены. Проверьте сообщение хранения.');return true}catch(e){restore(p,old);throw e}}
 function dialog(title,body,submit,label='Сохранить'){
  const d=document.createElement('dialog');d.className='survey-dialog';
  d.innerHTML=`<form><h3 tabindex="-1">${txt(title)}</h3>${body}<p class="survey-error" role="alert"></p><div class="row survey-actions"><button type="submit" class="btn">${txt(label)}</button><button type="button" class="btn sec" data-survey-cancel>Отмена</button></div></form>`;
  document.body.append(d);const f=d.querySelector('form');
  f.onsubmit=async ev=>{ev.preventDefault();try{if(await submit(f,d)!==false){d.close();render()}}catch(e){f.querySelector('.survey-error').textContent=e.message}};
  d.querySelector('[data-survey-cancel]').onclick=()=>d.close();d.onclose=()=>d.remove();d.showModal();d.querySelector('h3').focus();return {d,f};
 }
 const baseMeasure=onMeasure;
 onMeasure=function(v){const el=document.activeElement;if(el?.matches('[data-survey-measure]')){if(Number.isFinite(v)&&v>0){el.value=m(v);el.dispatchEvent(new Event('input',{bubbles:true}));toast('Размер получен. Проверьте и сохраните карточку.')}return}return baseMeasure(v)};
 function thicknessFields(t){return select('source','Источник толщины',sources,t.source)+input('thickness','Толщина стены',t.value,true)+input('finish','Входит ли отделка / комментарий',t.finish)+`<p class="small muted">Если поверхности недоступны, оставьте толщину неизвестной. Для общего плана используется условный зазор 100 мм; он не считается измерением.</p>`}
 function readThickness(f){const source=value(f,'source'),v=size(f,'thickness');if(!Object.hasOwn(sources,source))throw Error('Выберите источник согласованной толщины');if(source==='unknown'&&v!=null)throw Error('Выберите источник толщины или очистите размер, если толщина неизвестна');if(source!=='unknown'&&(!(v>0)||v>2))throw Error('Для известной толщины укажите размер от 1 до 2000 мм');return{source,value:source==='unknown'?null:v,finish:value(f,'finish')}}
 function wallEditor(p,r,i){const t=S.thickness(r.walls[i]);dialog('Стена '+(i+1)+' · толщина',thicknessFields(t),f=>transaction(p,()=>S.setThickness(p,r,i,readThickness(f))))}
 function openingCard(r,sel){
  if(sel.src!=='op')return'';const o=r.ops[sel.i];if(!o)return'';
  const link=S.linked(P(),r,o),extra=o.surveyOpening||{};
  let h=`<details class="survey-extra"><summary>Дополнительно: ${o.type==='door'?'полотно и откосы':'створки и откосы'}</summary><p class="small">${txt(openingDescription(o)||'Не измерено')}</p><button type="button" class="btn sec" data-survey="opening">Изменить сведения</button></details>`;
  if(o.type!=='door'||o.grp)return h;
  if(o.doorPurpose==='entry')return h+'<p class="small">Входная дверь ведёт наружу. Вторая комната не требуется.</p>';
  if(link){const other=S.endpoint(P(),link.a.room===r.id?link.b:link.a);h+=`<div class="survey-extra"><b>Общая дверь → ${txt(other.r?.name)}</b><p class="small">Ширина и высота синхронизируются. ${link.needsAlignment?'Контур не замкнут — совмещение ожидает завершения замера. ':''}${S.known(link.thickness)?'Толщина стены '+m(link.thickness.value)+' мм.':'Толщина неизвестна; зазор 100 мм условный.'} Удаление двери разорвёт связь, соседняя комната и её замеры сохранятся.</p><button class="btn sec" type="button" data-survey="unlink">Разорвать связь</button><button class="btn ghost" type="button" data-survey="linked-wall">Толщина общей стены</button></div>`}
  else h+=`<div class="survey-extra"><button class="btn wide" type="button" data-survey="new-room">Добавить помещение за дверью</button><button class="btn sec wide" type="button" data-survey="join">Соединить помещения</button></div>`;
  return h;
 }
 function openingEditor(p,r,o){const x=o.surveyOpening||{},door=o.type==='door';
  let fields=input('reveal','Глубина откосов',x.reveal,true);
  if(door)fields=input('leafW','Ширина полотна',x.leafW,true)+input('leafH','Высота полотна',x.leafH,true)+fields;
  else fields=input('sashes','Число створок',x.sashes??'')+select('opening','Открывание створок',{unknown:'Не проверено',fixed:'Глухое',in:'Внутрь',out:'Наружу',tilt:'Откидное',tiltTurn:'Поворотно-откидное',sliding:'Раздвижное',mixed:'Разное — указать в комментарии'},x.opening||'unknown')+input('reach','Максимальный вылет',x.reach,true)+fields;
  dialog(door?'Полотно и откосы':'Створки и откосы',fields+input('comment','Комментарий / описание створок',x.comment)+check('confirmed','Сведения проверены',x.confirmed),f=>transaction(p,()=>{
   const e={comment:value(f,'comment'),confirmed:f.elements.confirmed.checked,reveal:size(f,'reveal')};
   if(door){e.leafW=size(f,'leafW');e.leafH=size(f,'leafH');if(e.leafW>o.w||e.leafH>o.h)throw Error('Полотно не должно быть больше проёма')}
   else{const raw=value(f,'sashes');if(raw&&(!/^\d+$/.test(raw)||+raw<1||+raw>50))throw Error('Число створок: от 1 до 50');e.sashes=raw?+raw:null;e.opening=value(f,'opening');e.reach=size(f,'reach')}
   o.surveyOpening=e;
  }));
 }
 function openingDescription(o){const e=o.surveyOpening;if(!e)return'';return [e.confirmed?'Проверено':'Требует проверки',e.leafW!=null||e.leafH!=null?'полотно '+(e.leafW==null?'не измерено':m(e.leafW))+' × '+(e.leafH==null?'не измерено':m(e.leafH))+' мм':'',e.sashes?'створок '+e.sashes:'',e.opening&&e.opening!=='unknown'?'открывание '+({in:'внутрь',out:'наружу',fixed:'глухое',tilt:'откидное',tiltTurn:'поворотно-откидное',sliding:'раздвижное',mixed:'разное'})[e.opening]:'',e.reach!=null?'вылет '+m(e.reach)+' мм':'',e.reveal!=null?'откос '+m(e.reveal)+' мм':'',e.comment].filter(Boolean).join(' · ')}
 function joinEditor(p,r,o,create){
  const available=p.rooms.flatMap(t=>t===r?[]:(t.ops||[]).map((v,i)=>({t,v,i})).filter(q=>q.v.type==='door'&&!q.v.grp&&q.v.doorPurpose!=='entry'&&!S.linked(p,q.t,q.v)));
  if(!create&&!available.length)throw Error('В другом помещении пока нет свободной межкомнатной двери');
  const start=clone(p),t=S.thickness(r.walls[o.wall-1]);let proposed=null;
  const dims=key=>select('pick'+key,key==='w'?'Проверенная ширина':'Проверенная высота',{'':'Выберите значение',a:'Из выбранной комнаты',b:'Из соседней комнаты',manual:'Ввести после проверки'},'a')+input(key,key==='w'?'Ширина общего проёма':'Высота общего проёма',o[key],true);
  const body=(create?input('roomName','Название помещения','Санузел')+check('draft','Размеры новой комнаты пока неизвестны — условный контур',true)+`<details><summary>Известные размеры нового помещения</summary>${input('roomW','Длина стены с дверью',null,true)}${input('roomD','Глубина помещения',null,true)}${input('roomH','Высота помещения',null,true)}${input('offset','От начала стены до двери',null,true)}</details>`:select('other','Дверь соседнего помещения',Object.fromEntries(available.map((q,i)=>[i,q.t.name+' · стена '+q.v.wall+' · '+m(q.v.w)+' × '+m(q.v.h)+' мм'])),0))+
   '<p class="survey-difference"></p>'+(create?`<p>Общий проём: <b>${m(o.w)} × ${m(o.h)} мм</b>. Размеры взяты из выбранной двери и будут общими для двух комнат.</p><input type="hidden" name="w" value="${m(o.w)}"><input type="hidden" name="h" value="${m(o.h)}"><input type="hidden" name="pickw" value="a"><input type="hidden" name="pickh" value="a">`:dims('w')+dims('h'))+`<details><summary>Толщина общей стены</summary>${thicknessFields(t)}</details>`+
   `<p class="small">При расхождении замеров выберите проверенное значение или перемерьте. Петли и открывание берутся от первой двери и согласуются с другой стороной. Предварительный план появится до сохранения. Для неизвестной толщины зазор условный.</p><button type="button" class="btn sec" data-preview>Предварительное расположение</button><div class="survey-preview"></div>`;
  const {f}=dialog(create?'Помещение за дверью':'Соединить помещения',body,form=>{
   if(!proposed)throw Error('Сначала проверьте предварительное расположение');
   if(JSON.stringify(p)!==JSON.stringify(start))throw Error('Проект изменился. Откройте соединение заново.');
   transaction(p,()=>restore(p,proposed));UI.sel28=null;UI.peSheet=false;
  },'Подтвердить совмещение');
  const update=()=>{
   proposed=null;f.querySelector('.survey-preview').innerHTML='';
   const q=create?null:available[Number(value(f,'other'))];
   f.querySelector('.survey-difference').textContent=q?`Сейчас: ${r.name} — ${m(o.w)} × ${m(o.h)} мм; ${q.t.name} — ${m(q.v.w)} × ${m(q.v.h)} мм.`:'';
   for(const k of ['w','h']){const pick=f.elements['pick'+k];if(q&&Math.abs(o[k]-q.v[k])>.000001){pick.value='';f.elements[k].value=''}else{pick.value='a';f.elements[k].value=m(o[k])}}
   if(q){const otherT=S.thickness(q.t.walls[q.v.wall-1]);if(JSON.stringify(t)!==JSON.stringify(otherT)){
    f.querySelector('.survey-difference').textContent+=' Толщина: '+(S.known(t)?m(t.value)+' мм':'неизвестна')+' / '+(S.known(otherT)?m(otherT.value)+' мм':'неизвестна')+'. Выберите согласованный источник и размер в разделе толщины.';
    if(!f.elements.source.querySelector('option[value=""]'))f.elements.source.prepend(new Option('Выберите согласованный источник',''));f.elements.source.value='';f.elements.thickness.value='';
   }}
  };
  f.elements.other?.addEventListener('change',update);update();
  f.addEventListener('input',()=>{proposed=null;f.querySelector('.survey-preview').innerHTML=''});
  f.addEventListener('change',e=>{proposed=null;f.querySelector('.survey-preview').innerHTML='';for(const k of ['w','h'])if(e.target.name==='pick'+k){const pick=value(f,'pick'+k),q=create?null:available[Number(value(f,'other'))];f.elements[k].value=pick==='a'?m(o[k]):pick==='b'&&q?m(q.v[k]):''}});
  f.querySelector('[data-preview]').onclick=()=>{try{
   const q=clone(p),a=q.rooms.find(x=>x.id===r.id),ao=a.ops[r.ops.indexOf(o)],dimensions={w:size(f,'w',{required:true}),h:size(f,'h',{required:true})};
   for(const k of ['w','h'])if(!value(f,'pick'+k))throw Error('Выберите проверенную '+(k==='w'?'ширину':'высоту')+' или ручной ввод');
   let b,bo;
   if(create){const draft=f.elements.draft.checked,W=size(f,'roomW')??(draft?Math.max(2,dimensions.w+1):null),D=size(f,'roomD')??(draft?2:null),H=size(f,'roomH')??(draft?Math.max(2.7,dimensions.h):null),offset=size(f,'offset')??(draft?(W-dimensions.w)/2:null);
    if(!(W>0)||!(D>0)||!(H>0)||offset==null)throw Error('Введите известные размеры и отступ или включите условный контур');
    b={id:uid()+uid(),name:value(f,'roomName')||'Помещение',h:H,closed:true,walls:[{len:W,t:0},{len:D,t:90},{len:W,t:90},{len:D,t:90}],ops:[],points:[],surveyDraft:draft};
    if(hasFloors(p))b.floor=floorOf(p,r);bo={type:'door',wall:1,offset,w:dimensions.w,h:dimensions.h,hinge:'a',swing:'in'};b.ops.push(bo);q.rooms.push(b);
   }else{const item=available[Number(value(f,'other'))];b=q.rooms.find(x=>x.id===item.t.id);bo=b.ops[item.i]}
   S.join(q,a,ao,b,bo,dimensions,readThickness(f));proposed=q;
   f.querySelector('.survey-preview').innerHTML=apartmentSVG(q).replace(/id="apt"|data-view="apt"/g,'')+`<p>${b.surveyDraft?'Контур новой комнаты условный. После создания обмерьте стены, высоты и отступ двери.':'Пересечений помещений не обнаружено.'} ${S.known(readThickness(f))?'':'Зазор 100 мм условный.'}</p>`;
   f.querySelector('.survey-error').textContent='';f.querySelector('.survey-preview').scrollIntoView({block:'start'});
  }catch(e){proposed=null;f.querySelector('.survey-error').textContent=e.message}};
 }
 function floorEditor(p,r){const f=r.surveyFloor||{};dialog('Стяжка пола',select('screed','Стяжка',{unknown:'Неизвестно',yes:'Есть',no:'Нет'},f.screed||'unknown')+input('thickness','Известная толщина',f.thickness,true)+select('source','Источник толщины',{unknown:'Неизвестна',measured:'Измерено в доступном месте',document:'По документам'},f.source||'unknown')+input('comment','Комментарий',f.comment)+'<p class="small muted">Оставьте толщину пустой, если она неизвестна. Вскрывать или сверлить пол для этого не требуется.</p>',form=>transaction(p,()=>{const screed=value(form,'screed'),source=value(form,'source'),thickness=size(form,'thickness');if(thickness!=null&&(screed!=='yes'||source==='unknown'||!(thickness>0)))throw Error('Для толщины укажите наличие стяжки и источник значения');r.surveyFloor={screed,source:thickness==null?'unknown':source,thickness,comment:value(form,'comment')}}))}
 function featureEditor(p,r,existing,surface='floor'){
  const x=existing||{id:uid()+uid(),surface,kind:surface==='floor'?'step':'beam',wall:1};
  const names=Object.fromEntries(Object.entries(featureNames).filter(([k])=>x.surface==='floor'?['step','threshold','podium','level'].includes(k):['beam','box','drop','slope'].includes(k)));
  dialog('Элемент '+(x.surface==='floor'?'пола':'потолка'),select('kind','Тип',names,x.kind)+select('wall','Стена привязки',Object.fromEntries(r.walls.map((w,i)=>[i+1,'Стена '+(i+1)])),x.wall)+input('offset','От начала стены до элемента',x.offset,true)+input('width','Длина вдоль стены',x.width,true)+input('depth','Размер вглубь комнаты',x.depth,true)+input('height','Высота элемента / перепад',x.height,true)+`<details><summary>Дополнительно: уровень и привязка</summary>${input('inset','Отступ от стены',x.inset,true)}${input('level','Уровень нижней грани от пола',x.level,true)}${input('endLevel','Уровень второго края наклона от пола',x.endLevel,true)}${input('comment','Комментарий',x.comment)}</details>`+check('confirmed','Размеры и положение проверены',x.confirmed),f=>transaction(p,()=>{
   const e={id:x.id,surface:x.surface,kind:value(f,'kind'),wall:Number(value(f,'wall')),comment:value(f,'comment'),confirmed:f.elements.confirmed.checked};
   for(const k of ['offset','width','depth','height'])e[k]=size(f,k,{required:true});for(const k of ['inset','level','endLevel'])e[k]=size(f,k,{signed:k==='level'||k==='endLevel'});
   if(e.inset==null)e.inset=0;if(e.surface==='floor'&&e.level==null)e.level=0;
   if(e.surface==='ceiling'&&e.confirmed&&e.level==null)throw Error('Укажите уровень нижней грани потолочного элемента');
   if(e.kind==='slope'&&e.confirmed&&e.endLevel==null)throw Error('Укажите уровень второго края наклонного участка');
   if(!(e.width>0)||!(e.depth>0)||!(e.height>=0)||e.offset+e.width>wlen(r,e.wall-1)+.001)throw Error('Проверьте размеры и привязку к стене');
   const wall=r.walls[e.wall-1];wall.surveyKey=wall.surveyKey||uid()+uid();e.wallKey=wall.surveyKey;
   if(e.confirmed&&(wall.curve||!SurveyDocs.polygon(r,e)))throw Error('Для элемента нужна прямая стена с известной привязкой');
   if(e.confirmed&&!S.contains(geo(r).contour.slice(0,-1),SurveyDocs.polygon(r,e)))throw Error('Элемент выходит за контур помещения. Проверьте глубину и привязку');
   if(e.confirmed&&e.surface==='ceiling'&&(e.level+e.height>r.h+.001||e.endLevel!=null&&e.endLevel>r.h+.001))throw Error('Элемент выходит выше измеренного потолка');
   r.surveyFeatures=(r.surveyFeatures||[]).filter(v=>v.id!==e.id).concat(e);
  }));
 }
 function surfacesCard(r){const f=r.surveyFloor||{};return `<section class="card"><h3>Пол и потолок · детали</h3><p>Стяжка: ${{yes:'есть',no:'нет',unknown:'неизвестно'}[f.screed||'unknown']}${f.thickness!=null?' · '+m(f.thickness)+' мм':''}</p><button class="btn sec" data-survey="floor">Стяжка</button><div class="row"><button class="btn sec" data-survey="feature-floor">Ступень / порог / подиум</button><button class="btn sec" data-survey="feature-ceiling">Балка / короб / наклон</button></div>${(r.surveyFeatures||[]).map(e=>`<div class="survey-extra"><b>${txt(featureNames[e.kind])}</b> · ${e.unbound?'без привязки — выберите стену':'стена '+e.wall} · ${m(e.width)} × ${m(e.depth)} × ${m(e.height)} мм · ${e.confirmed?'проверено':'не проверено'}<div class="row"><button class="chip" data-survey="feature-edit" data-id="${txt(e.id)}">Изменить</button><button class="chip" data-survey="feature-delete" data-id="${txt(e.id)}">Удалить</button></div></div>`).join('')}</section>`}
 function electricalCard(p){const room=p.rooms.find(r=>r.id===UI.eRoom)||p.rooms[0];return `<section class="card"><h3>Электрощит и схема</h3><p class="small">Розетки, выключатели и свет — в замере комнаты и разделе ниже. Щит использует общую карточку инженерного элемента; фото схемы прикрепляйте к тому же щиту.</p><div class="row"><button class="btn" data-survey="panel" data-room="${txt(room?.id)}">Щит в помещении</button><button class="btn sec" data-survey="building-panel">Автомат в общем коридоре</button></div>${Eng.items(p).filter(e=>e.group==='power'&&['Щит','Автомат квартиры'].includes(e.type)).map(e=>`<div class="survey-extra"><b>${txt(Eng.marker(p,e)+' · '+Eng.label(e))}</b><p>${txt(e.zone||p.rooms.find(r=>r.id===e.room)?.name||'Объект')}</p><button class="chip" data-eng="edit" data-id="${e.id}">Изменить</button><button class="chip" data-eng="photo" data-id="${e.id}">Фото щита / схемы / автомата</button></div>`).join('')}</section>`}
 function photoFields(p,f,d){
  const box=document.createElement('div');box.innerHTML=select('purpose','Назначение фото',{element:'Коммуникация',node:'Необычный узел',panel:'Электрощит',scheme:'Схема щита',breaker:'Автомат квартиры'},f.purpose||'element')+input('caption','Подпись / примечание',f.caption);d.append(box);
  box.onchange=()=>{try{transaction(p,()=>{f.purpose=box.querySelector('select').value;f.caption=box.querySelector('input').value})}catch(e){toast(e.message);d.close()}};
 }
 function captureCard(r){const ph=r.photos||[],missing=r.walls.map((w,i)=>i+1).filter(i=>!ph.some(f=>f.wall===i)),p=P(),eng=Eng.inRoom(p,r),photos=p.engMedia?.photos||[],without=eng.filter(e=>!photos.some(f=>f.elements?.includes(e.id)));return `<section class="card"><h3>Проверка съёмки</h3><p>${missing.length?'Нет фото стен: '+missing.join(', '):'Фото всех стен добавлены'}</p><p class="small">Коммуникации без фото: ${without.length?without.map(e=>Eng.marker(p,e)).join(', '):'нет'}. Фото щита: ${photos.filter(f=>f.purpose==='panel').length}; схем: ${photos.filter(f=>f.purpose==='scheme').length}; автомата: ${photos.filter(f=>f.purpose==='breaker').length}; необычных узлов: ${photos.filter(f=>f.purpose==='node').length+ph.filter(f=>f.purpose==='node').length}.</p><p class="small">Для вида из окна и дополнительных ракурсов выберите общее фото, затем задайте подпись в просмотре. Фото коммуникаций, щита и схемы добавляйте в карточке элемента.</p><p class="warn">Видео в проект и ZIP пока не прикрепляется. Сохраните видео комнаты отдельно. Отметка ниже подтверждает только наличие отдельного файла.</p>${check('videoExternal','Видео комнаты сохранено отдельно',r.surveyVideoExternal).replace('name="videoExternal"','data-survey-video')}<p class="small">Вид из окна: ${ph.some(f=>f.purpose==='window')?'есть':'не отмечен'} · дополнительные ракурсы: ${ph.filter(f=>f.purpose==='extra').length}</p></section>`}
 function resolveFeatures(p){for(const r of p.rooms)for(const e of r.surveyFeatures||[]){if(!e.wallKey)continue;const i=r.walls.findIndex(w=>w.surveyKey===e.wallKey);e.unbound=i<0;if(i>=0)e.wall=i+1}}
 function validate(p){
  for(const r of p.rooms){
   for(const w of r.walls){const t=w.surveyThickness;if(t&&(!['unknown','measured','document'].includes(t.source)||t.source!=='unknown'&&(!(t.value>0)||t.value>2)))throw Error('Некорректная толщина стены')}
   const f=r.surveyFloor;if(f&&(!['unknown','yes','no'].includes(f.screed)||f.thickness!=null&&(!Number.isFinite(f.thickness)||f.thickness<=0||f.screed!=='yes'||!['measured','document'].includes(f.source))))throw Error('Некорректные сведения о стяжке');
   if(r.surveyFeatures!=null&&(!Array.isArray(r.surveyFeatures)||r.surveyFeatures.length>1000))throw Error('Повреждён список элементов пола/потолка');
   for(const e of r.surveyFeatures||[]){if(!Object.hasOwn(featureNames,e.kind)||!['floor','ceiling'].includes(e.surface)||!Number.isInteger(e.wall)||!e.unbound&&!r.walls[e.wall-1])throw Error('Повреждена привязка элемента');for(const k of ['offset','width','depth','height','inset','level','endLevel'])if(e[k]!=null&&(!Number.isFinite(e[k])||Math.abs(e[k])>1000))throw Error('Повреждён размер элемента');if(!(e.width>0)||!(e.depth>0)||!(e.height>=0)||!(e.offset>=0))throw Error('Некорректные размеры элемента')}
   for(const o of r.ops||[]){const e=o.surveyOpening;if(e)for(const k of ['leafW','leafH','reach','reveal'])if(e[k]!=null&&(!Number.isFinite(e[k])||e[k]<0||e[k]>100))throw Error('Повреждены сведения о проёме')}
  }
 }
 const baseValidate=validateBackup;
 validateBackup=function(data){baseValidate(data);for(const p of data.projects){validate(p);S.validate(p)}};
 // Existing cards stay the single editing path.
 const oldWalls=wallsCard28;
 wallsCard28=function(r){let h=oldWalls(r);h+=`<section class="card"><h3>Толщина стен</h3>${r.walls.map((w,i)=>{const t=S.thickness(w);return `<button class="btn sec wide" data-survey="wall" data-wall="${i}">Стена ${i+1}: ${S.known(t)?m(t.value)+' мм · '+sources[t.source]:'неизвестна'}</button>`}).join('')}${r.surveyDraft?'<p class="warn">Контур условный. Обмерьте все стены и высоты, уточните отступ двери.</p><button class="btn sec" data-survey="confirm-contour">Контур и дверь проверены</button>':''}</section>`;return h};
 const oldHeight=heightCard28;heightCard28=r=>oldHeight(r)+surfacesCard(r);
 const oldSettings=vSettings;vSettings=()=>oldSettings()+`<section class="card"><h3>Дальномер в веб-версии</h3><p>На iPhone в Safari используйте ручной ввод. Chrome на Android предоставляет Web Bluetooth для BLE-устройств, но совместимость протокола конкретного дальномера требует проверки. Во встроенном браузере приложения подключение может быть недоступно.</p><p class="small">Выберите поле размера и передайте значение. В новой карточке проверьте его и нажмите «Сохранить». Скрытая толщина стен и стяжки без доступа к поверхностям не измеряется. Физические приборы в этой версии не проверялись.</p></section>`;
 const oldElec=vElec;vElec=p=>electricalCard(p)+oldElec(p);
 const oldPhotos=photosCard27;photosCard27=r=>oldPhotos(r)+captureCard(r);
 const oldApartment=vApartment;vApartment=p=>oldApartment(p)+`<section class="card"><h3>Связи помещений</h3><p class="small">Выберите дверь на плане → «Добавить помещение за дверью» или «Соединить помещения». Связанные помещения перемещаются вместе. Контуры с пометкой «условный» требуют обмера.</p>${S.links(p).map(l=>{const a=S.endpoint(p,l.a),b=S.endpoint(p,l.b);return `<p>${txt(a.r?.name)} ↔ ${txt(b.r?.name)} · ${m(l.w)} × ${m(l.h)} мм · ${S.known(l.thickness)?'стена '+m(l.thickness.value)+' мм':'толщина неизвестна; условный зазор 100 мм'}</p>`}).join('')}</section>`;
 document.addEventListener('click',ev=>{const b=ev.target.closest('[data-survey]');if(!b)return;const p=P(),r=selRoom28()||RM(),o=r&&UI.sel28?.src==='op'?r.ops[UI.sel28.i]:null;if(!p)return;
  try{switch(b.dataset.survey){
   case 'wall':wallEditor(p,RM(),Number(b.dataset.wall));break;
   case 'linked-wall':wallEditor(p,r,o.wall-1);break;
   case 'opening':openingEditor(p,r,o);break;
   case 'new-room':joinEditor(p,r,o,true);break;
   case 'join':joinEditor(p,r,o,false);break;
   case 'unlink':if(confirm('Разорвать связь? Обе комнаты, двери и их размеры сохранятся.')){transaction(p,()=>p.doorLinks=S.links(p).filter(l=>l!==S.linked(p,r,o)));render()}break;
   case 'floor':floorEditor(p,RM());break;
   case 'feature-floor':featureEditor(p,RM(),null,'floor');break;
   case 'feature-ceiling':featureEditor(p,RM(),null,'ceiling');break;
   case 'feature-edit':featureEditor(p,RM(),RM().surveyFeatures.find(e=>e.id===b.dataset.id));break;
   case 'feature-delete':if(confirm('Удалить элемент?')){transaction(p,()=>RM().surveyFeatures=RM().surveyFeatures.filter(e=>e.id!==b.dataset.id));render()}break;
   case 'confirm-contour':if(confirm('Все стены, высоты и отступ общей двери проверены по замеру?')){transaction(p,()=>RM().surveyDraft=false);render()}break;
   case 'panel':Eng.editor(p,{group:'power',type:'Щит',name:'Электрощит',room:b.dataset.room,surface:'Стена'},{chooseRoom:true});break;
   case 'building-panel':Eng.editor(p,{group:'power',type:'Автомат квартиры',name:'Автомат квартиры в общем щите',room:'',zone:'Общий коридор',surface:'Без привязки'},{chooseRoom:true});break;
  }}catch(e){toast(e.message)}
 });
 document.addEventListener('change',e=>{if(e.target.matches('[data-survey-video]'))try{transaction(P(),()=>RM().surveyVideoExternal=e.target.checked)}catch(error){toast(error.message);render()}});
 return {openingCard,openingDescription,featureNames,transaction,validate,clone,dialog,input,select,size,m,txt,photoFields};
})();
window.Survey=Survey;
