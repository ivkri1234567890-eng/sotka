/* 3.8.9-web-20261222.10 */
/* Engineering survey. Coordinates and dimensions are stored in metres. */
const Eng = (() => {
  const groups = {
    water:['Водоснабжение','ХВС, ГВС, Водорозетка, Стояк, Коллектор, Кран, Счётчик, Фильтр, Насос, Ввод, Подключение техники, Кран подачи воды на унитаз, Скважина'],
    waste:['Канализация','Вывод, Стояк, Ревизия, Трап, Слив стиральной машины, Инсталляция, Септик, Наружная сеть'],
    power:['Электрика','Розетка, Выключатель, Световой вывод, Силовой вывод, Щит, Коробка, Кабель, Канал, Заземление, Ввод'],
    data:['Слаботочные сети','Интернет, ТВ, Домофон, Сигнализация, Камера, Умный дом'],
    heat:['Отопление','Радиатор, Полотенцесушитель, Труба, Горизонтальная труба к радиатору, Горизонтальная труба к полотенцесушителю, Котёл, Коллектор, Тёплый пол, Терморегулятор, Котельная'],
    air:['Вентиляция','Шахта, Отверстие, Воздуховод, Вытяжка, Кондиционер, Трасса, Дренаж, Дымоход'],
    gas:['Газ','Труба, Кран, Счётчик, Вывод, Оборудование, Ввод'],
    sanitary:['Сантехника','Ванна, Душевая кабина, Унитаз, Инсталляция, Зеркало, Стиральная машина'],
    other:['Прочее','Короб вертикальный, Короб горизонтальный, Фальшкороб вертикальный, Фальшкороб горизонтальный, Люк, Короб, Ниша, Проходка, Отверстие, Неизвестный, Пользовательский']
  };
  const colors=['#137ab7','#855031','#de7914','#7855a3','#b94a40','#258675','#805c19','#2580a0','#586775'];
  const statuses=['Существующий','Планируемый','Демонтаж'];
  const accuracy=['Требует проверки','Измерено','Приблизительно','Расчётное'];
  const surfaces=['Стена','Пол','Потолок','Фасад','Фундамент','Участок','Без привязки'];
  const fields={meterBottom:'От пола до нижнего края счётчика',meterProjection:'От стены до самого выступающего края счётчика',xEdge:'X до ближней грани',yEdge:'Y до ближней грани',heightEdge:'От пола до нижнего края',riserEdge:'От угла до ближнего края стояка',pipeEdge:'От стены до ближайшей поверхности трубы',offset:'От угла до центра',edgeOffset:'От угла до ближнего края',height:'Высота от пола',x:'X от начала комнаты',y:'Y от начала комнаты',width:'Ширина',depth:'Глубина',sizeH:'Высота элемента',diameter:'Диаметр',projection:'Выступ',riserOffset:'От угла до оси стояка',pipeAxis:'От стены до оси трубы'};
  const pipeButtons=[
    {group:'water',type:'ХВС',title:'Холодная вода'},
    {group:'water',type:'ГВС',title:'Горячая вода'},
    {group:'waste',type:'Вывод',title:'Канализация'},
    {group:'heat',type:'Труба',title:'Труба отопления'},
    {group:'heat',type:'Полотенцесушитель',title:'Полотенцесушитель'},
    {group:'sanitary',type:'Ванна',title:'Ванна'},
    {group:'sanitary',type:'Душевая кабина',title:'Душевая кабина'},
    {group:'sanitary',type:'Унитаз',title:'Унитаз'},
    {group:'sanitary',type:'Инсталляция',title:'Инсталляция'},
    {group:'waste',type:'Слив стиральной машины',title:'Слив стиральной машины'},
    {group:'water',type:'Кран подачи воды на унитаз',title:'Кран подачи воды на унитаз'},
    {group:'gas',type:'Труба',title:'Газовая труба (стояк)'},
    {group:'other',type:'Короб вертикальный',title:'Короб вертикальный'},
    {group:'other',type:'Короб горизонтальный',title:'Короб горизонтальный / потолочный'},
    {group:'other',type:'Фальшкороб вертикальный',title:'Фальшкороб вертикальный'},
    {group:'other',type:'Фальшкороб горизонтальный',title:'Фальшкороб горизонтальный'},
    {group:'heat',type:'Горизонтальная труба к радиатору',title:'Горизонтальная труба к радиатору'},
    {group:'heat',type:'Горизонтальная труба к полотенцесушителю',title:'Горизонтальная труба к полотенцесушителю'},
    {group:'sanitary',type:'Зеркало',title:'Зеркало'},
    {group:'sanitary',type:'Стиральная машина',title:'Стиральная машина'}
  ];
  const pipeTypes={
    water:['ХВС','ГВС','Водорозетка','Стояк','Ввод','Подключение техники','Кран','Кран подачи воды на унитаз'],
    waste:['Вывод','Стояк','Наружная сеть','Слив стиральной машины'], heat:['Труба'], gas:['Труба','Ввод','Вывод'],
    air:['Воздуховод','Дренаж','Дымоход']
  };
  const horizontalType='Горизонтальная труба к радиатору';
  const isHorizontal=e=>e.group==='heat'&&[horizontalType,'Горизонтальная труба к полотенцесушителю'].includes(e.type);
  const wantsTowel=e=>e.type==='Горизонтальная труба к полотенцесушителю';
  const supportsMeter=e=>e.group==='water'&&['ХВС','ГВС','Стояк','Ввод'].includes(e.type);
  const isPipe=e=>pipeTypes[e.group]?.includes(e.type);
  const isBox=e=>e.group==='other'&&/^(Фальшкороб|Короб) (вертикальный|горизонтальный)$/.test(e.type);
  const boxMode=e=>e.boxMode||(/горизонтальный/.test(e.type)?(e.type.startsWith('Фальш')?'measured':'ceiling'):'full');
  const anchorWidth=e=>isPipe(e)?e.diameter:e.width;
  const anchorHeight=e=>isPipe(e)||isHorizontal(e)?e.diameter:e.sizeH;
  const isFixture=e=>isBox(e)||e.group==='sanitary'||e.type==='Полотенцесушитель'||(e.group==='waste'&&e.type==='Инсталляция');
  const route=e=>isHorizontal(e)?'horizontal':e.route||((e.group==='gas'&&e.type==='Труба'||e.type==='Стояк')?'vertical':e.type==='Полотенцесушитель'?'concealed':'outlet');
  const typeTitle=e=>pipeButtons.find(b=>b.group===e.group&&b.type===e.type)?.title||e.type;
  const millimetres=v=>Number((v*1000).toFixed(6));
  const formatMm=v=>String(millimetres(v)).replace('.',',');
  const id=()=>uid()+uid();
  // Marks survive sorting, deletion, copying and exporting. Never reuse a used serial.
  function items(p){
    const list=p.engineering||[];
    let next=Number.isSafeInteger(p.engineeringNextMark)&&p.engineeringNextMark>0?p.engineeringNextMark:1;
    const used=new Set();
    for(const e of list){if(Number.isSafeInteger(e.markNo)&&e.markNo>0&&!used.has(e.markNo)){used.add(e.markNo);next=Math.max(next,e.markNo+1)}else delete e.markNo;}
    for(const e of list){if(!e.markNo){while(used.has(next))next++;e.markNo=next++;used.add(e.markNo)}}
    if(list.length||p.engineeringNextMark)p.engineeringNextMark=next;
    return list;
  }
  const marker=(p,e)=>{items(p);return 'И-'+String(e.markNo||0).padStart(3,'0')};
  const opt=(v,t,cur)=>'<option value="'+esc(v)+'" '+(String(cur)===String(v)?'selected':'')+'>'+esc(t)+'</option>';
  const opts=(arr,cur)=>arr.map(v=>opt(v,v,cur)).join('');
  const tone=e=>colors[Object.keys(groups).indexOf(e.group)]||'#555';
  const label=e=>e.name||e.type;
  const roomOf=(p,e)=>p.rooms.find(r=>r.id===e.room);
  // Canonical offset remains the centre in metres for every legacy renderer.
  // Preserve a measured edge even before width is known; never invent a centre.
  function normalizeFixtureAnchor(e){
    const v={...e};
    if(isHorizontal(v)){
      v.surface='Стена';v.offsetRef='edge';v.route='horizontal';
      v.offset=Number.isFinite(v.edgeOffset)&&v.width>0?v.edgeOffset+v.width/2:null;
      v.height=Number.isFinite(v.heightEdge)&&v.diameter>0?v.heightEdge+v.diameter/2:null;
      v.pipeAxis=Number.isFinite(v.pipeEdge)&&v.diameter>0?v.pipeEdge+v.diameter/2:null;
      return v;
    }
    if(v.offsetRef!=='edge')return v;
    const w=anchorWidth(v),h=anchorHeight(v),d=isPipe(v)?v.diameter:v.depth;
    const center=(edge,size)=>Number.isFinite(edge)&&edge>=0&&size>0?edge+size/2:null;
    if(v.surface==='Стена'){
      if(isBox(v)&&v.boxPosition==='corner')v.edgeOffset=0;
      v.offset=center(v.edgeOffset,w);
    }else{
      v.x=Number.isFinite(v.xEdge)&&w>0?v.xEdge+w/2:null;
      v.y=Number.isFinite(v.yEdge)&&d>0?v.yEdge+d/2:null;
    }
    if(!isFixture(v)&&route(v)!=='vertical')v.height=center(v.heightEdge,h);
    if(route(v)==='vertical'){
      v.pipeAxis=center(v.pipeEdge,v.diameter);
      if(v.type==='Полотенцесушитель')v.riserOffset=center(v.riserEdge,v.diameter);
    }
    if(isBox(v)&&boxMode(v)==='full')v.height=0;
    return v;
  }
  // A calculated pipe is a straight span on one named wall, not a reconstruction of hidden bends.
  // Endpoint dimensions stay in their own measured records; the span is recomputed, never persisted.
  function pipeChoices(p,e){
    const entries=p.engineering||[],r=roomOf(p,e);
    return {
      risers:entries.filter(v=>v.room===e.room&&v.id!==e.id&&route(v)==='vertical'&&
        ((isPipe(v)&&['water','heat'].includes(v.group))||v.type==='Полотенцесушитель')),
      targets:[...entries.filter(v=>v.room===e.room&&v.type===(wantsTowel(e)?'Полотенцесушитель':'Радиатор')).map(v=>({id:'eng:'+v.id,label:(v.markNo?'И-'+String(v.markNo).padStart(3,'0')+' · ':'')+label(v),record:v})),
        ...(!wantsTowel(e)?(r?.rads||[]).flatMap((v,i)=>v.id!=null?[{id:'rad:'+v.id,label:'Р-'+(i+1)+' · Радиатор · стена '+v.wall,rad:v}]:[]):[])]
    };
  }
  function linkedSpan(p,e,wallIndex){
    if(!isHorizontal(e)||e.pipeMode!=='linked')return null;
    const r=roomOf(p,e),i=wallIndex==null?r?.walls.findIndex(w=>w.engKey&&w.engKey===e.wallKey):wallIndex===''?-1:Number(wallIndex);
    const seg=r&&geo(r).segments[i];
    if(!seg||seg.curve)return {error:'выберите прямую стену для соединения'};
    const matches=pipeChoices(p,e),raw=matches.risers.find(v=>v.id===e.pipeRiserId),target=matches.targets.find(v=>v.id===e.pipeTo);
    if(!raw||!target)return {error:'выберите существующие стояк и прибор в этом помещении'};
    const start=v=>v.end?seg.length-v.offset:v.offset;
    const same=v=>r.walls[i]?.engKey&&r.walls[i].engKey===v.wallKey&&v.surface==='Стена';
    const source=normalizeFixtureAnchor(raw);
    if(!same(source))return {error:'стояк и труба должны быть привязаны к одной стене'};
    const sourceOffset=source.type==='Полотенцесушитель'?source.riserOffset:source.offset;
    if(!Number.isFinite(sourceOffset)||!(source.diameter>0))return {error:'дозамерьте привязку и наружный диаметр стояка'};
    const center=source.end?seg.length-sourceOffset:sourceOffset;
    let left,right;
    if(target.rad){
      const t=target.rad;
      if(Number(t.wall)!==i+1)return {error:'радиатор и стояк находятся на разных стенах — замерьте участки отдельно'};
      if(!Number.isFinite(t.offset)||!(t.w>0))return {error:'дозамерьте привязку и ширину радиатора'};
      left=t.offset;right=t.offset+t.w;
    }else{
      const t=normalizeFixtureAnchor(target.record);
      if(!same(t))return {error:'прибор и стояк находятся на разных стенах — замерьте участки отдельно'};
      if(!Number.isFinite(t.offset)||!(t.width>0))return {error:'дозамерьте привязку и ширину прибора'};
      left=start(t)-t.width/2;right=start(t)+t.width/2;
    }
    const a=center-source.diameter/2,b=center+source.diameter/2;
    if(Math.min(a,left)<-1e-6||Math.max(b,right)>seg.length+1e-6)return {error:'проверьте привязки стояка и прибора: они выходят за стену'};
    const span=b<left?[b,left]:right<a?[right,a]:null;
    if(!span)return {error:'стояк находится за прибором или касается его; замерьте реальную трассу'};
    return {edgeOffset:e.end?seg.length-span[1]:span[0],width:span[1]-span[0],left:span[0],right:span[1]};
  }
  function normalizeForRoom(raw,r,wi,p){
    const span=p&&linkedSpan(p,raw,wi);
    const e=normalizeFixtureAnchor(span?{...raw,edgeOffset:span.edgeOffset??null,width:span.width??null}:raw);
    if(!isBox(e)||!r||e.surface!=='Стена')return e;
    e.boxMode=boxMode(e);
    const i=wi==null?r.walls.findIndex(w=>w.engKey&&w.engKey===e.wallKey):Number(wi),seg=geo(r).segments[i];
    if(!seg||e.offset==null||!(e.width>0))return e;
    const hv=measuredCornerHeights(r),h=t=>(hv[i]+(hv[(i+1)%hv.length]-hv[i])*t)/1000;
    const s=e.end?seg.length-e.offset:e.offset,lo=(s-e.width/2)/seg.length,hi=(s+e.width/2)/seg.length;
    const H=Math.min(h(lo),h(hi));
    if(boxMode(e)==='full'){e.height=0;e.sizeH=H;}
    if(boxMode(e)==='ceiling'&&e.sizeH>0)e.height=H-e.sizeH;
    return e;
  }
  // All limits are in actual millimetres along the selected straight wall.
  // Legacy centre anchors are retained; new boxes use a measured near edge.
  function boxLimits(e,r,wi=e.wallIndex){
    const seg=r&&wi!==''&&wi!=null?geo(r).segments[Number(wi)]:null;
    if(!seg)return null;
    const L=Math.round(seg.length*1000),edge=e.offsetRef==='edge',pos=edge?(e.boxPosition==='corner'?0:e.edgeOffset):e.offset;
    const a=Number.isFinite(pos)?millimetres(pos):null,w=Number.isFinite(e.width)?millimetres(e.width):null;
    const max=a==null||a<0||a>L?null:Math.floor(Math.max(0,edge?L-a:2*Math.min(a,L-a))+1e-6);
    return {length:L,anchor:a,width:w,max,remaining:max==null||w==null?null:max-w,curve:!!seg.curve,edge};
  }
  function boxDragWidth(e,r,wi,distanceMm){
    const lim=boxLimits(e,r,wi);if(!lim||lim.curve||lim.max==null||lim.max<1||!Number.isFinite(distanceMm))return null;
    const d=e.end?lim.length-distanceMm:distanceMm;
    return Math.max(1,Math.min(lim.max,Math.round(lim.edge?d-lim.anchor:2*Math.max(0,d-lim.anchor))));
  }
  function measurementTasks(p,e,wallIndex){
    const r=roomOf(p,e);e=normalizeForRoom(e,r,wallIndex,p);
    if(isHorizontal(e)){
      const i=wallIndex==null?r?.walls.findIndex(w=>w.engKey&&w.engKey===e.wallKey):wallIndex===''?-1:Number(wallIndex),seg=r&&geo(r).segments[i],ts=[],add=(field,text)=>ts.push({field,text});
      if(!seg||seg.curve)add('wallIndex','выберите прямую стену для трубы');
      if(e.pipeMode==='linked'){const span=linkedSpan(p,e,wallIndex);if(span?.error)add('pipeRiserId',span.error);}
      const xy=e.pipeMode==='linked'?[]:[['edgeOffset','от выбранного угла до ближнего торца трубы',false],['width','длину трубы вдоль стены между торцами',true]];
      for(const [k,text,positive] of [...xy,['heightEdge','от пола до нижней поверхности трубы',false],['pipeEdge','от стены до ближайшей поверхности трубы',false],['diameter','наружный диаметр трубы',true]])if(!Number.isFinite(e[k])||e[k]<(positive?1e-9:0))add(k,'измерьте '+text);
      if(seg&&e.edgeOffset+e.width>seg.length+.001)add('width','перемерьте начало и длину трубы: участок выходит за стену');
      if(seg&&e.heightEdge+e.diameter>Math.min(...measuredCornerHeights(r))/1000+.001)add('heightEdge','перемерьте высоту трубы — выше потолка');
      return ts;
    }
    const fixture=isFixture(e),pipe=isPipe(e),vertical=route(e)==='vertical',towel=e.type==='Полотенцесушитель',box=isBox(e),edgeRef=e.offsetRef==='edge';
    if(!fixture&&!pipe&&!edgeRef)return [];
    const tasks=[],add=(field,text)=>tasks.push({field,text}),known=v=>Number.isFinite(v);
    const i=wallIndex==null?r?.walls.findIndex(w=>w.engKey&&w.engKey===e.wallKey):wallIndex===''?-1:Number(wallIndex);
    const seg=r&&Number.isInteger(i)&&i>=0?geo(r).segments[i]:null;
    const corner=seg?(e.end?(i+1)%r.walls.length+1:i+1):null;
    const from=corner?'от угла '+corner:'от выбранного угла';
    const dist=edgeRef?e.edgeOffset:e.offset;
    const ref=edgeRef?'до ближнего края':fixture?'до центра прибора':'до оси трубы';
    if(!r&&(e.surface==='Стена'||fixture||vertical||!e.zone))add('room','выберите помещение');
    if(e.surface==='Стена'){
      if(!seg)add('wallIndex','выберите стену и угол отсчёта');
      if(!known(dist)||dist<0)add(edgeRef?'edgeOffset':'offset','измерьте расстояние '+from+' '+ref);
      else if(seg&&dist>seg.length+.001)add(edgeRef?'edgeOffset':'offset','перемерьте расстояние '+from+' '+ref+' — выходит за длину стены '+formatMm(seg.length)+' мм');
    }else if(fixture||vertical){
      add('surface','укажите стену для привязки оборудования');
    }else{
      if(!known(edgeRef?e.xEdge:e.x))add(edgeRef?'xEdge':'x','измерьте X от начала плана до '+(edgeRef?'ближней грани':'центра точки'));
      if(!known(edgeRef?e.yEdge:e.y))add(edgeRef?'yEdge':'y','измерьте Y от начала плана до '+(edgeRef?'ближней грани':'центра точки'));
      if(edgeRef&&!pipe&&!(e.depth>0))add('depth','измерьте размер по Y');
    }
    if(fixture){
      if(box&&seg?.curve)add('wallIndex','прямоугольный короб привяжите к прямому участку стены');
      if(!(e.width>0))add('width','измерьте ширину вдоль стены');
      if(!(e.depth>0))add('depth','измерьте глубину от стены до переднего края');
      if(!(e.sizeH>0)&&!(box&&boxMode(e)==='full'))add('sizeH',box&&boxMode(e)==='ceiling'?'измерьте вертикально от потолка до нижней грани короба':'измерьте высоту элемента от нижнего до верхнего края');
      if(seg&&known(e.offset)&&e.width>0&&(e.offset-e.width/2<-.001||e.offset+e.width/2>seg.length+.001)){
        add(edgeRef?'edgeOffset':'offset','перемерьте '+from+' '+ref+' — прибор выходит за границы стены (привязка '+formatMm(dist)+' мм, ширина '+formatMm(e.width)+' мм)');
      }
    }
    if(edgeRef&&!fixture&&!pipe){
      if(!(e.width>0))add('width','измерьте ширину элемента');
      if(!vertical&&!(e.sizeH>0))add('sizeH','измерьте высоту элемента');
    }
    if(edgeRef&&!fixture&&seg&&known(e.offset)&&anchorWidth(e)>0&&e.offset+anchorWidth(e)/2>seg.length+.001)add('edgeOffset','перемерьте отступ до ближнего края: элемент выходит за границы стены');
    if((!vertical||fixture)&&!(box&&boxMode(e)!=='measured')&&(!known(edgeRef&&!fixture?e.heightEdge:e.height)||(edgeRef&&!fixture?e.heightEdge:e.height)<0))add(edgeRef&&!fixture?'heightEdge':'height','измерьте высоту от пола '+(fixture||edgeRef?'до нижнего края':'до центра точки'));
    if(box&&boxMode(e)==='ceiling'&&known(e.height)&&e.height<0)add('sizeH','высота короба больше расстояния до потолка');
    if(fixture&&seg&&known(e.height)&&e.sizeH>0){
      const hv=measuredCornerHeights(r),at=t=>(hv[i]+(hv[(i+1)%hv.length]-hv[i])*t)/1000,center=e.end?seg.length-e.offset:e.offset,top=box&&known(center)&&e.width>0?Math.min(at((center-e.width/2)/seg.length),at((center+e.width/2)/seg.length)):Math.min(hv[i],hv[(i+1)%hv.length])/1000;
      if(e.height<0||e.height+e.sizeH>top+.002)add('height','перемерьте высоту от пола до нижнего края и высоту прибора — верх выше потолка');
    }
    if(box&&seg&&!seg.curve&&known(e.offset)&&e.width>0&&e.depth>0&&e.offset+e.width/2<=seg.length+.001&&e.offset-e.width/2>=-.001&&!boxFootprint(p,e,i))add('depth','проверьте выступ и привязку: короб выходит за контур помещения');
    if((pipe||towel&&vertical)&&!(e.diameter>0))add('diameter','измерьте наружный диаметр трубы');
    if(towel&&vertical&&(!known(e.riserOffset)||e.riserOffset<0||seg&&e.riserOffset>seg.length))add(edgeRef?'riserEdge':'riserOffset','измерьте '+from+' до '+(edgeRef?'ближнего края отдельного стояка':'оси отдельного стояка'));
    if(vertical&&(!known(e.pipeAxis)||e.pipeAxis<0))add(edgeRef?'pipeEdge':'pipeAxis','измерьте от поверхности стены до '+(edgeRef?'ближайшей поверхности трубы':'оси трубы'));
    if(supportsMeter(e)&&e.hasMeter===true){
      if(!known(e.meterBottom)||e.meterBottom<0)add('meterBottom','измерьте от пола до нижнего края счётчика');
      else if(r&&e.meterBottom>Math.min(...measuredCornerHeights(r))/1000+.001)add('meterBottom','перемерьте нижний край счётчика — выше потолка');
      if(!known(e.meterProjection)||e.meterProjection<0)add('meterProjection','измерьте максимальный выступ счётчика от стены');
    }
    return tasks;
  }
  function taskHeading(p,e,wallIndex){
    const r=roomOf(p,e),i=wallIndex==null?r?.walls.findIndex(w=>w.engKey&&w.engKey===e.wallKey):wallIndex===''?-1:Number(wallIndex);
    return [r?.name||'Помещение не выбрано',e.markNo?'И-'+String(e.markNo).padStart(3,'0'):(p.engineering||[]).some(v=>v.id===e.id)?'И-'+e.id:'Новый элемент',e.name||typeTitle(e),Number.isInteger(i)&&i>=0&&r?.walls[i]?'стена '+(i+1):null].filter(Boolean).join(' · ');
  }
  function anchor(p,e){
    const r=roomOf(p,e);e=normalizeForRoom(e,r,undefined,p);
    if(e.surface==='Без привязки')return null;
    if(!r){
      const fid=e.floor||p.floors?.[0]?.id;
      if(e.room||!e.zone||!['Фасад','Фундамент','Участок','Пол','Потолок'].includes(e.surface)||e.x==null||e.y==null||(p.displayFloor&&p.displayFloor!==fid))return null;
      return {r:null,xy:[e.x,e.y]};
    }
    if(e.surface==='Стена'){
      const i=r.walls.findIndex(w=>w.engKey&&w.engKey===e.wallKey);
      const seg=geo(r).segments[i];
      if(!seg||e.offset==null||e.offset>seg.length||seg.length<=0)return null;
      const offset=e.end?seg.length-e.offset:e.offset;
      return {r,i,offset,xy:seg.at(offset/seg.length)};
    }
    return e.x!=null&&e.y!=null?{r,xy:[e.x,e.y]}:null;
  }
  function horizontalSegment(p,raw){
    if(!isHorizontal(raw)||measurementTasks(p,raw).length)return null;
    const e=normalizeForRoom(raw,roomOf(p,raw),undefined,p),a=anchor(p,e),r=a?.r,seg=r&&geo(r).segments[a.i];if(!seg)return null;
    const d=a.offset-e.width/2,at=v=>{const q=seg.at(v/seg.length),n=inwardN(r,seg,v/seg.length);return[q[0]+n[0]*e.pipeAxis,q[1]+n[1]*e.pipeAxis]};
    return {a:at(d),b:at(d+e.width),height:e.height,diameter:e.diameter,width:e.width,wallFrom:d,r,i:a.i};
  }
  function boxFootprint(p,raw,wi){
    if(!isBox(raw))return null;
    const r=roomOf(p,raw),i=wi==null?r?.walls.findIndex(w=>w.engKey&&w.engKey===raw.wallKey):Number(wi);
    if(!r||i==null||i<0)return null;
    const e=normalizeForRoom(raw,r,i),seg=geo(r).segments[i],off=e.end?seg?.length-e.offset:e.offset;
    if(!seg||seg.curve||e.offset==null||!(e.width>0&&e.depth>0)||off-e.width/2<-.001||off+e.width/2>seg.length+.001)return null;
    const l=seg.at(Math.max(0,(off-e.width/2)/seg.length)),h=seg.at(Math.min(1,(off+e.width/2)/seg.length)),n=inwardN(r,seg,off/seg.length);
    const pts=[l,h,[h[0]+n[0]*e.depth,h[1]+n[1]*e.depth],[l[0]+n[0]*e.depth,l[1]+n[1]*e.depth]];
    const inside=q=>pointInside23(r,q)||nearestWall23(r,q)?.distance<=.001;
    for(let j=0;j<4;j++)for(let k=0;k<=10;k++){const a=pts[j],b=pts[(j+1)%4],t=k/10;if(!inside([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]))return null;}
    return pts;
  }
  function outside(p){return items(p).filter(e=>visible(p,e)&&anchor(p,e)?.r===null).map(e=>[e.x,e.y])}
  function visible(p,e){return e.visible!==false&&p.engineeringLayers?.[e.group]!==false}
  function validate(p){
    if(p.engineering==null&&!p.engMedia)return;
    if(p.engMedia?.photos?.length&&!p.engineering?.length)throw Error('У фото нет инженерных элементов');
    if(!Array.isArray(p.engineering)||p.engineering.length>10000)throw Error('Повреждён инженерный список');
    const ids=new Set();
    for(const e of p.engineering){
      if(!e||typeof e.id!=='string'||!/^[\w-]{1,80}$/.test(e.id)||ids.has(e.id)||!Object.hasOwn(groups,e.group)||typeof e.type!=='string')throw Error('Повреждён инженерный элемент');
      ids.add(e.id);
      if(e.boxMode!=null&&!['full','ceiling','measured'].includes(e.boxMode))throw Error('Повреждён вид короба');
      if(e.boxPosition!=null&&!['corner','offset'].includes(e.boxPosition))throw Error('Повреждена привязка короба');
      if(e.offsetRef!=null&&!['edge','center'].includes(e.offsetRef))throw Error('Повреждён способ привязки оборудования');
      if(e.hasMeter!=null&&typeof e.hasMeter!=='boolean')throw Error('Повреждён признак счётчика');
      if(e.pipeMode!=null&&!['linked','manual'].includes(e.pipeMode))throw Error('Повреждён способ замера трубы');
      for(const k of ['pipeRiserId','pipeTo'])if(e[k]!=null&&(typeof e[k]!=='string'||e[k].length>100))throw Error('Повреждена привязка трассы трубы');
      for(const k of [...Object.keys(fields),'slope'])if(e[k]!=null&&!Number.isFinite(e[k]))throw Error('Повреждён инженерный размер');
    }
    if(p.engMedia){
      if(p.engMedia.id!=='~eng'||!Array.isArray(p.engMedia.photos)||p.engMedia.photos.length>2000)throw Error('Повреждены инженерные фотографии');
      const used=new Set(p.rooms.flatMap(r=>(r.photos||[]).map(f=>f.id)));
      for(const f of p.engMedia.photos){
        if(!f||typeof f.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(f.id)||used.has(f.id)||!Array.isArray(f.elements)||!f.elements.length||f.elements.some(id=>!ids.has(id)))throw Error('Повреждены связи инженерного фото');
        used.add(f.id);
      }
    }
  }
  function commit(p,fn){
    const old={engineering:p.engineering?.map(e=>({...e})),engineeringNextMark:p.engineeringNextMark,engineeringLayers:p.engineeringLayers,engMedia:p.engMedia,engineering3d:p.engineering3d};
    fn();
    items(p);
    if(save())return true;
    Object.assign(p,old);return false;
  }
  let dialog, measuring, filter='', term='', onlyLoose=false;
  function list(p){
    setTimeout(fillPh27,0);
    return '<section class="card"><h3>Инженерные коммуникации</h3><button class="btn" data-eng="new">Добавить элемент</button><label class="f">Поиск<input id="eng-search" value="'+esc(term)+'"></label><label class="f">Категория<select id="eng-filter">'+opt('','Все категории',filter)+Object.entries(groups).map(([k,v])=>opt(k,v[0],filter)).join('')+'</select></label><label><input type="checkbox" id="eng-loose" '+(onlyLoose?'checked':'')+'> Без определённой привязки</label><div id="eng-results">'+rows(p)+'</div><details><summary>Слои на чертежах</summary>'+Object.entries(groups).map(([k,v])=>'<label class="eng-check"><input type="checkbox" data-layer="'+k+'" '+(p.engineeringLayers?.[k]!==false?'checked':'')+'> '+v[0]+'</label>').join('')+'</details></section>';
  }
  function rows(p){
    const matches=items(p).filter(e=>(!filter||filter===e.group)&&(!onlyLoose||!anchor(p,e))&&[label(e),e.type,e.zone,roomOf(p,e)?.name,e.comment].join(' ').toLowerCase().includes(term.toLowerCase()));
    return cards(p,matches)||'<p class="muted">Элементов по выбранным условиям пока нет.</p>';
  }
  const inRoom=(p,room)=>items(p).filter(e=>e.room===room.id);
  function roomStep(p,room,wall){
    const selected=room.walls[wall-1]?wall:0;
    const target='data-eng="new" data-room="'+esc(room.id)+'" data-wall="'+selected+'"';
    const hint=selected?'Выбрана стена '+selected+'.':'Выберите стену на плане, затем элемент: трубу, сантехнику или короб.';
    return '<section class="card"><h3>Инженерные коммуникации</h3><p class="small muted">'+hint+'</p>'+
      '<div class="pl-grid eng-presets">'+pipeButtons.map((b,i)=>'<button class="pl-btn" '+target+' data-pipe="'+i+'">'+b.title+'</button>').join('')+'</div>'+
      '<button class="chip" '+target+'>Другая коммуникация</button>'+
      cards(p,inRoom(p,room))+'</section>';
  }
  function cards(p,entries){
    return entries.map(e=>{
      const a=anchor(p,e);
      const dimensions=[];const tasks=measurementTasks(p,e);
      if(supportsMeter(e)&&e.hasMeter===true)dimensions.push('Счётчик'+(Number.isFinite(e.meterBottom)?' · низ '+formatMm(e.meterBottom)+' мм':'')+(Number.isFinite(e.meterProjection)?' · вылет '+formatMm(e.meterProjection)+' мм':''));
      if(isHorizontal(e)&&e.pipeMode==='linked'){const span=linkedSpan(p,e);if(span&&!span.error)dimensions.push('Расчётная длина '+formatMm(span.width)+' мм');}
      if(isPipe(e)||isFixture(e)||e.offsetRef==='edge'){
        if(e.offsetRef==='edge'&&e.edgeOffset!=null)dimensions.push('до ближнего края '+formatMm(e.edgeOffset)+' мм');
        else if(a?.i!=null&&e.offset!=null)dimensions.push('от угла '+(e.end?(a.i+1)%a.r.walls.length+1:a.i+1)+' — '+formatMm(e.offset)+' мм до центра (старый замер)');
        if(isBox(e))dimensions.push(boxMode(e)==='full'?'от пола до потолка':boxMode(e)==='ceiling'?'под потолком':'по высоте замера');
        if(e.height!=null)dimensions.push('от пола '+formatMm(e.height)+' мм');
        if(route(e)==='vertical')dimensions.push('стояк от пола до потолка');if(isHorizontal(e))dimensions.push(e.type.toLowerCase());
        if(e.type==='Полотенцесушитель'&&route(e)==='concealed')dimensions.push('стояк в стене / не виден');
        if(e.width!=null)dimensions.push('Ш '+formatMm(e.width)+' мм');
        if(e.depth!=null)dimensions.push('Г '+formatMm(e.depth)+' мм');
        if(e.sizeH!=null)dimensions.push('В '+formatMm(e.sizeH)+' мм');
        if(e.diameter!=null)dimensions.push('Ø '+formatMm(e.diameter)+' мм');
      }
      return '<div class="card"><b>'+esc(marker(p,e)+' · '+(e.name||typeTitle(e)))+'</b><p>'+esc([roomOf(p,e)?.name,e.zone,a?.i!=null?'стена '+(a.i+1):a?e.surface:'без определённой привязки',e.accuracy].filter(Boolean).join(' · '))+'</p>'+(dimensions.length?'<p class="small">'+esc(dimensions.join(' · '))+'</p>':'')+(e.comment?'<p class="small">'+esc(e.comment)+'</p>':'')+(tasks.length?'<div class="eng-guide"><b>Что дозамерить</b><ul>'+tasks.map(t=>'<li>'+esc(t.text)+'</li>').join('')+'</ul></div>':'')+['edit','copy','photo','camera','delete'].map((k,i)=>'<button class="btn ghost" data-id="'+esc(e.id)+'" data-eng="'+k+'">'+['Изменить','Копировать','Фото из галереи','Снять фото','Удалить'][i]+'</button>').join('')+ thumbnails(p,e)+'</div>';
    }).join('');
  }
  function thumbnails(p,e){
    return (p.engMedia?.photos||[]).filter(f=>f.elements.includes(e.id)).map(f=>'<button class="chip" aria-label="Открыть инженерное фото" data-eng-photo="'+esc(f.id)+'" data-owner="'+esc(e.id)+'"><img width="72" alt="Фото элемента" data-ph27="'+esc(f.id)+'"></button>').join('');
  }
  document.addEventListener('click',async ev=>{
    const b=ev.target.closest('[data-eng-photo]');if(!b)return;const p=P(),f=p?.engMedia?.photos.find(f=>f.id===b.dataset.engPhoto);if(!f)return;
    try{
      const record=await PHDB.get(f.id);if(!record)throw Error('Файл фотографии отсутствует на устройстве');
      const d=document.createElement('dialog');d.className='eng-dialog';const e=items(p).find(e=>e.id===b.dataset.owner);
      d.innerHTML='<h3></h3><div class="image"></div><p></p><div class="chips"><button class="chip" data-remove>Убрать из карточки</button><button class="btn" data-close>Закрыть</button></div>';
      d.querySelector('h3').textContent=label(e);d.querySelector('p').textContent=[record.name,f.ts?new Date(f.ts).toLocaleDateString('ru-RU'):''].filter(Boolean).join(' · ');
      const im=document.createElement('img');im.style.cssText='display:block;max-width:100%;max-height:55vh;object-fit:contain';im.alt='Инженерное фото';let url;
      if(record.original)url=URL.createObjectURL(record.original);
      if(record.data||url){im.src=record.data||url;d.querySelector('.image').append(im)}
      if(url){const a=document.createElement('a');a.textContent='Сохранить оригинал';a.download=record.name||'Фото';a.href=url;d.querySelector('p').append(document.createElement('br'),a)}
      d.querySelector('[data-close]').onclick=()=>d.close();d.onclose=()=>{if(url)URL.revokeObjectURL(url);d.remove()};
      d.querySelector('[data-remove]').onclick=()=>{
        if(!confirm('Убрать это фото из карточки?'))return;
        const next=p.engMedia.photos.map(x=>x.id!==f.id?x:{...x,elements:x.elements.filter(id=>id!==e.id)}).filter(x=>x.elements.length);
        if(!commit(p,()=>p.engMedia={...p.engMedia,photos:next}))return;
        if(!DB.projects.some(p=>mediaOwners(p).some(r=>r.photos?.some(ph=>ph.id===f.id))))PHDB.removeAll([f.id]).catch(storageStatus);
        d.close();render();
      };document.body.append(d);d.showModal();
    }catch(error){storageStatus(error)}
  });
  function editor(p,source,{chooseType=false,chooseRoom=false}={}){
    const e={id:id(),group:'water',type:'ХВС',surface:'Стена',room:p.rooms[0]?.id||'',status:statuses[0],accuracy:accuracy[0],base:'Чистовой',visible:true,offsetRef:source.id?'center':'edge',...source};
    if(isHorizontal(e)){e.surface='Стена';e.offsetRef='edge';e.route='horizontal';e.pipeMode=e.pipeMode||(source.id?'manual':'linked');}
    if(isBox(e)){e.boxMode=boxMode(e);e.boxPosition=e.boxPosition||'offset';e.surface='Стена';}
    if(e.wallIndex==null){
      const index=roomOf(p,e)?.walls.findIndex(w=>w.engKey&&w.engKey===e.wallKey)??-1;
      e.wallIndex=index<0?'':index;
    }
    const draft={};
    let previousMode=e.offsetRef==='edge'?'edge':'center';
    const d=document.createElement('dialog');
    dialog=d;d.className='eng-dialog eng-editor';d.setAttribute('aria-labelledby','eng-title');
    d.innerHTML='<form><h3 id="eng-title" tabindex="-1" autofocus></h3><div class="eng-plan"></div><div class="eng-fields-scroll"><div class="eng-fields"></div></div><div class="row eng-actions"><button class="btn" type="submit">Сохранить</button><button class="btn sec" type="button" data-close>Отмена</button></div></form>';
    document.body.append(d);const form=d.querySelector('form');
    function read(){
      for(const [k,v] of new FormData(form)){
        if(k in fields||k==='slope')draft[k]=v;
        else if(k==='ref')e.end=v==='end';
        else e[k]=v;
      }
      e.visible=form.elements.visible.checked;
      if(form.elements.hasMeter)e.hasMeter=form.elements.hasMeter.checked;
    }
    const originalNumber=k=>e[k]==null?'':String(k==='slope'?e[k]:millimetres(e[k]));
    const boxRecord=()=>{const q={...e};for(const k of ['edgeOffset','offset','width','depth','height','sizeH']){const raw=form.elements[k]?.value??draft[k]??originalNumber(k),v=parseNumber(raw);q[k]=Number.isFinite(v)?v/1000:null;}return q;};
    const plan=form.querySelector('.eng-plan');
    function updateBoxPlan(){
      if(!isBox(e))return;
      const r=roomOf(p,e),q=boxRecord(),l=boxLimits(q,r);
      plan.innerHTML=roomPlanPreview(q,r);
      const info=form.querySelector('[data-box-limits]'),input=form.elements.width,btn=form.querySelector('[data-box-max]');
      if(!info)return;
      const msg=!l?'Выберите стену.':l.curve?'Для прямоугольного короба выберите прямую стену.':l.max==null?'Длина стены '+l.length+' мм. Введите отступ от угла.':'Длина стены: '+l.length+' мм · максимум длины короба: '+l.max+' мм'+(l.remaining==null?'':l.remaining>=0?' · остаток '+l.remaining+' мм':' · превышение '+(-l.remaining)+' мм');
      info.textContent=msg;info.classList.toggle('box-invalid',!!l&&(l.max===null&&l.anchor!=null||l.remaining<0));
      if(input){input.setAttribute('aria-invalid',String(!!l&&l.remaining<0));input.placeholder=l?.max!=null?'до '+l.max+' мм':'Введите длину';}
      if(btn)btn.disabled=!l||l.max==null||l.max<1||l.curve;
    }
    function setBoxWidth(mm){if(mm==null||!form.elements.width)return;form.elements.width.value=String(mm);draft.width=String(mm);updateBoxPlan();}

    const parseNumber=v=>v.trim()===''?null:Number(v.trim().replace(',','.'));
    function draw(){
      const r=roomOf(p,e);
      const expanded=form.querySelector('details:not(.box-guide-details)')?.open,guideOpen=form.querySelector('.box-guide-details')?.open;
      plan.innerHTML=roomPlanPreview(e,r);
      const input=(k,t,v='')=>'<label class="f">'+t+'<input maxlength="600" name="'+k+'" value="'+esc(v??'')+'"></label>';
      const size=(k,t)=>'<label class="f">'+esc(t||fields[k])+(k==='slope'?', %':', мм')+'<input type="text" name="'+k+'" inputmode="decimal" value="'+esc(draft[k]??originalNumber(k))+'"></label>';
      const priority=p.kind==='house'?['Ввод','Скважина','Насос','Септик','Наружная сеть','Котёл','Котельная']:['ХВС','ГВС','Водорозетка','Вывод','Розетка','Радиатор'];
      const types=groups[e.group][1].split(', ').sort((a,b)=>Number(priority.includes(b))-Number(priority.includes(a)));
      if(!types.includes(e.type))types.push(e.type);
      const sel=(k,t,v)=>'<label class="f">'+t+'<select name="'+k+'">'+v+'</select></label>';
      const category=sel('group','Категория',Object.entries(groups).map(([k,v])=>opt(k,v[0],e.group)).join(''))+sel('type','Тип',opts(types,e.type));
      const room=sel('room','Помещение',opt('','Внешняя зона / не назначено',e.room)+p.rooms.map(r=>opt(r.id,r.name,e.room)).join(''));
      const wall=e.surface==='Стена', pipe=isPipe(e),fixture=isFixture(e),towel=e.type==='Полотенцесушитель',vertical=route(e)==='vertical',box=isBox(e),edgeRef=e.offsetRef==='edge',mode=boxMode(e);
      const routeField=(pipe||towel)?sel('route','Тип прокладки',towel?opt('vertical','Видимый стояк от пола до потолка',route(e))+opt('concealed','Стояк скрыт в стене / без видимой трубы',route(e)):opt('outlet','Выход из стены / локальный вывод',route(e))+opt('vertical','Вертикальная труба от пола до потолка',route(e))):'';
      let position='';
      if(wall){
        const wi=Number(e.wallIndex),corners=e.wallIndex!==''&&r?.walls[wi]?corners27(r,wi):null;
        const leftRef=corners&&leftIsStart27(r)?'start':'end',ref=e.end?'end':'start';
        const options=corners?opt(leftRef,'Левый · '+corners.left,ref)+opt(leftRef==='start'?'end':'start','Правый · '+corners.right,ref):opt('start','Начало стены',ref)+opt('end','Конец стены',ref);
        position='<div class="grid2">'+sel('wallIndex','Стена',opt('','Не выбрана',e.wallIndex)+(r?.walls||[]).map((w,i)=>opt(i,'Стена '+(i+1)+' · '+Math.round(wlen(r,i)*1000)+' мм',e.wallIndex)).join(''))+
          sel('ref','От какого угла',options)+'</div>'+
          (source.id&&!box&&!isHorizontal(e)?sel('offsetRef','Способ привязки',opt('center','Старый замер до центра / оси',e.offsetRef||'center')+opt('edge','До ближнего края',e.offsetRef||'center')):'')+
          (box?sel('boxPosition','Расположение',opt('corner','В углу — вплотную к соседней стене',e.boxPosition)+opt('offset','Отступ от угла / между углами',e.boxPosition)):'')+
          (isHorizontal(e)&&e.pipeMode==='linked'?'':edgeRef?(box&&e.boxPosition==='corner'?'<p class="small muted">Отступ = 0 мм — короб в выбранном углу.</p>':size('edgeOffset',box?'1. От выбранного угла до начала короба':'A · От угла до ближнего края')):size('offset',pipe?'A · От угла до оси трубы (старый замер)':'A · От угла до центра (старый замер)'));
      }else{
        position=(edgeRef?['xEdge','yEdge']:['x','y']).map(k=>size(k,fields[k])).join('');
      }
      const extraDiameter=!pipe&&!towel&&(e.diameter!=null||['water','waste','heat','gas','air'].includes(e.group));
      form.querySelector('h3').textContent=chooseType?'Инженерная коммуникация':(e.name||typeTitle(e));
      if(isHorizontal(e)){
        const linked=e.pipeMode==='linked',choices=pipeChoices(p,e),span=linkedSpan(p,e,e.wallIndex);
        const unknown=(id,list)=>id&&!list.some(v=>v.id===id)?opt(id,'Не найдено — выберите заново',id):'';
        const risers=choices.risers.map(v=>({id:v.id,label:(v.markNo?'И-'+String(v.markNo).padStart(3,'0')+' · ':'')+label(v)}));
        const select=(key,title,list)=>sel(key,title,opt('','Выберите',e[key])+unknown(e[key],list)+list.map(v=>opt(v.id,v.label,e[key])).join(''));
        const pos=position.replace(/A · От угла до ближнего края/g,'От выбранного угла до ближнего торца трубы');
        const manual=(chooseType?category:'')+(chooseRoom?room:'')+pos;
        form.querySelector('.eng-fields').innerHTML=manual+sel('pipeMode','Длина участка',opt('linked','Рассчитать между стояком и прибором',e.pipeMode)+opt('manual','Ввести измеренную длину',e.pipeMode))+
          (linked?select('pipeRiserId','Стояк',risers)+select('pipeTo',wantsTowel(e)?'Полотенцесушитель':'Радиатор',choices.targets)+'<p class="small" role="status">'+esc(span?.error||('Расчётная длина между ближними краями: '+formatMm(span.width)+' мм'))+'</p>':'')+
          '<div class="eng-guide"><b>Горизонтальная труба от стояка к прибору</b><svg viewBox="0 0 320 110" width="100%" aria-label="Схема замера горизонтальной трубы"><path d="M20 10V95H300 M80 15V95" fill="none" stroke="currentColor"/><path d="M80 55H218" stroke="#b94a40" stroke-width="6"/><rect x="218" y="30" width="78" height="52" fill="none" stroke="currentColor"/><path d="M80 44H218 M80 40V48 M218 40V48 M55 55V95" stroke="currentColor"/><g fill="currentColor" font-size="10"><text x="130" y="38">длина</text><text x="24" y="72">высота</text><text x="219" y="25">прибор</text><text x="63" y="12">стояк</text></g></svg><p>Прямой участок считается до ближнего края на той же стене. Изгибы, подключения сбоку и участки на разных стенах измерьте отдельно. Подачу и обратку добавьте разными элементами.</p></div>'+
          (linked?'':size('width','Длина участка вдоль стены (между торцами)'))+size('heightEdge','3. От пола до нижней поверхности трубы')+size('pipeEdge','4. От стены до ближайшей поверхности трубы')+size('diameter','5. Наружный диаметр')+
          input('direction','Назначение / подача или обратка',e.direction)+input('comment','Комментарий',e.comment)+
          '<details><summary>Дополнительно</summary>'+(!chooseType?category:'')+(!chooseRoom?room:'')+input('name','Название',e.name)+sel('accuracy','Точность',opts(accuracy,e.accuracy))+sel('status','Состояние',opts(statuses,e.status))+'<label class="eng-check"><input type="checkbox" name="visible" '+(e.visible?'checked':'')+'> Показывать на чертежах</label></details>';
        return;
      }
      form.querySelector('.eng-fields').innerHTML=(chooseType?category:'')+(chooseRoom?room:'')+(box?'':measureGuide(e,r))+position+
        routeField+(box?sel('boxMode','По высоте',opt('full','От пола до потолка',mode)+opt('ceiling','Под потолком',mode)+opt('measured','На заданной высоте / от пола',mode)):'')+
        (!box&&(!vertical||fixture)?size(edgeRef&&!fixture?'heightEdge':'height',fixture||edgeRef?'h · От пола до нижнего края':pipe?'h · От пола до оси трубы (старый замер)':'h · Высота от пола до центра'):'')+
        ((pipe||towel&&vertical)?size('diameter','Ø · Наружный диаметр трубы'):'')+
        (supportsMeter(e)?'<label class="eng-check"><input type="checkbox" name="hasMeter" '+(e.hasMeter===true?'checked':'')+'> На трубе есть счётчик воды</label>'+
          (e.hasMeter===true?size('meterBottom')+size('meterProjection'):''):'')+
        (towel&&vertical?size(edgeRef?'riserEdge':'riserOffset'):'')+(vertical?size(edgeRef?'pipeEdge':'pipeAxis'):'')+
        (fixture||edgeRef&&!pipe?size('width',box?'2. Длина короба вдоль стены':wall?'B · Ширина вдоль стены':'B · Размер по X')+(box?'<div class="box-limit" data-box-limits aria-live="polite"></div><button class="btn sec sm" type="button" data-box-max>До конца стены</button>':'')+(fixture||!wall?size('depth',box?'3. Выступ от стены в комнату':wall?'D · Глубина от стены':'D · Размер по Y'):'')+(box&&mode==='measured'?size('height','4. От пола до НИЖНЕЙ грани короба'):'')+(box&&mode==='full'?'':size('sizeH',box?(mode==='ceiling'?'4. От ПОТОЛКА до нижней грани короба':'5. Высота САМОГО короба (от низа до верха)'):'H · Высота элемента')):'')+
        (box?'<p class="small muted">'+(mode==='ceiling'?'Пример: потолок 2700 мм, низ короба 2400 мм → введите 300 мм.':mode==='measured'?'Пример: от пола до низа 400 мм, высота самого короба 300 мм → верх на 700 мм.':'Высота берётся из замера помещения.')+'</p><details class="box-guide-details"'+(guideOpen?' open':'')+'><summary>Как измерить короб — схема и пример</summary>'+measureGuide(e,r)+'</details>':'')+'<details'+(expanded?' open':'')+'><summary>Дополнительно</summary><div class="eng-fields">'+
        (chooseType?'':category)+input('name','Название',e.name)+(chooseRoom?'':room)+(box?'<p class="small muted">Привязка короба к стене, в том числе под потолком.</p>':sel('surface','Поверхность',opts(surfaces,e.surface)))+
        input('zone',p.kind==='house'?'Зона дома или участка':'Зона',e.zone)+sel('floor','Этаж зоны',opt('',e.room?'По помещению':'Первый этаж / общий уровень',e.floor)+(p.floors||[]).map(f=>opt(f.id,f.name,e.floor)).join(''))+
        (fixture||edgeRef?['projection',...(!fixture&&wall?['depth']:[])]:['width','sizeH','depth','projection']).map(k=>size(k)).join('')+(extraDiameter?size('diameter'):'')+
        sel('base','Уровень отсчёта',opts(['Чистовой','Черновой'],e.base))+input('direction','Направление',e.direction)+(e.group==='waste'?size('slope','Измеренный уклон'):'')+
        sel('accuracy','Точность',opts(accuracy,e.accuracy))+sel('status','Состояние',opts(statuses,e.status))+'<label class="eng-check"><input type="checkbox" name="visible" '+(e.visible?'checked':'')+'> Показывать на чертежах</label></div></details>'+input('comment','Комментарий',e.comment);
      if(box)updateBoxPlan();
    }
    let resize=null;
    plan.addEventListener('pointerdown',ev=>{
      if(!isBox(e)||!ev.target.closest('[data-box-resize]'))return;
      const r=roomOf(p,e),q=boxRecord(),l=boxLimits(q,r);if(!l||l.max==null||l.curve)return;
      ev.preventDefault();ev.stopPropagation();resize={id:ev.pointerId,q,r};plan.setPointerCapture?.(ev.pointerId);
    });
    plan.addEventListener('pointermove',ev=>{
      if(!resize||ev.pointerId!==resize.id)return;
      ev.preventDefault();const svg=plan.querySelector('svg'),P=planPrims(resize.r,320,150,24),w=P.walls[Number(resize.q.wallIndex)],ctm=svg?.getScreenCTM();if(!ctm||!w)return;
      const pt=svg.createSVGPoint();pt.x=ev.clientX;pt.y=ev.clientY;const v=pt.matrixTransform(ctm.inverse()),dx=w.b[0]-w.a[0],dy=w.b[1]-w.a[1],t=((v.x-w.a[0])*dx+(v.y-w.a[1])*dy)/(dx*dx+dy*dy||1);
      setBoxWidth(boxDragWidth(resize.q,resize.r,resize.q.wallIndex,t*w.len*1000));
    });
    for(const event of ['pointerup','pointercancel','lostpointercapture'])plan.addEventListener(event,ev=>{if(resize&&resize.id===ev.pointerId)resize=null;});
    form.addEventListener('input',ev=>{if(isBox(e)&&['edgeOffset','offset','width','depth','height','sizeH'].includes(ev.target.name)){draft[ev.target.name]=ev.target.value;updateBoxPlan();}});
    form.addEventListener('click',ev=>{
      if(ev.target.closest('[data-box-max]')){const q=boxRecord(),l=boxLimits(q,roomOf(p,e));setBoxWidth(l?.max);return;}
      const target=ev.target.closest('[data-eng-wall]');if(!target)return;
      ev.preventDefault();ev.stopPropagation();read();
      e.surface='Стена';e.wallIndex=Number(target.dataset.engWall);draw();
    });
    form.addEventListener('keydown',ev=>{if((ev.key==='Enter'||ev.key===' ')&&ev.target.matches('[data-eng-wall]')){ev.preventDefault();ev.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));}});
    form.onchange=ev=>{
      const key=ev.target.name;
      if(!['group','type','room','surface','wallIndex','ref','route','offsetRef','boxMode','boxPosition','hasMeter','pipeMode','pipeRiserId','pipeTo'].includes(key))return;
      read();
      if(key==='group')e.type=groups[e.group][1].split(', ')[0];
      if(key==='group'||key==='type'){delete e.route;if(isHorizontal(e)){e.surface='Стена';e.offsetRef='edge';e.route='horizontal';e.pipeMode=e.pipeMode||'linked';previousMode='edge';}if(isBox(e)){delete e.boxMode;e.boxMode=boxMode(e);e.boxPosition=e.boxPosition||'offset';e.surface='Стена';e.offsetRef='edge';previousMode='edge';}else{delete e.boxMode;delete e.boxPosition;}}
      if(key==='boxPosition'&&e.boxPosition==='corner')draft.edgeOffset='0';
      if(key==='offsetRef'){
        const w=parseNumber(draft[isPipe(e)?'diameter':'width']??originalNumber(isPipe(e)?'diameter':'width')),old=parseNumber(previousMode==='edge'?(draft.edgeOffset??originalNumber('edgeOffset')):(draft.offset??originalNumber('offset')));
        if(e.offsetRef==='edge'){draft.edgeOffset=Number.isFinite(old)&&w>0&&old>=w/2?String(Number((old-w/2).toFixed(6))):'';}
        else {draft.offset=Number.isFinite(old)&&w>0?String(Number((old+w/2).toFixed(6))):'';}
        const pairs=[['heightEdge','height',isPipe(e)?'diameter':'sizeH'],['riserEdge','riserOffset','diameter'],['pipeEdge','pipeAxis','diameter'],['xEdge','x',isPipe(e)?'diameter':'width'],['yEdge','y',isPipe(e)?'diameter':'depth']];
        for(const [edge,center,dim] of pairs){if(edge==='heightEdge'&&isFixture(e))continue;const size=parseNumber(draft[dim]??originalNumber(dim)),v=parseNumber(draft[e.offsetRef==='edge'?center:edge]??originalNumber(e.offsetRef==='edge'?center:edge));const n=e.offsetRef==='edge'?v-size/2:v+size/2;draft[e.offsetRef==='edge'?edge:center]=Number.isFinite(v)&&size>0&&n>=0?String(Number(n.toFixed(6))):'';}
        previousMode=e.offsetRef;
      }
      if(key==='room'){e.wallIndex='';delete e.wallKey}
      if(key==='ref'&&e.wallIndex!==''&&roomOf(p,e)){
        const distance=parseNumber(draft.offset??originalNumber('offset')),length=millimetres(wlen(roomOf(p,e),Number(e.wallIndex)));
        if(e.offsetRef==='edge'){const edge=parseNumber(draft.edgeOffset??originalNumber('edgeOffset')),w=parseNumber(draft[isPipe(e)?'diameter':'width']??originalNumber(isPipe(e)?'diameter':'width'));draft.edgeOffset=Number.isFinite(edge)&&w>0&&edge+w<=length?String(Number((length-edge-w).toFixed(6))):'';}
        else if(Number.isFinite(distance)&&distance>=0&&distance<=length)draft.offset=String(Number((length-distance).toFixed(6)));
        const rk=e.offsetRef==='edge'?'riserEdge':'riserOffset',riser=parseNumber(draft[rk]??originalNumber(rk)),dia=e.offsetRef==='edge'?parseNumber(draft.diameter??originalNumber('diameter')):0;if(Number.isFinite(riser)&&riser>=0&&Number.isFinite(dia)&&riser+dia<=length)draft[rk]=String(Number((length-riser-dia).toFixed(6)));
      }
      draw();
    };
    form.addEventListener('focusin',ev=>{measuring=Object.hasOwn(fields,ev.target.name)?ev.target:null});
    form.onsubmit=ev=>{
      ev.preventDefault();read();
      let record={...e};
      if(!supportsMeter(record)){delete record.hasMeter;delete record.meterBottom;delete record.meterProjection;}
      if(!isHorizontal(record)){delete record.pipeMode;delete record.pipeRiserId;delete record.pipeTo;}
      if(isPipe(record)||isHorizontal(record)||record.type==='Полотенцесушитель')record.route=route(record);
      for(const [k,v] of Object.entries(draft)){
        if(v===originalNumber(k))continue;
        const n=parseNumber(v);
        record[k]=n==null?null:n/(k==='slope'?1:1000);
      }
      if(!record.hasMeter){delete record.meterBottom;delete record.meterProjection;}
      if(isHorizontal(record)&&record.pipeMode==='linked'){delete record.width;delete record.edgeOffset;}
      const invalid=[...Object.keys(fields),'slope'].find(k=>record[k]!=null&&(!Number.isFinite(record[k])||Math.abs(record[k])>10000||(!['x','y','slope','height'].includes(k)&&record[k]<0)));
      if(invalid){alert('Уточните поле «'+(fields[invalid]||'Уклон')+'»: введите допустимое число в мм');form.elements[invalid]?.focus();return}
      if(source.id&&source.offsetRef!=='edge'&&record.offsetRef==='edge')record.legacyCenterMeasurements={...source.legacyCenterMeasurements,...Object.fromEntries(['offset','height','x','y','riserOffset','pipeAxis'].filter(k=>source[k]!=null).map(k=>[k,source[k]]))};
      record=normalizeFixtureAnchor(record);
      if(isBox(record)&&boxMode(record)==='full'){record.height=0;delete record.sizeH;}
      if(isBox(record)&&boxMode(record)==='ceiling')delete record.height;
      const r=roomOf(p,e),wall=e.wallIndex!==''&&e.wallIndex!=null?r?.walls[Number(e.wallIndex)]:null;
      if(isBox(record)){const lim=boxLimits(record,r,e.wallIndex);if(lim&&(lim.curve||lim.anchor!=null&&(lim.max==null||lim.width>lim.max+.001))){updateBoxPlan();alert(lim.curve?'Выберите прямую стену.':'Короб не помещается: длина стены '+lim.length+' мм, доступно '+(lim.max??0)+' мм. Уточните отступ или длину.');form.elements[lim.curve?'wallIndex':lim.max==null?(record.offsetRef==='edge'?'edgeOffset':'offset'):'width']?.focus();return;}}
      const tasks=measurementTasks(p,record,e.wallIndex===''?-1:Number(e.wallIndex));
      if(tasks.length&&!confirm(taskHeading(p,record,e.wallIndex)+'\n\nЧто дозамерить:\n• '+tasks.map(t=>t.text).join('\n• ')+'\n\nСохранить как черновик?')){
        const field=form.elements[tasks[0].field];if(field?.focus)field.focus();return;
      }
      const previousKey=wall?.engKey;
      if(e.surface==='Стена'&&wall){wall.engKey=previousKey||id();record.wallKey=wall.engKey}else delete record.wallKey;
      delete record.wallIndex;record.date=record.date||new Date().toISOString();
      if(commit(p,()=>{p.engineering=items(p).some(v=>v.id===record.id)?items(p).map(v=>v.id===record.id?record:v):items(p).concat(record)})){d.close();render()}else if(wall&&!previousKey)delete wall.engKey;
    };
    d.onclose=()=>{measuring=null;dialog=null;d.remove()};d.querySelector('[data-close]').onclick=()=>d.close();draw();d.showModal();
  }
  document.addEventListener('click',ev=>{
    const b=ev.target.closest('[data-eng]'),p=P();if(!b||!p)return;
    const e=items(p).find(x=>x.id===b.dataset.id),action=b.dataset.eng;
    if(action==='new'){
      const room=p.rooms.find(r=>r.id===b.dataset.room);
      const preset=pipeButtons[b.dataset.pipe];
      const wall=Number(b.dataset.wall)||(room&&preset?defWall28(room,'socket'):0);
      const source=room?{room:room.id,wallIndex:room.walls[wall-1]?wall-1:''}:{};
      if(preset)Object.assign(source,{group:preset.group,type:preset.type,end:!leftIsStart27(room)});
      editor(p,source,{chooseType:!preset,chooseRoom:!room});return;
    }
    if(!e)return;
    if(action==='edit'){editor(p,e);return}
    if(action==='photo'||action==='camera'){Eng.pick(p,e,action==='camera'?'camera':'gallery');return}
    if(action==='delete'&&!confirm('Удалить инженерный элемент?'))return;
    const oldPhotos=(p.engMedia?.photos||[]).map(f=>f.id);
    const copy={...e,id:id(),date:new Date().toISOString()};delete copy.markNo;
    if(!commit(p,()=>{
      p.engineering=action==='copy'?items(p).concat(copy):items(p).filter(x=>x!==e);
      if(p.engMedia)p.engMedia={...p.engMedia,photos:p.engMedia.photos.map(f=>({...f,elements:action==='copy'&&f.elements.includes(e.id)?f.elements.concat(copy.id):action==='delete'?f.elements.filter(k=>k!==e.id):f.elements})).filter(f=>f.elements.length)};
    }))return;
    if(action==='delete'){const used=new Set(DB.projects.flatMap(p=>mediaOwners(p).flatMap(r=>(r.photos||[]).map(f=>f.id))));const unused=oldPhotos.filter(id=>!used.has(id));if(unused.length)PHDB.removeAll(unused).catch(storageStatus)}
    render();
  });
  document.addEventListener('input',ev=>{
    if(ev.target.id==='eng-search')term=ev.target.value;
    else if(ev.target.id==='eng-filter')filter=ev.target.value;
    else if(ev.target.id==='eng-loose')onlyLoose=ev.target.checked;
    else return;
    document.getElementById('eng-results').innerHTML=rows(P());fillPh27();
  });
  document.addEventListener('change',ev=>{
    const p=P(),k=ev.target.dataset.layer;
    if(p&&k&&Object.hasOwn(groups,k)){commit(p,()=>p.engineeringLayers={...p.engineeringLayers,[k]:ev.target.checked});render()}
  });
  // Actual room geometry stays visible while the measurement form scrolls.
  function roomPlanPreview(e,r){
    if(!r?.walls?.length)return '<p class="small muted">Выберите помещение для отображения плана.</p>';
    const P=planPrims(r,320,150,24),wi=e.wallIndex===''||e.wallIndex==null?-1:Number(e.wallIndex);
    const selected=e.surface==='Стена'?P.walls[wi]:null;
    let svg='<svg viewBox="0 0 320 150" aria-label="План помещения, выбор стены">';
    if(P.closed)svg+='<path d="'+pathData(P.contour)+' Z" fill="var(--line)" opacity=".35"/>';
    for(const w of P.walls){
      const active=selected===w,stroke=active?'var(--acc)':'var(--ink)';
      svg+='<path d="'+pathData(w.path)+'" fill="none" stroke="'+stroke+'" stroke-width="'+(active?6:3)+'" stroke-linecap="round"/>';
    }
    P.ops.forEach(op=>svg+='<g pointer-events="none">'+openingSVG(op,true)+'</g>');
    for(const w of P.walls){
      const active=selected===w,x=w.mid[0]-w.nx*12,y=w.mid[1]-w.ny*12;
      svg+='<g data-eng-wall="'+w.i+'" role="button" tabindex="0" aria-label="Стена '+(w.i+1)+'" aria-pressed="'+active+'" style="cursor:pointer"><path d="'+pathData(w.path)+'" fill="none" stroke="transparent" stroke-width="20"/><circle cx="'+x+'" cy="'+y+'" r="10" fill="'+(active?'var(--acc)':'var(--surface)')+'" stroke="var(--acc)"/><text x="'+x+'" y="'+y+'" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="700" fill="'+(active?'var(--acc-ink)':'var(--ink)')+'" pointer-events="none">'+(w.i+1)+'</text></g>';
    }
    const n=r.walls.length,corner=selected?(e.end?(wi+1)%n:wi):-1;
    if(isBox(e)&&selected){
      const l=boxLimits(e,r,wi),seg=geo(r).segments[wi];
      if(l&&!l.curve&&l.max!=null&&l.max>0){
        const width=Math.min(l.max,Math.max(0,l.width||0)),start=l.edge?l.anchor:l.anchor-width/2,end=l.edge?start+width:l.anchor+width/2;
        const pos=d=>P.T(seg.at(Math.max(0,Math.min(1,(e.end?l.length-d:d)/l.length)))),A=pos(start),B=pos(end),dep=Number.isFinite(e.depth)&&e.depth>0?e.depth*P.s:6;
        const inner=q=>[q[0]-selected.nx*dep,q[1]-selected.ny*dep],C=inner(B),D=inner(A);
        const h=[B[0]-selected.nx*15,B[1]-selected.ny*15];
        svg+='<polygon points="'+[A,B,C,D].map(q=>q.join(',')).join(' ')+'" fill="#ff9a4055" stroke="#e0620d" stroke-width="1.5" pointer-events="none"/><line x1="'+B[0]+'" y1="'+B[1]+'" x2="'+h[0]+'" y2="'+h[1]+'" stroke="#e0620d" stroke-width="2" pointer-events="none"/><g data-box-resize="1" style="touch-action:none;cursor:ew-resize" aria-label="Потяните вдоль стены, чтобы изменить длину"><circle cx="'+h[0]+'" cy="'+h[1]+'" r="15" fill="#e0620d" stroke="#fff" stroke-width="2"/><text x="'+h[0]+'" y="'+h[1]+'" text-anchor="middle" dominant-baseline="central" fill="#fff" font-size="15" pointer-events="none">↔</text></g>';
      }
    }
    P.sp.slice(0,P.closed?n:P.sp.length).forEach((q,i)=>{let dx=q[0]-160,dy=q[1]-75,l=Math.hypot(dx,dy)||1;svg+='<g pointer-events="none"><circle cx="'+q[0]+'" cy="'+q[1]+'" r="'+(i===corner?5:2.5)+'" fill="'+(i===corner?'var(--ok)':'var(--ink)')+'"/><text x="'+(q[0]+dx/l*13)+'" y="'+(q[1]+dy/l*13)+'" dominant-baseline="central" text-anchor="middle" fill="var(--ink)" font-size="9">у'+(i+1)+'</text></g>';});
    return '<div class="eng-plan-caption"><b>'+esc(r.name||'Помещение')+'</b> · '+(selected?'Стена '+(wi+1)+' · от угла '+(corner+1)+' · '+Math.round(selected.len*1000)+' мм':'Нажмите на нужную стену')+'</div>'+svg+'</svg>'+(isBox(e)&&selected?'<p class="eng-box-tip">'+(svg.includes('data-box-resize')?'Потяните оранжевый кружок вдоль стены — изменится длина. Точный размер проверьте дальномером.':'Введите отступ от угла или выберите короб в углу — появится ручка.')+'</p>':'');
  }
  // A schematic, not measured geometry: letters match the actual record fields.
  function measureGuide(e,r){
    const fixture=isFixture(e),pipe=isPipe(e),towel=e.type==='Полотенцесушитель',vertical=route(e)==='vertical',wall=e.surface==='Стена',edgeRef=e.offsetRef==='edge',box=isBox(e),rectangle=fixture||edgeRef&&!pipe;
    if(!wall)return '<div class="eng-guide"><b>Как замерять</b><p>Укажите X и Y от начала плана до '+(edgeRef?'ближних граней элемента и его размеры':'центра точки (старый замер)')+'. Выберите поверхность и высоту от пола.</p></div>';
    const wi=Number(e.wallIndex),corners=e.wallIndex!==''&&r?.walls[wi]?corners27(r,wi):null,start=corners?(e.end?(leftIsStart27(r)?corners.right:corners.left):(leftIsStart27(r)?corners.left:corners.right)):null,right=!!corners&&(e.end===leftIsStart27(r)),origin=right?294:26;
    if(box){
      const mode=boxMode(e),from=right?286:34,x=e.boxPosition==='corner'?(right?190:34):112,w=96,top=mode==='full'||mode==='ceiling'?34:81,bottom=mode==='full'?142:mode==='ceiling'?71:113,near=right?x+w:x;
      const line=(x1,y1,x2,y2,n,tx,ty)=>'<path d="M'+x1+' '+y1+'L'+x2+' '+y2+'" stroke="#e0620d" stroke-width="1.6" marker-start="url(#box-arrow)" marker-end="url(#box-arrow)"/><text x="'+tx+'" y="'+ty+'" text-anchor="middle" font-size="12" font-weight="700" fill="#e0620d">'+n+'</text>';
      return '<div class="eng-guide"><b>Как замерять короб · '+(corners?'стена '+(wi+1):'выберите стену')+'</b><svg role="img" aria-label="Вид стены и вид сверху с размерными стрелками" viewBox="0 0 320 260" xmlns="http://www.w3.org/2000/svg"><defs><marker id="box-arrow" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L8 4L0 8Z" fill="#e0620d"/></marker></defs><g fill="currentColor" font-size="11"><text x="34" y="17">Вид стены прямо</text><text x="286" y="28" text-anchor="end">Потолок</text><path d="M34 34H286V142H34Z" fill="none" stroke="currentColor" opacity=".55"/><rect x="'+x+'" y="'+top+'" width="'+w+'" height="'+(bottom-top)+'" fill="#ff9a4039" stroke="#e0620d" stroke-width="2"/><text x="286" y="156" text-anchor="end">Пол · 0</text>'+(mode==='full'?'<text x="'+(x+w/2)+'" y="90" text-anchor="middle">Пол–потолок</text>':mode==='ceiling'?line(x+w+13,34,x+w+13,bottom,'4',x+w+25,(34+bottom)/2):line(x+w+13,bottom,x+w+13,142,'4',x+w+25,(bottom+142)/2)+line(x-12,top,x-12,bottom,'5',x-24,(top+bottom)/2))+'<text x="34" y="176">Вид сверху</text><path d="M34 198H286" stroke="currentColor" stroke-width="3"/><rect x="'+x+'" y="198" width="'+w+'" height="30" fill="#ff9a4039" stroke="#e0620d" stroke-width="2"/><circle cx="'+from+'" cy="198" r="3" fill="var(--ok)"/>'+ (from===near?'<text x="'+(from+(right?-18:18))+'" y="190" text-anchor="middle" fill="#e0620d">1 = 0</text>':line(from,188,near,188,'1',(from+near)/2,184))+line(x,242,x+w,242,'2',x+w/2,255)+line(x+w+13,198,x+w+13,228,'3',x+w+24,217)+'</g></svg><p><b>1.</b> От выбранного угла до начала короба (0, если вплотную к углу). <b>2.</b> Длина вдоль стены от края до края. <b>3.</b> От поверхности стены до передней грани.</p><p>'+(mode==='full'?'Высоту вводить не нужно: она берётся из замера помещения.':mode==='ceiling'?'<b>4.</b> Поставьте дальномер на нижнюю грань короба и измерьте вертикально до потолка. Например, потолок 2700 мм, короб опускается на 300 мм: введите 300, не 2400.':'<b>4.</b> От пола до нижнего края (например, 400 мм). <b>5.</b> Высота самого короба между нижней и верхней гранями (например, 300 мм). Верх получится 700 мм от пола.')+'</p></div>';
    }
    const element=rectangle?'<rect x="116" y="62" width="88" height="54" rx="5" fill="#ff9a402b" stroke="currentColor" stroke-width="2"/><path d="M116 55v-7h88v7 M110 62h-8v54h8" stroke="#f49343" fill="none"/><text x="160" y="43" text-anchor="middle">B · ширина</text><text x="96" y="88" text-anchor="end">H</text>':vertical?'<path d="M160 27V145" stroke="#f49343" stroke-width="6"/><circle cx="160" cy="92" r="5" fill="#fff" stroke="#f49343"/>':'<circle cx="160" cy="94" r="10" stroke="#f49343" stroke-width="3" fill="none"/>';
    const y=rectangle?116:edgeRef&&!vertical?104:94,showHeight=(!vertical||fixture)&&!(box&&boxMode(e)!=='measured'),anchorX=edgeRef?(rectangle?(right?204:116):(right?170:150)):160;
    return '<div class="eng-guide"><b>Как замерять · '+(corners?'стена '+(wi+1):'выберите стену')+'</b><svg role="img" aria-label="Схема замера от выбранного угла" viewBox="0 0 320 166" xmlns="http://www.w3.org/2000/svg"><g fill="currentColor" font-size="11"><path d="M26 26H294V145H26Z" stroke="currentColor" opacity=".45" fill="none"/><path d="M26 145H294" stroke="currentColor" stroke-width="2"/><text x="160" y="160" text-anchor="middle">пол · 0</text><text x="'+origin+'" y="17" text-anchor="'+(right?'end':'start')+'">угол '+(start??'отсчёта')+'</text><circle cx="'+origin+'" cy="26" r="4" fill="#f49343"/>'+element+(towel&&vertical?'<path d="M218 26V145" stroke="#f49343" stroke-width="4"/><text x="222" y="38">стояк</text>':'')+'<path d="M'+origin+' 31V' +(rectangle?128:52)+' H'+anchorX+' V'+y+'" fill="none" stroke="#f49343" stroke-dasharray="4 3"/><text x="'+((origin+anchorX)/2)+'" y="'+(rectangle?124:47)+'" text-anchor="middle">A · отступ</text>'+(showHeight?'<path d="M215 '+y+'H238V145H215" stroke="#f49343" fill="none"/><text x="244" y="'+((y+145)/2)+'">h</text>':'<text x="178" y="39">стояк</text>')+'</g></svg><p><b>A</b> — от выбранного угла вдоль стены до '+(edgeRef?(fixture?'ближнего края прибора':'ближнего края элемента'):fixture?'центра прибора':'оси / центра точки')+'. '+(showHeight?'<b>h</b> — от пола до '+(fixture||edgeRef?'нижнего края':'центра')+'. ':'')+(rectangle?'<b>B</b> — ширина вдоль стены, <b>H</b> — высота элемента, <b>D</b> — глубина от стены до переднего края. ':'')+(pipe||towel&&vertical?'<b>Ø</b> — наружный диаметр трубы. ':'')+(towel&&vertical?'Отдельно измерьте расстояние вдоль стены от выбранного угла до '+(edgeRef?'ближнего края стояка':'оси стояка')+' (не до полотенцесушителя). ':'')+(vertical?'Для стояка измерьте от стены до '+(edgeRef?'ближайшей поверхности трубы':'центра трубы')+'; высота берётся от пола до потолка.':'')+'</p>'+(fixture||vertical?'<svg role="img" aria-label="Вид сверху: глубина от стены" viewBox="0 0 320 72" xmlns="http://www.w3.org/2000/svg"><g fill="currentColor" font-size="11"><path d="M26 12H294" stroke="currentColor" stroke-width="4"/><text x="28" y="9">стена · вид сверху</text>'+(fixture?'<rect x="116" y="14" width="88" height="42" rx="3" fill="#ff9a402b" stroke="currentColor"/><path d="M216 14h10v42h-10" stroke="#f49343" fill="none"/><text x="232" y="38">D</text>':'<circle cx="160" cy="45" r="10" stroke="#f49343" stroke-width="2" fill="none"/><path d="M175 12h14v'+(edgeRef?23:33)+'h-14" stroke="#f49343" fill="none"/><text x="194" y="30">'+(edgeRef?'до края':'до оси')+'</text>')+'</g></svg>':'')+(box?'<p><b>Короб:</b> вплотную к углу — A = 0; иначе измерьте A до края. B — длина вдоль стены, D — выступ в комнату. '+(boxMode(e)==='full'?'Высота берётся от пола до потолка.':boxMode(e)==='ceiling'?'Измерьте высоту короба под потолком.':'Измерьте низ от пола и высоту короба.')+'</p>':'')+'<p class="small muted">Нажмите на нужное поле, затем измерьте дальномером или введите значение в мм.</p></div>';
  }

  function measure(v){
    if(!dialog?.open)return false;
    if(measuring===document.activeElement&&measuring&&Number.isFinite(v)&&v>0){measuring.value=String(Math.round(v*1000));measuring.dispatchEvent(new Event('input',{bubbles:true}));toast('Замер записан в активное поле, мм')}
    else toast('Выберите поле размера в миллиметрах');
    return true;
  }
  return {groups,pipeButtons,horizontalType,isHorizontal,horizontalSegment,linkedSpan,pipeChoices,isPipe,supportsMeter,isFixture,isBox,boxMode,anchorWidth,normalizeForRoom,boxFootprint,route,items,inRoom,anchor,outside,visible,label,marker,tone,formatMm,list,roomStep,editor,measure,measureGuide,roomPlanPreview,boxLimits,boxDragWidth,measurementTasks,taskHeading,normalizeFixtureAnchor,validate};
})();
