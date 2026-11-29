/* One set of survey values feeds screens, SVG/PDF, DXF and text schedules. */
const SurveyDocs=(()=>{
 const S=SurveyLinks,{m}=Survey;
 const number=(r,e)=>((e.surface==='floor'?'П':'ПТ')+'-'+((r.surveyFeatures||[]).filter(x=>x.surface===e.surface).indexOf(e)+1));
 function openingBounds(r){const out=[];for(const o of r.ops||[]){if(o.type!=='door'||o.swing!=='out')continue;const a=opAt(r,o);if(!a)continue;const A=a.s.at(a.t0),B=a.s.at(a.t1),H=o.hinge==='b'?B:A,E=o.hinge==='b'?A:B,n=inwardN(r,a.s,(a.t0+a.t1)/2);for(let j=0;j<=32;j++){const angle=j*Math.PI/64;out.push([H[0]+(E[0]-H[0])*Math.cos(angle)-n[0]*a.w*Math.sin(angle),H[1]+(E[1]-H[1])*Math.cos(angle)-n[1]*a.w*Math.sin(angle)])}}return out}
 function engineeringRows(p){return Eng.items(p).map(e=>{
  const a=Eng.anchor(p,e),r=p.rooms.find(r=>r.id===e.room);
  return [Eng.marker(p,e),Eng.label(e),r?.name||e.zone||'Объект',a?.i!=null?'стена '+(a.i+1):e.surface||'Без привязки',
   e.offset!=null?'от '+(e.end?'конца':'начала')+' стены '+m(e.offset)+' мм':'',
   ...Object.entries({height:'высота',diameter:'диаметр Ø',width:'ширина',sizeH:'высота элемента',depth:'глубина',projection:'выступ',x:'X',y:'Y'}).filter(([k])=>e[k]!=null).map(([k,t])=>t+' '+m(e[k])+' мм'),
   'уровень: '+(e.base||'не указан')+(e.baseNote?' — '+e.baseNote:''),e.slope!=null?'уклон '+e.slope+'%':'',e.accuracy||'',e.status||'',e.comment||''].filter(Boolean);
 })}
 function lines(p){
  const out=['ПОДРОБНЫЙ ОБМЕР · размеры в мм','Объект: '+(p.name||''),''];
  for(const r of p.rooms){
   out.push('ПОМЕЩЕНИЕ: '+r.name+(r.surveyDraft?' · УСЛОВНЫЙ КОНТУР, требуется обмер':''));
   r.walls.forEach((w,i)=>{const t=S.thickness(w);out.push('Стена '+(i+1)+' | толщина '+(S.known(t)?m(t.value)+' мм | '+({measured:'измерена',document:'по документам'})[t.source]:'неизвестна')+(t.finish?' | '+t.finish:''))});
   const f=r.surveyFloor||{};out.push('Стяжка: '+({yes:'есть',no:'нет',unknown:'неизвестно'})[f.screed||'unknown']+' | толщина '+(f.thickness!=null?m(f.thickness)+' мм | '+(f.source==='measured'?'измерено в доступном месте':'по документам'):'неизвестна')+(f.comment?' | '+f.comment:''));
   for(const e of r.surveyFeatures||[])out.push(number(r,e)+' | '+Survey.featureNames[e.kind]+' | '+(e.confirmed?'проверено':'не проверено, на геометрию чертежа не нанесено')+' | '+(e.unbound?'без привязки':'стена '+e.wall)+' | от начала '+m(e.offset)+' | вглубь '+m(e.inset)+' | размеры '+m(e.width)+' × '+m(e.depth)+' × '+m(e.height)+' | уровень '+(e.level!=null?m(e.level):'неизвестен')+(e.endLevel!=null?' → '+m(e.endLevel):'')+(e.comment?' | '+e.comment:''));
   (r.ops||[]).forEach((o,i)=>out.push((o.type==='door'?'Дверь':'Окно')+' '+(i+1)+(o.doorPurpose==='entry'?' · входная снаружи':'')+' | стена '+o.wall+' | проём '+m(o.w)+' × '+m(o.h)+' | от начала '+(o.offset!=null?m(o.offset):'не измерено')+(o.type==='window'?' | подоконник '+(o.sill!=null?m(o.sill):'не измерен'):' | петли '+(o.hinge?hingeSide28(r,o.hinge)==='left'?'слева':'справа':'не заданы')+' | открывание '+(o.swing==='out'?'наружу':'внутрь'))+' | '+Survey.openingDescription(o)));
   for(const [i,pt] of (r.points||[]).entries())out.push(pointTag(r,i)+' | '+(ELECTRICAL[pt.type]?.name||pt.type)+' | '+(pt.wall?'стена '+pt.wall+' | от начала '+m(pt.offset):'X '+m(pt.x)+' | Y '+m(pt.y))+' | высота '+m(pt.height));
   out.push('Видео комнаты: '+(r.surveyVideoExternal?'отмечено как сохранённое отдельно':'не отмечено')+'. Видео в ZIP не включается.','');
  }
  out.push('ОБЩИЕ ДВЕРИ');
  for(const l of S.links(p)){const a=S.endpoint(p,l.a),b=S.endpoint(p,l.b);out.push(a.r.name+' ↔ '+b.r.name+' | '+m(l.w)+' × '+m(l.h)+' | '+(S.known(l.thickness)?'стена '+m(l.thickness.value)+' мм':'толщина неизвестна; зазор 100 мм УСЛОВНЫЙ'))}
  out.push('','ИНЖЕНЕРНЫЕ ЭЛЕМЕНТЫ',...engineeringRows(p).map(r=>r.join(' | ')));
  return out;
 }
 function wrap(text,width=116){const rows=[];let rest=String(text);while(rest.length>width){let n=rest.lastIndexOf(' ',width);if(n<width/3)n=width;rows.push(rest.slice(0,n));rest=rest.slice(n).trimStart()}rows.push(rest);return rows}
 function textSheets(title,rows){const expanded=rows.flatMap(s=>wrap(s)),out=[];
  for(let i=0;i<expanded.length;i+=36){let body=tx27(18,18,title+' · '+(out.length+1),{s:4.5,a:'start'});expanded.slice(i,i+36).forEach((s,j)=>body+=tx27(18,30+j*6.6,s,{s:2.8,a:'start'}));out.push({title:title+' '+(out.length+1),svg:wrapSheet27(body)})}return out;
 }
 engTable=p=>textSheets('Инженерная ведомость',engineeringRows(p).map(r=>r.join(' | ')));
 const oldSurveyText=surveyText;surveyText=p=>oldSurveyText(p)+'\r\n\r\n'+lines(p).join('\r\n');
 const oldSheets=allSheets27;
 allSheets27=p=>{const sheets=oldSheets(p).concat(textSheets('Ведомость подробного обмера',lines(p))),total=sheets.length+Math.ceil((photoRows(p).length-1)/4);return sheets.map((sheet,i)=>{let svg=sheet.svg;const numbered=/>\d+ \/ \d+<\/text>/.test(svg);svg=svg.replace(/>\d+ \/ \d+<\/text>/g,'>'+(i+1)+' / '+total+'</text>');if(!numbered)svg=svg.replace('</svg>',tx27(400,285,(i+1)+' / '+total,{s:2.8,a:'end'})+'</svg>');return{...sheet,svg}})};
 const oldPhotoSheets=engPhotoSheets;engPhotoSheets=async p=>{const photos=await oldPhotoSheets(p),start=allSheets27(p).length,total=start+photos.length;return photos.map((sheet,i)=>({...sheet,svg:sheet.svg.replace('</svg>',tx27(400,285,(start+i+1)+' / '+total,{s:2.8,a:'end'})+'</svg>')}))};
 function polygon(r,e){if(e.unbound)return null;const s=geo(r).segments[e.wall-1];if(!s||s.curve)return null;const a=s.at(e.offset/s.length),t=s.tangent(.5),n=inwardN(r,s,.5),at=(x,y)=>[a[0]+t[0]*x+n[0]*y,a[1]+t[1]*x+n[1]*y];return[at(0,e.inset||0),at(e.width,e.inset||0),at(e.width,(e.inset||0)+e.depth),at(0,(e.inset||0)+e.depth)]}
 function featurePlan(r,map){let h='';for(const e of r.surveyFeatures||[]){if(!e.confirmed)continue;const poly=polygon(r,e);if(!poly)continue;const q=poly.map(map),center=map([(poly[0][0]+poly[2][0])/2,(poly[0][1]+poly[2][1])/2]);h+=`<polygon data-survey-feature="${esc(e.id)}" points="${q.map(x=>x.join(',')).join(' ')}" fill="none" stroke="#555" stroke-width=".25" ${e.surface==='ceiling'?'stroke-dasharray="1 1"':''}/>`+tx27(center[0],center[1],number(r,e),{s:2,c:'#333'});}return h}
 const oldDrawing=roomDrawing27;roomDrawing27=function(r,G,M,k,opt){const map=q=>M(G(q));let h=oldDrawing(r,G,M,k,opt)+featurePlan(r,map);
  for(const [i,w] of r.walls.entries()){const t=S.thickness(w);if(!S.known(t))continue;const seg=geo(r).segments[i],q=seg.at(.5),n=inwardN(r,seg,.5),xy=map([q[0]-n[0]*.15,q[1]-n[1]*.15]);h+=tx27(xy[0],xy[1],'t='+m(t.value),{s:1.9})}
  if(r.surveyDraft){const q=map(geo(r).segments[0].at(.5));h+=tx27(q[0],q[1]+5,'УСЛОВНЫЙ КОНТУР',{s:2.3,c:'#a33'})}return h;
 };
 const oldElev=elevDrawing27;elevDrawing27=function(r,i,x,y,k,p){let h=oldElev(r,i,x,y,k,p),H=num(r.h)||2.7,L=wlen(r,i),left=leftIsStart27(r);const X=(off,w=0)=>x+(left?off:L-off-w)*k,Y=v=>y+(H-v)*k;
  for(const e of r.surveyFeatures||[]){if(!e.confirmed||e.unbound||e.wall!==i+1||e.level==null)continue;const xx=X(e.offset,e.width),yy=Y(e.level+e.height);h+=`<rect x="${xx}" y="${yy}" width="${e.width*k}" height="${Math.max(.15,e.height*k)}" fill="none" stroke="#555" stroke-width=".25" stroke-dasharray="1 .6"/>`+tx27(xx+e.width*k/2,yy-1,number(r,e),{s:2});if(e.kind==='slope'&&e.endLevel!=null)h+=ln27([X(e.offset),Y(e.level)],[X(e.offset+e.width),Y(e.endLevel)],.35);}
  for(const o of r.ops||[]){if(o.wall!==i+1||!o.surveyOpening?.confirmed)continue;const a=opAt(r,o);if(!a)continue;const e=o.surveyOpening,label=[e.leafW!=null?'полотно '+m(e.leafW)+'×'+m(e.leafH):'',e.sashes?'створок '+e.sashes:'',e.reveal!=null?'откос '+m(e.reveal):'',e.reach!=null?'вылет '+m(e.reach):''].filter(Boolean).join(' · ');h+=tx27(X(a.off,a.w)+a.w*k/2,Y(o.type==='door'?o.h/2:(o.sill||0)+o.h/2)+3,label,{s:1.7})}
  return h;
 };
 const oldEngDxf=engDxf;engDxf=function(p,r,D,M){oldEngDxf(p,r,D,M);if(!r)return;D.L('SURVEY_FLOOR',8);D.L('SURVEY_CEILING',4);D.L('SURVEY_WALL',7);
  for(const e of r.surveyFeatures||[]){const poly=polygon(r,e);if(!e.confirmed||!poly)continue;const layer=e.surface==='floor'?'SURVEY_FLOOR':'SURVEY_CEILING';D.poly(layer,poly.map(q=>[...M(q),0]),true);D.text(layer,M(poly[0]),65,number(r,e)+' '+Survey.featureNames[e.kind]+' '+m(e.width)+'x'+m(e.depth)+' h'+m(e.height),0)}
  r.walls.forEach((w,i)=>{const t=S.thickness(w);if(S.known(t))D.text('SURVEY_WALL',M(geo(r).segments[i].at(.5)),65,'t='+m(t.value),0)});
 };
 function elevDxf(r,i,D,x,H){D.L('SURVEY_DETAILS',8);for(const e of r.surveyFeatures||[]){if(!e.confirmed||e.unbound||e.wall!==i+1||e.level==null)continue;D.rect('SURVEY_DETAILS',x+e.offset*1000,e.level*1000,e.width*1000,e.height*1000);D.text('SURVEY_DETAILS',[x+e.offset*1000,(e.level+e.height)*1000+65],65,number(r,e)+' '+Survey.featureNames[e.kind],0);if(e.endLevel!=null)D.line('SURVEY_DETAILS',[x+e.offset*1000,e.level*1000],[x+(e.offset+e.width)*1000,e.endLevel*1000])}
  for(const o of r.ops||[])if(o.wall===i+1&&o.surveyOpening?.confirmed)D.text('SURVEY_DETAILS',[x+num(o.offset)*1000,H+160],60,Survey.openingDescription(o),0);
 }
 function photoRows(p){const rows=[['Файл в ZIP','Объект / помещение','Стена / элемент','Назначение','Подпись']];let i=0;for(const room of [...p.rooms,...(p.engMedia?[p.engMedia]:[])])for(const f of room.photos||[]){const refs=f.elements?.map(id=>Eng.items(p).find(e=>e.id===id)).filter(Boolean)||[];rows.push(['media/'+i+'-original.* / '+i+'-preview.jpg',room.id==='~eng'?'Объект':room.name,refs.length?refs.map(e=>Eng.marker(p,e)+' '+Eng.label(e)).join('; '):f.wall?'Стена '+f.wall:'Общее фото',f.purpose||'',f.caption||'']);i++}return rows}
 const csv=rows=>'\ufeff'+rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(';')).join('\r\n');
 const oldDocuments=projectDocuments;projectDocuments=async function(p){const docs=await oldDocuments(p);docs.push({path:'documents/engineering.csv',bytes:utf8(csv([['Номер','Описание и привязки'],...engineeringRows(p).map(r=>[r[0],r.slice(1).join(' | ')])]))},{path:'documents/photos.csv',bytes:utf8(csv(photoRows(p)))},{path:'documents/formats.txt',bytes:utf8('\ufeffPDF: обмерный план, развёртки, инженерная ведомость и подробный обмер — drawings.pdf. DXF: редактируемый обменный план и развёртки. IFC: обменная геометрия существующего экспортёра; дополнительные сведения полного замера находятся в JSON и ведомостях. DWG и PLA не создаются. Открытие в AutoCAD и ArchiCAD не проверялось. Видео не вложено. Фотографии: оригиналы при наличии, иначе сохранённые превью; соответствие — photos.csv и manifest.json.')});return docs};
 return {lines,engineeringRows,polygon,elevDxf,photoRows,openingBounds};
})();
window.SurveyDocs=SurveyDocs;
// Hooks are installed after the original renderer; keep the access screen intact.
if(!document.querySelector('.gate28')&&!document.getElementById('sotkaGate'))render();
