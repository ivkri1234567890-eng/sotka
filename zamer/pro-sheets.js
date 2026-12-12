/* Обмерные листы СПДС: план помещения и развёртки стен.
   Модель рисунка одна для всех выходов: SVG (экран), PDF (вектор), DXF (слои).
   Модуль чистый: получает готовую геометрию, ничего не знает про состояние приложения.
   Подключение: <script src="pro-sheets.js"></script>

   Вход:
     { project:{name,client,date,master,company}, sheetNo, totalSheets,
       room:{ name, pts:[[x,y],...], edges:[{len,curve}], heights:[мм,...],
              openings:[{type,edge,offset,w,h,sill}], points:[{type,edge,offset,height}] },
       scale:50, sheet:'A3'|'A4' }
   Координаты помещения — метры, листа — миллиметры, начало в левом верхнем углу. */
(function () {
  'use strict';
  const LAYER = { WALL: 'WALLS_INNER', HATCH: 'WALLS_HATCH', DIM: 'DIMENSIONS', OPEN: 'OPENINGS', MEP: 'ENGINEERING', H: 'HEIGHTS', TEXT: 'TEXT' };
  const INK = { wall: '#111', dim: '#333', thin: '#555', note: '#444', faint: '#888' };
  const RELEASE='3.8.2-web-20261212.1';
  const W_WALL = 0.95, W_DIM = 0.16, W_THIN = 0.16;

  /* ---------- служебное ---------- */
  const r1 = v => Math.round(v * 10) / 10;
  const fmt = (v, d) => v.toFixed(d == null ? 0 : d).replace('.', ',');
  const SIZES = { A4: [297, 210], A3: [420, 297], A2: [594, 420] };

  const names = {socket:'Розетка',socket2:'Двойная розетка',socket3:'Тройная розетка',socket4:'Четверная розетка',socket_power:'Силовая розетка',output:'Электровывод',thermostat:'Терморегулятор тёплого пола',switch:'Выключатель',switch_pass:'Проходной выключатель',chandelier:'Люстра',light:'Светильник',spot:'Точечный светильник',walllamp:'Бра',panel:'Электрощит',lan:'Интернет-розетка',tv:'ТВ-розетка',water_c:'Холодная вода',water_h:'Горячая вода',sewer:'Канализация',radiator:'Радиатор',pipe:'Труба',door:'Дверь',window:'Окно',ac:'Кондиционер',power:'Электрика',water:'Водоснабжение',shaft:'Вентиляционная шахта',niche:'Ниша',hole:'Отверстие',riser:'Стояк'};
  const pointName = p => p.group==='gas'&&p.type==='Труба'?'Газовая труба':names[p.type] || (/^[a-z_0-9]+$/i.test(p.type || '') ? 'Инженерная точка' : p.type) || 'Инженерная точка';
  const isBox=p=>p.group==='other'&&/^(Фальшкороб|Короб) (вертикальный|горизонтальный)$/.test(p.type);
  const isFixture=p=>isBox(p)||p.group==='sanitary'||p.type==='Полотенцесушитель'||(p.group==='waste'&&p.type==='Инсталляция');
  const route=p=>p.route||((p.group==='gas'&&p.type==='Труба'||p.type==='Стояк')?'vertical':p.type==='Полотенцесушитель'?'concealed':'outlet');
  const pipeMark=p=>p.mark+(p.diameter>0?' Ø'+mm(p.diameter):'')+(route(p)==='vertical'?' стояк'+(p.riserOffset!=null?' '+mm(p.riserOffset):''):'');
  const isTowel=p=>p.type==='Полотенцесушитель';
  const riserLabel=p=>p.group==='gas'?'Газовая труба (0–потолок)':isTowel(p)?'Стояк полотенцесушителя':'Стояк';
  const riserMark=p=>p.mark+(p.diameter>0?' Ø'+mm(p.diameter):'')+' '+riserLabel(p);
  const fixtureMark=p=>p.mark+(isTowel(p)?' Полотенцесушитель'+(route(p)==='concealed'?' (стояк в стене)':''):'');
  const pointDetails=p=>pointName(p)+(isBox(p)?(p.boxMode==='full'?' (пол–потолок)':p.boxMode==='ceiling'?' (под потолком)':''):route(p)==='vertical'?' (стояк)':isTowel(p)?' (стояк в стене)':'');
  const equipmentSize=p=>[isFixture(p)?[p.width,p.depth,p.sizeH].map(mm).join('×'):'',p.diameter>0?'Ø'+mm(p.diameter):''].filter(Boolean).join(' / ')||'—';
  const mm = v => v == null || !Number.isFinite(Number(v)) ? '—' : Math.round(Number(v)*1000);
  const fitText = (v,w,fs) => Math.min(fs, (w-2)/Math.max(1,String(v).length*.65));
  function bbox(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
  }
  function centroid(pts) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length], f = p[0] * q[1] - q[0] * p[1];
      a += f; cx += (p[0] + q[0]) * f; cy += (p[1] + q[1]) * f;
    }
    a *= 0.5;
    if (Math.abs(a) < 1e-9) return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    return [cx / (6 * a), cy / (6 * a)];
  }
  function area(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
    return Math.abs(a / 2);
  }
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

  /* ---------- высоты по углам ---------- */
  function heights(room) {
    const n = room.pts.length;
    const src = Array.isArray(room.heights) ? room.heights : [];
    const base = Number(room.hM) || 2.7;
    const out = [];
    for (let i = 0; i < n; i++) {
      const v = Number(src[i]);
      out.push(Number.isFinite(v) && v > 0 ? v : Math.round(base * 1000));
    }
    return out;                                   // миллиметры
  }
  function heightStats(hv) {
    if (!hv.length) return { min: 0, max: 0, avg: 0 };
    const min = Math.min(...hv), max = Math.max(...hv);
    return { min, max, avg: Math.round(hv.reduce((s, v) => s + v, 0) / hv.length) };
  }

  /* ---------- анти-наложение: прямоугольники подписей ---------- */
  function box(text, x, y, size, anchor) {
    const w = String(text).length * size * 0.72, h = size * 1.35;
    const ax = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
    return { x: ax, y: y - h * 0.82, w, h };
  }
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  /* Разводит подписи: если рамка пересекает препятствие — выносит текст по нормали
     на свободное место, не выпуская его за лист, и дорисовывает полку-выноску. */
  function declash(items, obstacles, page) {
    const bounds = page.bounds || {x: 9, y: 9, w: page.w-18, h: page.h-18};
    const pad = b => ({x:b.x-.7,y:b.y-.7,w:b.w+1.4,h:b.h+1.4});
    const inside = (b,r) => b.x>=r.x && b.y>=r.y && b.x+b.w<=r.x+r.w && b.y+b.h<=r.y+r.h;
    const segments = [];
    const add = (a,b) => segments.push([a,b]);
    for (const it of items) {
      if(it.t==='line') add([it.x1,it.y1],[it.x2,it.y2]);
      if(it.t==='poly') { for(let j=1;j<it.pts.length;j++) add(it.pts[j-1],it.pts[j]); if(it.close) add(it.pts.at(-1),it.pts[0]); }
      if(it.t==='rect') { const a=[it.x,it.y],b=[it.x+it.w,it.y],c=[it.x+it.w,it.y+it.h],d=[it.x,it.y+it.h]; add(a,b);add(b,c);add(c,d);add(d,a); }
      if(it.t==='circle') obstacles.push({x:it.cx-it.r,y:it.cy-it.r,w:2*it.r,h:2*it.r});
    }
    // Liang–Barsky: actual segment/rectangle intersection, not its bounding box.
    function crosses(b,seg) {
      const [a,z]=seg, dx=z[0]-a[0],dy=z[1]-a[1]; let lo=0,hi=1;
      for(const [p,q] of [[-dx,a[0]-b.x],[dx,b.x+b.w-a[0]],[-dy,a[1]-b.y],[dy,b.y+b.h-a[1]]]) {
        if(!p){if(q<0)return false;continue;} const r=q/p;
        if(p<0)lo=Math.max(lo,r);else hi=Math.min(hi,r); if(lo>hi)return false;
      } return true;
    }
    const placed=items.filter(t=>t.t==='text'&&!t.box).map(t=>pad(box(t.s,t.x,t.y,t.size,t.anchor)));
    const movable=items.filter(t=>t.t==='text'&&t.box);
    for(const t of movable) {
      const origin=[t.x,t.y], limit=t.region||bounds, base=box(t.s,t.x,t.y,t.size,t.anchor);
      const leaderEnd=(a,b)=>[Math.max(b.x,Math.min(a[0],b.x+b.w)),Math.max(b.y,Math.min(a[1],b.y+b.h))];
      const valid=b=>inside(b,limit)&&!obstacles.some(o=>hit(b,o))&&!placed.some(o=>hit(b,o))&&!segments.some(seg=>crosses(b,seg))&&(!t.requireLeader||!placed.some(o=>crosses(o,[t.source,leaderEnd(t.source,b)])));
      let chosen=null; const dir=t.out||[0,-1], angle=Math.atan2(dir[1],dir[0]);
      for(let r=0;r<=Math.hypot(limit.w,limit.h)&&!chosen;r+=2) {
        for(let j=0;j<(r?16:1);j++) { const theta=angle+(j%2?1:-1)*Math.ceil(j/2)*Math.PI/8; const dx=r*Math.cos(theta),dy=r*Math.sin(theta); const b=pad({...base,x:base.x+dx,y:base.y+dy}); if(valid(b)){chosen={dx,dy,b};break;} }
      }
      if(!chosen){t.layoutWarning=true;placed.push(pad(base));continue;}
      t.x+=chosen.dx;t.y+=chosen.dy;t.box=box(t.s,t.x,t.y,t.size,t.anchor);placed.push(chosen.b);
      if(t.source || Math.hypot(chosen.dx,chosen.dy)>1) {
        const a=t.source||origin, b=chosen.b;
        const end=leaderEnd(a,b);
        const seg=[a,end];
        if(!placed.slice(0,-1).some(o=>crosses(o,seg))) {items.push({t:'line',x1:a[0],y1:a[1],x2:end[0],y2:end[1],w:t.requireLeader ? .18 : .12,color:INK.thin,layer:t.layer,calloutFor:t.requireLeader?t.s:undefined});segments.push(seg);}
      }
    }
    return items;
  }

  /* ---------- таблица ---------- */
  function table(x, y, cols, rows, opt) {
    const o = opt || {}, fs = o.size || 2.3, lh = o.rowH || 4.4, head = o.header !== false;
    const items = [];
    const widths = cols.map(c => c.w);
    const total = widths.reduce((s, v) => s + v, 0);
    let cy = y;
    const line = (x1, y1, x2, y2) => items.push({ t: 'line', x1, y1, x2, y2, w: W_THIN, color: INK.dim, layer: LAYER.TEXT });
    if (o.title) {
      items.push({ t: 'text', x, y: cy - 1.4, s: o.title, size: fs + 0.5, color: INK.wall, layer: LAYER.TEXT });
      cy += 1.6;
    }
    if (head) {
      let cx = x;
      line(x, cy, x + total, cy);
      for (const c of cols) { items.push({ t: 'text', x: cx + 0.9, y: cy + lh * 0.72, s: c.title, size: fitText(c.title,c.w,fs), color: INK.wall, layer: LAYER.TEXT }); cx += c.w; }
      cy += lh;
      line(x, cy, x + total, cy);
    }
    for (const row of rows) {
      let cx = x;
      row.forEach((v, i) => {
        const al = cols[i].align || 'start';
        const tx = al === 'middle' ? cx + cols[i].w / 2 : al === 'end' ? cx + cols[i].w - 0.9 : cx + 0.9;
        items.push({ t: 'text', x: tx, y: cy + lh * 0.72, s: String(v), size: fitText(v,cols[i].w,fs), anchor: al, color: INK.wall, layer: LAYER.TEXT });
        cx += cols[i].w;
      });
      cy += lh;
      if (o.grid) line(x, cy, x + total, cy);
    }
    line(x, cy, x + total, cy);
    let cx = x;
    for (let i = 0; i < cols.length - 1; i++) { cx += cols[i].w; line(cx, y + (head && o.title ? 1.6 : 0), cx, cy); }
    if (head || o.title) { cx = x; }
    return { items, h: cy - y };
  }

  /* ---------- штамп СПДС ---------- */
  function stamp(x, y, w, opt) {
    const o = opt || {}, items = [], rows = [
      ['Объект', o.project || '—'],
      ['Помещение', o.room || '—'],
      ['Стадия', o.discipline || 'Обмерный чертёж'],
      ['Масштаб', o.scale || '1:50'],
      ['Дата', o.date || ''],
      ['Замерщик', o.master || ''],
      ['Лист', (o.sheetNo || 1) + ' / ' + (o.total || 1)],
    ];
    const lh = 5.2, w2 = w * 0.34, h = lh * rows.length;
    items.push({ t: 'rect', x, y, w, h, sw: 0.5, line: INK.wall });
    items.push({ t: 'line', x1: x + w2, y1: y, x2: x + w2, y2: y + h, w: 0.3, color: INK.wall, layer: LAYER.TEXT });
    rows.forEach(([k, v], i) => {
      const ty = y + lh * i;
      if (i) items.push({ t: 'line', x1: x, y1: ty, x2: x + w, y2: ty, w: W_THIN, color: INK.dim, layer: LAYER.TEXT });
      items.push({ t: 'text', x: x + 1.2, y: ty + lh * 0.7, s: k, size: 2.1, color: INK.note, layer: LAYER.TEXT });
      items.push({ t: 'text', x: x + w2 + 1.2, y: ty + lh * 0.7, s: String(v).slice(0, 34), size: 2.3, color: INK.wall, layer: LAYER.TEXT });
    });
    return { items, h };
  }

  /* Shared wall/cut geometry. Coordinates remain metres; T controls output scale.
     The outer thickness is a graphic assumption unless measured. */
  const edgeAt=(r,i,t)=>{const e=r.edges?.[i];return e?.at?e.at(t):r.pts[i].map((v,k)=>v+(r.pts[(i+1)%r.pts.length][k]-v)*t)};
  const edgeTangent=(r,i,t)=>{const e=r.edges?.[i];if(e?.tangent)return e.tangent(t);const a=edgeAt(r,i,0),b=edgeAt(r,i,1),d=dist(a,b)||1;return [(b[0]-a[0])/d,(b[1]-a[1])/d]};
  const outward=(r,i,t)=>{const u=edgeTangent(r,i,t),sign=r.sign||1;return [u[1]*sign,-u[0]*sign]};
  const shift=(p,n,d)=>[p[0]+n[0]*d,p[1]+n[1]*d];
  function edgePath(r,i,a=0,b=1){const e=r.edges?.[i],count=e?.curve?Math.max(3,Math.ceil(Math.abs(e.sweep||1)*(b-a)*100)):1;return Array.from({length:count+1},(_,j)=>edgeAt(r,i,a+(b-a)*j/count))}
  function contourOf(r){return r.pts.flatMap((_,i)=>edgePath(r,i).slice(0,-1))}
  function openingIntervals(r,i){
    const L=r.edges?.[i]?.len||dist(edgeAt(r,i,0),edgeAt(r,i,1));
    return (r.openings||[]).filter(o=>o.edge===i&&o.w>0&&o.offset>=-1e-8&&o.offset+o.w<=L+.001)
      .map(o=>({...o,t0:Math.max(0,o.offset/L),t1:Math.min(1,(o.offset+o.w)/L)})).sort((a,b)=>a.t0-b.t0);
  }
  function polyItem(items,pts,layer,w,close=false,fill=null){if(pts.length>1)items.push({t:'poly',pts,close,w,color:INK.wall,fill,layer});}
  const segLine=(items,a,b,layer=LAYER.DIM,w=W_THIN,color=INK.dim,dash)=>{if(dist(a,b)>1e-7)items.push({t:'line',x1:a[0],y1:a[1],x2:b[0],y2:b[1],w,color,layer,dash});};
  function wallGraphic(r,T,items,opt={}){
    const n=r.pts.length;
    const thickness=(i,t)=>opt.thickness?opt.thickness(i,t):(r.edges[i]?.thickness||.2);
    function outer(i,t,d){return shift(edgeAt(r,i,t),outward(r,i,t),d);}
    function join(i,t,d){
      const ni=t===0?(i+n-1)%n:(i+1)%n,nt=t===0?1:0,d2=thickness(ni,nt===0?.00001:.99999);
      const a=outer(i,t,d),b=outer(ni,nt,d2),u=edgeTangent(r,i,t),v=edgeTangent(r,ni,nt),cross=u[0]*v[1]-u[1]*v[0];
      if(Math.abs(cross)<1e-6||Math.abs(d-d2)>.002)return a;
      const k=((b[0]-a[0])*v[1]-(b[1]-a[1])*v[0])/cross,q=shift(a,u,k);
      return dist(q,edgeAt(r,i,t))<=Math.max(d,d2)*3?q:a;
    }
    const symbols=[];
    for(let i=0;i<n;i++){
      const e=r.edges[i],ops=openingIntervals(r,i),breaks=[0,1,...ops.flatMap(o=>[o.t0,o.t1]),...(opt.breaks?.(i)||[])].sort((a,b)=>a-b);
      for(let j=1;j<breaks.length;j++){
        const a=breaks[j-1],b=breaks[j],mid=(a+b)/2;
        if(b-a<1e-8||ops.some(o=>mid>o.t0&&mid<o.t1)||opt.omitSegment?.(i,mid))continue;
        const d=thickness(i,mid),inner=edgePath(r,i,a,b),outerPts=inner.map((_,k)=>outer(i,a+(b-a)*k/(inner.length-1),d));
        if(!opt.butt&&a===0)outerPts[0]=join(i,0,d);if(!opt.butt&&b===1)outerPts[outerPts.length-1]=join(i,1,d);
        const inside=inner.map(T),outside=outerPts.map(T);
        if(d>0){polyItem(items,inside.concat(outside.slice().reverse()),LAYER.HATCH,.12,true,'#E6E6E6');
        polyItem(items,outside,LAYER.HATCH,.265);}
        polyItem(items,inside,LAYER.WALL,W_WALL);
      }
      for(const o of ops){
        if(opt.omitOpening?.(i,o))continue;
        const d=thickness(i,(o.t0+o.t1)/2),a=edgeAt(r,i,o.t0),b=edgeAt(r,i,o.t1),aa=outer(i,o.t0,d),bb=outer(i,o.t1,d);
        segLine(items,T(a),T(aa),LAYER.OPEN,.265);segLine(items,T(b),T(bb),LAYER.OPEN,.265);
        if(o.type==='window'){
          for(const k of [.25,.75])polyItem(symbols,edgePath(r,i,o.t0,o.t1).map((_,j,arr)=>T(outer(i,o.t0+(o.t1-o.t0)*j/(arr.length-1),d*k))),LAYER.OPEN,.176);
        }else if(!o.passage&&!opt.skipDoor?.(o)){
          const hinge=o.hinge==='b'?b:a,tip=o.hinge==='b'?a:b,chord=dist(hinge,tip),L=o.leafW>0&&o.leafW<=o.w+.001?o.leafW:chord,u=[(tip[0]-hinge[0])/(chord||1),(tip[1]-hinge[1])/(chord||1)];
          const normal=outward(r,i,(o.t0+o.t1)/2).map(v=>v*(o.swing==='out'?1:-1)),leaf=shift(hinge,normal,L);
          segLine(symbols,T(hinge),T(leaf),LAYER.OPEN,.176);
          const arc=Array.from({length:25},(_,j)=>{const ang=j*Math.PI/48;return T([hinge[0]+L*(u[0]*Math.cos(ang)+normal[0]*Math.sin(ang)),hinge[1]+L*(u[1]*Math.cos(ang)+normal[1]*Math.sin(ang))])});
          polyItem(symbols,arc,LAYER.OPEN,.176);
        }
      }
    }
    return symbols;
  }
  function pointPosition(r,p){return p.edge==null?(p.x!=null&&p.y!=null?[p.x,p.y]:null):r.edges[p.edge]&&p.offset!=null&&p.offset>=0&&p.offset<=r.edges[p.edge].len+.001?edgeAt(r,p.edge,Math.min(1,p.offset/r.edges[p.edge].len)):null;}
  function equipmentLabel(items,s,a,dir,opt={}){
    const unit=opt.unit||1,dist=4*unit,b=shift(a,dir,dist),layer=LAYER.MEP,size=2.1*unit;
    if(opt.region){labelAt(items,s,b,layer,a,dir,2.1,opt.region);items.at(-1).requireLeader=true;}
    else {
      const anchor=dir[0]<0?'end':'start';
      segLine(items,a,b,layer,.12);
      items.push({t:'text',x:b[0],y:b[1]-.7*unit,s,size,anchor,layer});
    }
  }
  // Centre offset is the measured anchor. No guessed fixture dimensions enter CAD geometry.
  function equipmentPlan(room,p,T,items,opt={}){
    const q=pointPosition(room,p);if(!q)return false;
    const edge=room.edges[p.edge],t=edge&&p.offset/edge.len;
    if(!edge||!isFixture(p)&&route(p)!=='vertical')return false;
    if(isBox(p)&&(edge.curve||p.boxValid===false))return false;
    if(!isFixture(p)&&route(p)==='vertical'&&p.offsetRef==='edge'&&p.pipeAxis==null)return false;
    const layer=LAYER.MEP,unit=opt.unit||1,n=outward(room,p.edge,t).map(v=>-v),u=[n[1],-n[0]];
    const W=p.width,D=p.depth;
    const at=(x,y)=>T(shift(shift(q,u,x),n,y));
    const poly=(a,close=true)=>items.push({t:'poly',pts:a.map(v=>at(...v)),close,w:.22,layer,color:INK.wall,equipment:p.mark});
    const line=(a,b)=>segLine(items,at(...a),at(...b),layer,.15);
    if(isFixture(p)&&W>0&&D>0&&p.offset-W/2>=-.001&&p.offset+W/2<=edge.len+.001){
      if(isBox(p)&&p.boxMode!=='full'&&p.height>0){
        const q=[[-W/2,0],[W/2,0],[W/2,D],[-W/2,D]].map(v=>at(...v));
        for(let j=0;j<4;j++)segLine(items,q[j],q[(j+1)%4],layer,.25,INK.wall,'2 1');
      }else poly([[-W/2,0],[W/2,0],[W/2,D],[-W/2,D]]);
      if(p.type==='Ванна'){const a=Math.min(W,D)*.12;poly([[-W/2+a,a],[W/2-a,a],[W/2-a,D-a],[-W/2+a,D-a]]);}
      else if(p.type==='Душевая кабина'){line([-W/2,0],[W/2,D]);line([W/2,0],[-W/2,D]);}
      else if(p.type==='Унитаз'){poly(Array.from({length:24},(_,i)=>[Math.cos(i*Math.PI/12)*W*.38,D*(.56+.36*Math.sin(i*Math.PI/12))]));line([-W/2,D*.22],[W/2,D*.22]);}
      else if(p.type==='Полотенцесушитель')for(let j=1;j<6;j++)line([-W/2+W*j/6,0],[-W/2+W*j/6,D]);
      else if(!isBox(p))line([-W/2,0],[W/2,D]);
      else if(p.boxMode==='full'||p.height===0)line([-W/2,0],[W/2,D]);
    }else if(isFixture(p)){const a=T(q);mepSymbol(p.type,a[0],a[1],items);}
    if(route(p)==='vertical'&&!(p.offsetRef==='edge'&&(p.pipeAxis==null||isTowel(p)&&p.riserOffset==null))&&(p.riserOffset==null||p.riserOffset>=0&&p.riserOffset<=edge.len)){
      const d=p.diameter>0?p.diameter:0, axis=p.pipeAxis>=0&&p.pipeAxis!=null?p.pipeAxis:d/2,off=p.riserOffset??p.offset,rt=Math.max(0,Math.min(1,off/edge.len)),rp=edgeAt(room,p.edge,rt),rn=outward(room,p.edge,rt).map(v=>-v),v=T(shift(rp,rn,axis)),r=d?dist(v,T(shift(shift(rp,rn,axis),[rn[1],-rn[0]],d/2))):1.2*unit;
      items.push({t:'circle',cx:v[0],cy:v[1],r,sw:.22,color:INK.wall,layer,equipment:p.mark,vertical:true});
      // Paper-only symbol makes small pipe sections legible; DXF retains true measured diameter.
      if((opt.region||unit===1)&&r<1.25){const visible=1.25;items.push({t:'circle',cx:v[0],cy:v[1],r:visible,sw:.16,color:INK.wall,layer});}
      equipmentLabel(items,riserMark(p),v,[1,-1],opt);
    }
    if(isFixture(p))equipmentLabel(items,fixtureMark(p),at(0,D>0?D:0),[-1,-1],opt);
    return true;
  }
  function equipmentElevation(room,p,ax,baseY,k,items,opt={}){
    const edge=room.edges[p.edge];if(!edge||p.offset==null||p.offset<0||p.offset>edge.len)return false;
    if(!isFixture(p)&&route(p)!=='vertical')return false;
    if(isBox(p)&&(edge.curve||p.boxValid===false))return false;
    const x=ax+p.offset*1000*k,t=p.offset/edge.len,hv=heights(room),H=hv[p.edge]+(hv[(p.edge+1)%hv.length]-hv[p.edge])*t,layer=LAYER.MEP;
    if(route(p)==='vertical'&&(p.riserOffset==null||p.riserOffset>=0&&p.riserOffset<=edge.len)){
      const w=p.diameter>0?p.diameter*1000*k:0,off=p.riserOffset??p.offset,rx=ax+off*1000*k,rt=off/edge.len,rTop=baseY-(hv[p.edge]+(hv[(p.edge+1)%hv.length]-hv[p.edge])*rt)*k;
      for(const dx of w?[-w/2,w/2]:[0])items.push({t:'line',x1:rx+dx,y1:baseY,x2:rx+dx,y2:rTop,w:.25,color:INK.wall,layer,equipment:p.mark,vertical:true});
      equipmentLabel(items,riserMark(p),[rx,rTop+(baseY-rTop)*.25],[1,-1],opt);
    }
    if(isBox(p)&&['full','ceiling'].includes(p.boxMode)&&p.width>0&&p.sizeH>0&&p.height>=0&&p.offset-p.width/2>=-.001&&p.offset+p.width/2<=edge.len+.001){
      const half=p.width/2,left=p.offset-half,right=p.offset+half,top=v=>hv[p.edge]+(hv[(p.edge+1)%hv.length]-hv[p.edge])*v/edge.len;
      const a=ax+left*1000*k,b=ax+right*1000*k,ta=baseY-top(left)*k,tb=baseY-top(right)*k,ba=p.boxMode==='full'?baseY:ta+p.sizeH*1000*k,bb=p.boxMode==='full'?baseY:tb+p.sizeH*1000*k;
      items.push({t:'poly',pts:[[a,ta],[b,tb],[b,bb],[a,ba]],close:true,w:.24,layer,equipment:p.mark});
    }else if(isFixture(p)&&p.width>0&&p.offset-p.width/2>=0&&p.offset+p.width/2<=edge.len+.001&&p.sizeH>0&&p.height!=null&&p.height>=0&&p.height*1000+p.sizeH*1000<=H+2){
      const w=p.width*1000*k,h=p.sizeH*1000*k,y=baseY-(p.height+p.sizeH)*1000*k;
      items.push({t:'rect',x:x-w/2,y,w,h,sw:.24,line:INK.wall,layer,equipment:p.mark});
      if(p.type==='Полотенцесушитель')for(let j=1;j<6;j++)segLine(items,[x-w/2,y+h*j/6],[x+w/2,y+h*j/6],layer,.16);
    }else if(isFixture(p)&&p.height!=null){mepSymbol(p.type,x,baseY-p.height*1000*k,items);}
    if(isFixture(p))equipmentLabel(items,fixtureMark(p),[x,baseY-((p.height??0)+(p.sizeH??0)/2)*1000*k],[-1,-1],opt);
    return true;
  }
  function inPoly(p,poly){let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[i],b=poly[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;}
  function innerLabel(poly){
    const b=bbox(poly);let best=centroid(poly),score=-1;
    const dseg=(p,a,z)=>{const u=[z[0]-a[0],z[1]-a[1]],l=u[0]**2+u[1]**2,t=l?Math.max(0,Math.min(1,((p[0]-a[0])*u[0]+(p[1]-a[1])*u[1])/l)):0;return dist(p,shift(a,u,t))};
    const candidates=[best];for(let x=1;x<22;x++)for(let y=1;y<22;y++)candidates.push([b.x0+b.w*x/22,b.y0+b.h*y/22]);
    for(const p of candidates){if(!inPoly(p,poly))continue;const d=Math.min(...poly.map((a,i)=>dseg(p,a,poly[(i+1)%poly.length])));if(d>score){best=p;score=d}}
    return {p:best,clearance:Math.max(1,score)};
  }
  function roomLabel(r,T,items,scale=1){
    const {p,clearance}=innerLabel(contourOf(r).map(T)),name=String(r.name||'Помещение'),short=clearance<7*scale&&r.number?String(r.number):name;
    const size=Math.max(2.1*scale,Math.min(3.8*scale,clearance*1.7/Math.max(2,short.length*.55)));
    items.push({t:'text',x:p[0],y:p[1]-size*.3,s:short,size,anchor:'middle',layer:LAYER.TEXT,color:INK.wall});
    const areaLabel=fmt(r.metrics?.area??area(r.pts),2)+' м²',lineW=Math.min(clearance*.95,areaLabel.length*size*.35);
    segLine(items,[p[0]-lineW,p[1]+size*.4],[p[0]+lineW,p[1]+size*.4],LAYER.TEXT,W_THIN*scale);
    items.push({t:'text',x:p[0],y:p[1]+size*1.5,s:areaLabel,size:size*.85,anchor:'middle',layer:LAYER.TEXT,color:INK.wall});
  }
  function labelAt(items,s,p,layer,source,dir,size=2.1,region){
    items.push({t:'text',x:p[0],y:p[1],s,size,anchor:'middle',color:INK.wall,layer,box:box(s,p[0],p[1],size,'middle'),out:dir,source,region});
  }
  // Radiator plan footprint follows the measured wall, with symbolic depth if absent.
  function radiatorPlan(room,T,items,opt={}){
    const unit=opt.unit||1,region=opt.region;
    for(const rd of room.radiators||[]){
      if(!rd.valid)continue;
      const e=room.edges[rd.edge],a=rd.offset/e.len,b=(rd.offset+rd.w)/e.len;
      const at=(t,d)=>T(shift(edgeAt(room,rd.edge,t),outward(room,rd.edge,t),-d));
      const gap=.02,far=gap+rd.depth;
      const n=e.curve?Math.max(3,Math.ceil(Math.abs(e.sweep||1)*(b-a)*40)):1;
      const ts=Array.from({length:n+1},(_,j)=>a+(b-a)*j/n);
      const outline=ts.map(t=>at(t,gap)).concat(ts.slice().reverse().map(t=>at(t,far)));
      items.push({t:'poly',pts:outline,close:true,w:.28,color:'#111',layer:LAYER.MEP,radiator:rd.mark});
      const fins=Math.min(40,Math.max(2,Math.round(rd.w/.10)));
      for(let j=1;j<fins;j++){const t=a+(b-a)*j/fins;segLine(items,at(t,gap),at(t,far),LAYER.MEP,.16);}
      const mid=(a+b)/2,source=at(mid,far),p=at(mid,far+.15),d=[p[0]-source[0],p[1]-source[1]],l=Math.hypot(...d)||1;
      const label=rd.mark+' '+mm(rd.w)+(rd.depthMeasured?'':'*');
      if(region)labelAt(items,label,p,LAYER.MEP,source,d.map(x=>x/l),2.1,region);
      else items.push({t:'text',x:p[0],y:p[1],s:label,size:2.1*unit,anchor:'middle',layer:LAYER.MEP,color:INK.wall});
    }
  }
  function radiatorElevation(rd,ax,baseY,k,items,opt={}){
    if(!rd.topOk)return;
    const x=ax+rd.offset*1000*k,y=baseY-(rd.bottom+rd.h)*1000*k,w=rd.w*1000*k,h=rd.h*1000*k,unit=opt.unit||1;
    items.push({t:'rect',x,y,w,h,sw:.28,line:'#111',fill:'#fff',layer:LAYER.MEP,radiator:rd.mark});
    const fins=Math.min(40,Math.max(2,Math.round(rd.w/.10)));
    for(let i=1;i<fins;i++)segLine(items,[x+w*i/fins,y],[x+w*i/fins,y+h],LAYER.MEP,.16);
    const s=rd.mark+' '+mm(rd.w)+'×'+mm(rd.h)+'; низ '+mm(rd.bottom),q=[x+w/2,y-2*unit];
    if(opt.region)labelAt(items,s,q,LAYER.MEP,[x+w/2,y],[0,-1],2.1,opt.region);
    else items.push({t:'text',x:q[0],y:q[1],s,size:2.1*unit,anchor:'middle',layer:LAYER.MEP});
  }
  function chainSegments(room,i){
    const L=room.edges[i]?.len||dist(edgeAt(room,i,0),edgeAt(room,i,1)),ops=openingIntervals(room,i);
    if(!ops.length)return[];
    const x=[0,L,...ops.flatMap(o=>[o.offset,o.offset+o.w])].sort((a,b)=>a-b);
    return x.slice(1).map((v,j)=>[x[j],v]).filter(([a,b])=>b-a>.0005);
  }
  function chainDraw(items,segments,P,offset,L,region,curved=false){
    for(const [a,b] of segments){const u=P(a),v=P(b),A=offset(a),B=offset(b);segLine(items,A,B);segLine(items,u,A);segLine(items,v,B);
      const d=dist(A,B);if(d>.01){const n=[(B[1]-A[1])/d,-(B[0]-A[0])/d],q=[(A[0]+B[0])/2,(A[1]+B[1])/2],sg=String(Math.round(b*1000)-Math.round(a*1000))+(curved?' д.':'');labelAt(items,sg,shift(q,n,2.1),LAYER.DIM,q,n,1.9,region);}
    }
  }
  const diagonalLabel=d=>Math.round(d.value*1000)+(d.calculated?' расч.':'');
  function planSheet(input){
    const room=input.room,engineering=['electric','utilities'].includes(input.discipline),hv=heights(room),n=room.pts.length,[PW,PH]=SIZES[input.sheet||'A3'],M=16,tableW=140,tx0=PW-M-tableW+2;
    const drawW=PW-2*M-tableW-8,drawH=PH-2*M-24,rb=bbox(contourOf(room));
    const need=Math.max(rb.w*1000/(drawW-48),rb.h*1000/(drawH-52),1);
    const sc=[10,15,20,25,30,40,50,75,100,200,500,1000].find(s=>s>=need)||Math.ceil(need/100)*100;
    const k=1000/sc,T=p=>[M+(drawW-rb.w*k)/2+(p[0]-rb.x0)*k,M+(drawH-rb.h*k)/2+(p[1]-rb.y0)*k];
    const items=[],areaM2=room.metrics?.area??area(room.pts),side=[],region={x:10,y:12,w:tx0-14,h:PH-25};
    const symbols=wallGraphic(room,T,items);items.push(...symbols);
    roomLabel(room,T,items);
    if(!engineering)hv.forEach((h,i)=>{const v=T(room.pts[i]),normal=outward(room,i,0).map(x=>-x),p=shift(v,normal,5);labelAt(items,'h'+sub(i+1)+'='+h,p,LAYER.H,v,normal,2.1,region)});
    if(!engineering)for(let i=0;i<n;i++){
      const e=room.edges[i],L=e.len,normal=outward(room,i,.5),a=T(edgeAt(room,i,0)),b=T(edgeAt(room,i,1)),off=Math.max(8,(e.thickness||.2)*k+6),A=shift(a,normal,off),B=shift(b,normal,off);
      segLine(items,A,B);segLine(items,a,A);segLine(items,b,B);
      const q=shift([(A[0]+B[0])/2,(A[1]+B[1])/2],normal,2.5);
      labelAt(items,(e.curve?'L=':'')+Math.round(L*1000),q,LAYER.DIM,null,normal,2.2,region);
      if(e.curve&&e.radius)labelAt(items,'R='+Math.round(e.radius*1000),shift(q,normal,4),LAYER.DIM,null,normal,2.1,region);
      const chain=chainSegments(room,i);
      if(chain.length){const P=d=>T(edgeAt(room,i,d/L)),offset=d=>shift(P(d),outward(room,i,d/L),off+8);chainDraw(items,chain,P,offset,L,region,!!e.curve);}
    }
    if(!engineering&&input.diagonals!==false)for(const d of room.diagonals||[]){const a=T(room.pts[d.a]),b=T(room.pts[d.b]);segLine(items,a,b,LAYER.DIM,.16,'#777','1.2 1.2');const mid=[a[0]+(b[0]-a[0])*.34,a[1]+(b[1]-a[1])*.34];labelAt(items,diagonalLabel(d),shift(mid,[0,-1],2.5),LAYER.DIM,null,[0,-1],1.9,region)}
    const opRows=[],opCount={door:0,window:0};
    if(!engineering)for(const o of room.openings||[]){const mark=(o.type==='door'?'Д-':'О-')+(++opCount[o.type==='door'?'door':'window']),L=room.edges[o.edge]?.len;
      if(L>0&&o.offset>=0&&o.offset+o.w<=L+.001){const v=T(edgeAt(room,o.edge,(o.offset+o.w/2)/L)),d=outward(room,o.edge,.5);labelAt(items,mark,shift(v,d,5),LAYER.OPEN,v,d,2.2,region);}
      opRows.push([mark,o.type==='door'?(o.passage?'проём':'дверь'):'окно',mm(o.w)+' × '+mm(o.h),o.type==='window'?mm(o.sill):'—',o.type==='door'&&!o.passage?mm(o.leafW):'—',o.open||'—']);
    }
    if(engineering)for(let i=0;i<n;i++){
      const v=T(edgeAt(room,i,.5)),d=outward(room,i,.5);labelAt(items,'Ст. '+(i+1),shift(v,d,Math.max(7,(room.edges[i].thickness||.2)*k+4)),LAYER.TEXT,v,d,2.1,region);
    }
    const ptRows=[],marks=[];
    (room.points||[]).forEach((p,i)=>{const mark=p.mark||'Т-'+(i+1),local=pointPosition(room,p);ptRows.push([mark,pointDetails(p),equipmentSize(p),p.edge==null?'—':p.edge+1,p.edge==null&&local?(p.offsetRef==='edge'?mm(p.xEdge)+' / '+mm(p.yEdge):mm(local[0])+' / '+mm(local[1])):p.offsetRef==='edge'?'у'+(p.end?(p.edge+1)%room.edges.length+1:p.edge+1)+': '+mm(p.edgeOffset):mm(p.offset),isBox(p)&&p.boxMode==='full'||route(p)==='vertical'&&!isFixture(p)?'0–потолок':isBox(p)&&p.boxMode==='ceiling'?'потолок':mm(p.heightEdge??p.height)]);if(local&&!equipmentPlan(room,p,T,items,{region}))marks.push({p,mark,v:T(local)});});
    radiatorPlan(room,T,items,{region});
    drawPointMarks(marks,items,region,sc);
    const hs=heightStats(hv);let ty=M;
    const append=t=>{side.push(...t.items);ty+=t.h+6;};
    if(!engineering)append(table(tx0,ty,[{title:'№',w:9},{title:'Наименование',w:44},{title:'S, м²',w:20,align:'end'},{title:'P, мм',w:20,align:'end'},{title:'Высота, мм',w:35,align:'end'}],[[room.number||1,room.name,fmt(areaM2,2),Math.round((room.metrics?.perimeter??room.edges.reduce((a,e)=>a+e.len,0))*1000),hs.min+'–'+hs.max]],{title:'Экспликация помещений',grid:true,size:2.6,rowH:5.2}));
    if(opRows.length)append(table(tx0,ty,[{title:'Марка',w:13},{title:'Тип',w:15},{title:'Ш × В',w:24,align:'end'},{title:'Подок., мм',w:18,align:'end'},{title:'Полотно',w:16,align:'end'},{title:'Откр.',w:18}],opRows,{title:'Ведомость проёмов',grid:true,size:2.6,rowH:5.2}));
    if(ptRows.length)append(table(tx0,ty,[{title:'Марка',w:13},{title:'Наименование',w:43},{title:'Ш×Г×В / Ø',w:33},{title:'Ст.',w:9},{title:'Привязка / X,Y',w:20,align:'end'},{title:'От пола',w:20,align:'end'}],ptRows,{title:'Экспликация инженерных точек, мм',grid:true,size:2.6,rowH:5.2}));
    const routed=(room.points||[]).filter(p=>route(p)==='vertical'&&(p.riserOffset!=null||p.pipeAxis!=null));
    if(engineering&&routed.length)append(table(tx0,ty,[{title:'Марка',w:20},{title:'От угла, мм',w:43},{title:'От стены, мм',w:43}],routed.map(p=>[p.mark,p.offsetRef==='edge'?mm(p.riserEdge??p.edgeOffset)+' край':mm(p.riserOffset??p.offset)+' ось',p.offsetRef==='edge'?mm(p.pipeEdge)+' край':mm(p.pipeAxis)+' ось']),{title:'Привязки стояков, мм',grid:true,size:2.5,rowH:5}));
    if(room.radiators?.length&&engineering)append(table(tx0,ty,[{title:'Марка',w:16},{title:'Ст.',w:12},{title:'От угла',w:24},{title:'Ш × В',w:36},{title:'Низ от пола',w:28}],room.radiators.map(rd=>[rd.mark,rd.edge+1,mm(rd.offset),mm(rd.w)+' × '+mm(rd.h),mm(rd.bottom)]),{title:'Ведомость радиаторов, мм',grid:true,size:2.6,rowH:5.2}));
    if(room.radiators?.some(rd=>!rd.valid||!rd.topOk))side.push({t:'text',x:16,y:25,s:'Радиаторы: уточните отсутствующие или противоречивые замеры',size:2.2,color:'#a22',layer:LAYER.TEXT});
    if(room.radiators?.some(rd=>!rd.depthMeasured))side.push({t:'text',x:16,y:PH-20,s:'* Глубина радиатора на плане условная, длина по замеру.',size:2,color:INK.note,layer:LAYER.TEXT});
    const legendRoom=engineering?{...room,diagonals:[]}:room;
    const lg=legend(tx0,ty,legendRoom),stampTop=PH-M-36; if(ty+lg.h<stampTop-4)append(lg);else{side.push(...legend(M+4,PH-M-34,legendRoom).items);}
    side.push(...stamp(tx0,stampTop,tableW-2,{project:input.project?.name,room:room.name,discipline:input.sheetTitle,date:input.project?.date,master:input.project?.master,scale:'1:'+sc,sheetNo:input.sheetNo,total:input.totalSheets}).items);
    declash(items,[{x:tx0-2,y:10,w:tableW+4,h:PH-20}],{w:PW,h:PH,bounds:region});
    side.push({t:'rect',x:8,y:8,w:PW-16,h:PH-16,sw:.5,line:INK.wall});
    if(input.sheetTitle)side.push({t:'text',x:16,y:14,s:input.sheetTitle,size:3.2,color:INK.wall,layer:LAYER.TEXT});
    if(engineering&&room.points?.some(p=>route(p)==='vertical'&&(p.pipeAxis==null||p.type==='Полотенцесушитель'&&p.riserOffset==null)))side.push({t:'text',x:16,y:PH-20,s:'Без замера отступа ось трубы условно у стены; для полотенцесушителя без привязки — по центру.',size:2,color:INK.note,layer:LAYER.TEXT});
    if(engineering)side.push({t:'text',x:16,y:PH-15,s:'X/Y — локальные координаты; «уN» — от угла N до края. Старые привязки — до оси.',size:2,color:INK.note,layer:LAYER.TEXT});
    if(room.edges.some(e=>!e.measured))side.push({t:'text',x:16,y:PH-10,s:'Толщина незамеренных стен условная (120/200 мм)',size:2,color:INK.note,layer:LAYER.TEXT});
    if(Number.isFinite(room.floorZmm)&&room.floorZmm!==0)side.push({t:'text',x:tx0,y:stampTop-4,s:'Отметка пола: '+(room.floorZmm/1000).toFixed(3)+' м',size:2.3,color:INK.note,layer:LAYER.H});
    const all=items.concat(side);return{w:PW,h:PH,items:all,meta:{kind:engineering?'engineering':'plan',discipline:input.discipline||'survey',title:input.sheetTitle||'План помещения',room:room.name,roomId:room.id,area:areaM2,heights:hs,scale:sc}};
  }
  function drawPointMarks(marks,items,region,scale){
    const occupied=[];
    for(const {p,mark,v} of marks){
      const threshold=Math.max(4,150/scale);let shown=v;
      if(occupied.some(q=>dist(v,q)<threshold)){
        let found=false;for(let ring=1;ring<12&&!found;ring++)for(let j=0;j<12;j++){const a=j*Math.PI/6,q=shift(v,[Math.cos(a),Math.sin(a)],ring*(threshold+1));if(!occupied.some(z=>dist(z,q)<threshold)&&q[0]>region.x+3&&q[0]<region.x+region.w-3&&q[1]>region.y+3&&q[1]<region.y+region.h-3){shown=q;found=true;break;}}
        segLine(items,v,shown,LAYER.MEP,.14);items.push({t:'circle',cx:v[0],cy:v[1],r:.45,sw:.16,color:INK.wall,layer:LAYER.MEP});
      }
      occupied.push(shown);mepSymbol(p.type==='thermostat'?'thermostat':p.group||p.type,shown[0],shown[1],items);
      labelAt(items,pipeMark({...p,mark}),shift(shown,[1,-1],3.7),LAYER.MEP,shown,[1,-1],2.2,region);
    }
  }
  function legend(x,y,room,maxRows=99){
    const items=[],types=new Map();
    for(const p of room?.points||[]){
      types.set(p.group==='gas'&&route(p)==='vertical'?riserLabel(p):pointName(p),isBox(p)?(p.boxMode!=='full'&&p.height>0?'boxHigh':'boxBody'):isFixture(p)?p.type:route(p)==='vertical'?'verticalPipe':p.group||p.type);
      if(isTowel(p)&&route(p)==='vertical')types.set('Стояк полотенцесушителя','verticalPipe');
    }
    const rows=[['Внутренний контур','wall'],['Тело стены (серый)','body'],['Размеры и выноски','dim']];
    if(room?.diagonals?.some(d=>!d.calculated))rows.push(['Диагональ замерена','diag']);
    if(room?.diagonals?.some(d=>d.calculated))rows.push(['Диагональ расчётная (расч.)','diag']);
    if(room?.radiators?.length)rows.push(['Радиатор (Р-1, Р-2…)','radiatorBody']);
    if(room?.openings?.some(o=>o.type==='door'&&!o.passage))rows.push(['Дверь','door']);
    if(room?.openings?.some(o=>o.passage))rows.push(['Открытый проём','door']);
    if(room?.openings?.some(o=>o.type==='window'))rows.push(['Окно','window']);
    for(const [name,group] of types)rows.push([name,group||'point']);
    items.push({t:'text',x,y:y-1.4,s:'Условные обозначения',size:2.8,color:INK.wall,layer:LAYER.TEXT});
    let cy=y+2.4;const start=x;for(const [j,[name,kind]] of rows.entries()){
      x=start+Math.floor(j/maxRows)*104;cy=y+2.4+j%maxRows*5;const a=[x,cy+1.2],b=[x+10,cy+1.2];
      if(kind==='radiatorBody'){items.push({t:'rect',x,y:cy-.3,w:10,h:3,sw:.28,line:INK.wall,fill:'#fff'});for(let z=2;z<10;z+=2)segLine(items,[x+z,cy-.3],[x+z,cy+2.7],LAYER.TEXT,.16);}
      else if(kind==='boxBody'||kind==='boxHigh'){const q=[[x,cy-.3],[x+10,cy-.3],[x+10,cy+2.7],[x,cy+2.7]];for(let j=0;j<4;j++)segLine(items,q[j],q[(j+1)%4],LAYER.TEXT,.18,INK.wall,kind==='boxHigh'?'2 1':null);}
      else if(kind==='body')items.push({t:'rect',x,y:cy-.3,w:10,h:3,sw:.15,line:INK.wall,fill:'#E6E6E6'});
      else if(['wall','dim','diag','door','window'].includes(kind))segLine(items,a,b,LAYER.TEXT,kind==='wall'?W_WALL:W_THIN,INK.wall,kind==='diag'?'1.2 1.2':null);
      else mepSymbol(kind,x+5,cy+1.2,items,LAYER.TEXT);
      items.push({t:'text',x:x+13,y:cy+2,s:name,size:2.1,color:INK.note,layer:LAYER.TEXT});cy+=5;
    }return{items,h:2.4+Math.min(rows.length,maxRows)*5};
  }

  /* ---------- лист 2: развёртки стен ---------- */
  function elevSheet(input) {
    const room = input.room, hv = heights(room), n = room.pts.length;
    const [PW, PH] = SIZES[input.sheet || 'A3'];
    const M = 16;
    const items = [];
    const hMax = Math.max(...hv, 1000);

    /* Место под мини-схему сверху и штамп снизу — сетка развёрток между ними. */
    const MINI_H = 56, STAMP_H = 40;
    const gridTop = M + MINI_H;
    const gridBottom = PH - M - STAMP_H;
    const indices=input.wallIndices||Array.from({length:n},(_,i)=>i),cols=2,rows=Math.max(1,Math.ceil(indices.length/cols));
    const cellW = (PW - M * 2) / cols;
    const cellH = Math.max(40, (gridBottom - gridTop) / rows);

    /* мини-схема помещения */
    const mini = miniPlan(room, M, M, 47);
    items.push(...mini.items);

    const maxK=Math.min((cellW-30)/Math.max(...indices.map(i=>room.edges[i].len*1000),1),Math.max(20,cellH-32)/hMax,.09),sc=[10,15,20,25,30,40,50,75,100,200,500,1000].find(x=>1/x<=maxK)||Math.ceil(1/maxK),k=1/sc;
    for (const [j,i] of indices.entries()) {
      const col = j % cols, row = Math.floor(j / cols);
      const x0 = M + col * cellW, y0 = gridTop + row * cellH;
      const edge = (room.edges || [])[i] || {};
      const lenMm = Math.round((edge.len || dist(room.pts[i], room.pts[(i + 1) % n])) * 1000);
      const hL = hv[i], hR = hv[(i + 1) % n];
      /* внутри ячейки: 8 мм на заголовок, 6 мм на подпись длины снизу, 8 мм запаса */
      const wAvail = cellW - 26, hAvail = Math.max(20, cellH - 26);
      const kx = k;
      const ky = kx;
      const wD = lenMm * kx, hLd = hL * ky, hRd = hR * ky;

      items.push({ t: 'text', x: x0, y: y0 + 3, s: 'Развёртка стены №' + (i + 1), size: 2.9, color: INK.wall, layer: LAYER.TEXT });
      items.push({ t: 'text', x: x0, y: y0 + 7, s: 'Угол ' + (i + 1) + ' — Угол ' + ((i + 1) % n + 1) + (edge.curve ? '  ·  L=' + lenMm+' R='+Math.round(edge.radius*1000) : ''), size: 2.1, color: INK.note, layer: LAYER.TEXT });

      const baseY = y0 + 12 + hAvail;                 // уровень пола развёртки
      const ax = x0 + 12, bx = ax + wD;
      items.push({ t: 'poly', pts: [[ax, baseY], [bx, baseY], [bx, baseY - hRd], [ax, baseY - hLd]], close: true, w: W_WALL, color: INK.wall, layer: LAYER.WALL });
      items.push({t:'text',x:ax+1,y:baseY-1,s:'±0.000',size:1.9,layer:LAYER.H});

      /* высоты по краям: слева и справа от развёртки, с выносками */
      items.push({ t: 'line', x1: ax - 4.5, y1: baseY, x2: ax - 4.5, y2: baseY - hLd, w: 0.12, color: INK.thin, layer: LAYER.H });
      items.push({ t: 'text', x: ax - 5.5, y: baseY - hLd / 2, s: String(hL), size: 2.2, anchor: 'middle', rot: -90, color: INK.wall, layer: LAYER.H });
      items.push({ t: 'line', x1: bx + 4.5, y1: baseY, x2: bx + 4.5, y2: baseY - hRd, w: 0.12, color: INK.thin, layer: LAYER.H });
      items.push({ t: 'text', x: bx + 7.5, y: baseY - hRd / 2, s: String(hR), size: 2.2, anchor: 'middle', rot: -90, color: INK.wall, layer: LAYER.H });
      items.push({ t: 'text', x: (ax + bx) / 2, y: baseY + (chainSegments(room,i).length?14:4.5), s: String(lenMm), size: 2.2, anchor: 'middle', color: INK.wall, layer: LAYER.DIM });

      const region={x:x0+1,y:y0+8,w:cellW-2,h:cellH-9};
      /* проёмы на этой стене */
      (room.openings || []).filter(o => o.edge === i).forEach(o => {
        if(!(o.w>0&&o.h>0&&o.offset>=0&&o.offset+o.w<=edge.len+.001)||o.type==='window'&&o.sill==null)return;
        const ow = o.w * 1000 * kx, oh = o.h * 1000 * ky;
        const off = (o.offset || 0) * 1000 * kx;
        const sill = o.type === 'window' ? (o.sill ?? 0) * 1000 * ky : 0;
        const rx = ax + off, ry = baseY - sill - oh;
        items.push({ t: 'rect', x: rx, y: ry, w: ow, h: oh, sw: W_THIN, line: INK.wall });
        const label=Math.round((o.w || 0)*1000)+'×'+Math.round((o.h || 2.1)*1000); const lx=rx+ow/2,ly=ry-2; items.push({t:'text',x:lx,y:ly,s:label,size:2.1,anchor:'middle',color:INK.note,layer:LAYER.OPEN,box:box(label,lx,ly,2.1,'middle'),out:[0,-1],region,source:[lx,ry]});
      });
      const chain=chainSegments(room,i);if(chain.length){const P=d=>[ax+d*1000*kx,baseY],off=d=>[ax+d*1000*kx,baseY+8];chainDraw(items,chain,P,off,edge.len,region);}
      for(const rd of (room.radiators||[]).filter(rd=>rd.edge===i))radiatorElevation(rd,ax,baseY,kx,items,{region});
      (room.points || []).forEach((p,j)=>{if(p.edge!==i || p.offset==null) return; if(equipmentElevation(room,p,ax,baseY,kx,items,{region}))return; if(p.height==null)return; const x=ax+p.offset*1000*kx,y=baseY-p.height*1000*ky; if(x<ax||x>bx||y<baseY-Math.max(hLd,hRd)||y>baseY)return; mepSymbol(p.group||p.type,x,y,items); const mark=pipeMark({...p,mark:p.mark||'Т-'+(j+1)}); items.push({t:'text',x:x+2,y:y-2,s:mark,size:1.9,color:INK.wall,layer:LAYER.MEP,box:box(mark,x+2,y-2,1.9),out:[1,-1],region,source:[x,y]});});
    }

    const types={...room,points:room.points.filter(p=>indices.includes(p.edge)),openings:room.openings.filter(o=>indices.includes(o.edge)),diagonals:[],radiators:(room.radiators||[]).filter(rd=>indices.includes(rd.edge))};
    const lg=legend(83,18,types,8);items.push(...lg.items);
    /* штамп и рамка */
    const st = stamp(PW - M - 150, PH - M - 36, 148, {
      project: input.project && input.project.name, room: room.name, date: input.project && input.project.date,
      master: input.project && input.project.master, scale: '1:'+sc, sheetNo: input.sheetNo, total: input.totalSheets,
    });
    items.push(...st.items);
    items.push({ t: 'rect', x: M / 2, y: M / 2, w: PW - M, h: PH - M, sw: 0.5, line: INK.wall });

    declash(items, [], { w: PW, h: PH });

    return { w: PW, h: PH, items, meta: { kind: 'elev', room: room.name, roomId:room.id, heights: heightStats(hv) } };
  }

  function miniPlan(room, x, y, size) {
    const items = [], c = room.pts, b = bbox(c);
    const k = size / Math.max(b.w, b.h || 1);
    const P = p => [x + (p[0] - b.x0) * k + (size - b.w * k) / 2, y + (p[1] - b.y0) * k + (size - b.h * k) / 2];
    const pts = c.map(P);
    items.push({ t: 'poly', pts:contourOf(room).map(P), close: true, w: 0.4, color: INK.wall, layer: LAYER.WALL });
    items.push({ t: 'text', x, y: y - 2.4, s: 'Схема помещения', size: 2.6, color: INK.wall, layer: LAYER.TEXT });
    const cc = centroid(pts);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], q2 = pts[(i + 1) % pts.length];
      const mx = (a[0] + q2[0]) / 2, my = (a[1] + q2[1]) / 2;
      const nx = mx - cc[0], ny = my - cc[1], L = Math.hypot(nx, ny) || 1;
      items.push({ t: 'text', x: mx + nx / L * 4.5, y: my + ny / L * 4.5, s: String(i + 1), size: 2.4, anchor: 'middle', color: INK.wall, layer: LAYER.TEXT });
    }
    return { items };
  }

  /* ---------- ГОСТ-символы инженерных точек ----------
     Рисуются из примитивов листа: розетка, выключатель, вода, канализация,
     отопление, вентиляция, слаботочка, газ. Центр — (cx, cy), размер ~3 мм. */
  function mepSymbol(group, cx, cy, items, layer) {
    const L = layer || LAYER.MEP, c = INK.wall, w = W_THIN;
    const line = (a, b) => items.push({ t: 'line', x1: cx + a[0], y1: cy + a[1], x2: cx + b[0], y2: cy + b[1], w, color: c, layer: L });
    const circle = r => items.push({ t: 'circle', cx, cy, r, sw: w, color: c, layer: L });
    const poly = pts => items.push({ t: 'poly', pts: pts.map(p => [cx + p[0], cy + p[1]]), close: true, w, color: c, layer: L });
    switch (String(group || 'power')) {
      case 'verticalPipe':
        circle(1.4); circle(.65); break;
      case 'Полотенцесушитель':
        poly([[-1.8,-1.2],[1.8,-1.2],[1.8,1.2],[-1.8,1.2]]);for(const x of [-.9,0,.9])line([x,-1.2],[x,1.2]);break;
      case 'Ванна': case 'Душевая кабина': case 'Инсталляция': case 'Унитаз':
        poly([[-1.8,-1.4],[1.8,-1.4],[1.8,1.4],[-1.8,1.4]]);if(group==='Унитаз')circle(.9);else if(group==='Ванна')poly([[-1.3,-.9],[1.3,-.9],[1.3,.9],[-1.3,.9]]);else{line([-1.8,-1.4],[1.8,1.4]);if(group==='Душевая кабина')line([1.8,-1.4],[-1.8,1.4]);}break;
      case 'thermostat':
        poly([[-1.4,-1.4],[1.4,-1.4],[1.4,1.4],[-1.4,1.4]]);line([-.9,.2],[-.3,-.5]);line([-.3,-.5],[.3,.5]);line([.3,.5],[.9,-.2]);break;
      case 'water':                        /* водорозетка: круг с отростком вниз */
        circle(1.5); line([0, 1.5], [0, 2.8]); break;
      case 'waste':                        /* канализация: квадрат с крестом */
        poly([[-1.4, -1.4], [1.4, -1.4], [1.4, 1.4], [-1.4, 1.4]]); line([-1.4, -1.4], [1.4, 1.4]); line([-1.4, 1.4], [1.4, -1.4]); break;
      case 'heat':                         /* радиатор: прямоугольник с диагональю */
        poly([[-1.6, -1.2], [1.6, -1.2], [1.6, 1.2], [-1.6, 1.2]]); line([-1.6, -1.2], [1.6, 1.2]); break;
      case 'air':                          /* вентиляция: квадрат с крестом */
        poly([[-1.4, -1.4], [1.4, -1.4], [1.4, 1.4], [-1.4, 1.4]]); line([-1.4, 0], [1.4, 0]); line([0, -1.4], [0, 1.4]); break;
      case 'data':                         /* слаботочка: ромб */
        poly([[-1.5, 0], [0, -1.5], [1.5, 0], [0, 1.5]]); break;
      case 'gas':                          /* газ: треугольник */
        poly([[-1.4, 1.1], [1.4, 1.1], [0, -1.6]]); break;
      case 'switch':                       /* выключатель: точка с крестом */
        circle(1.2); line([-1.7, -1.7], [1.7, 1.7]); line([-1.7, 1.7], [1.7, -1.7]); break;
      default:                             /* розетка: полукруг с двумя штрихами */
        circle(1.5); line([-0.8, -1.5], [-0.8, -2.5]); line([0.8, -1.5], [0.8, -2.5]); break;
    }
  }

  /* ---------- SVG из модели ---------- */
  function svg(page) {
    const out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + page.w + ' ' + page.h + '" width="100%" style="background:#fff">'];
    out.push('<rect width="' + page.w + '" height="' + page.h + '" fill="#fff"/>');
    for (const it of page.items) {
      if (it.t === 'line') out.push('<line x1="' + r1(it.x1) + '" y1="' + r1(it.y1) + '" x2="' + r1(it.x2) + '" y2="' + r1(it.y2) + '" stroke="' + (it.fill && !it.w ? 'none' : (it.color || INK.wall)) + '" stroke-width="' + (it.w || W_THIN) + '"' + (it.dash ? ' stroke-dasharray="' + it.dash + '"' : '') + '/>');
      else if (it.t === 'poly') out.push('<'+(it.close?'polygon':'polyline')+' points="' + it.pts.map(p => r1(p[0]) + ',' + r1(p[1])).join(' ') + '" fill="' + (it.fill || 'none') + '" stroke="' + (it.fill && !it.w ? 'none' : (it.color || INK.wall)) + '" stroke-width="' + (it.w || W_THIN) + '"' + (it.dash ? ' stroke-dasharray="' + it.dash + '"' : '') + '/>');
      else if (it.t === 'rect') out.push('<rect x="' + r1(it.x) + '" y="' + r1(it.y) + '" width="' + r1(it.w) + '" height="' + r1(it.h) + '" fill="' + (it.fill || 'none') + '" stroke="' + (it.line === false ? 'none' : (it.line || INK.wall)) + '" stroke-width="' + (it.sw || W_THIN) + '"' + (it.dash ? ' stroke-dasharray="' + it.dash + '"' : '') + '/>');
      else if (it.t === 'circle') out.push('<circle cx="' + r1(it.cx) + '" cy="' + r1(it.cy) + '" r="' + r1(it.r) + '" fill="' + (it.fill || 'none') + '" stroke="' + (it.color || INK.wall) + '" stroke-width="' + (it.sw || W_THIN) + '"/>');
      else if (it.t === 'text') out.push('<text x="' + r1(it.x) + '" y="' + r1(it.y) + '" font-family="Roboto,system-ui,sans-serif" font-size="' + (it.size || 2.5) + '" fill="' + (it.color || INK.wall) + '"' + (it.anchor ? ' text-anchor="' + it.anchor + '"' : '') + (it.rot ? ' transform="rotate(' + it.rot + ' ' + r1(it.x) + ' ' + r1(it.y) + ')"' : '') + '>' + esc(it.s) + '</text>');
    }
    out.push('</svg>');
    return out.join('');
  }
  function svgAll(pages){let y=0;const body=pages.map(pg=>{const a='<g transform="translate(0 '+y+')">'+svg(pg).replace(/^<svg[^>]*>/,'').replace(/<\/svg>$/,'')+'</g>';y+=pg.h;return a;});return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+Math.max(...pages.map(p=>p.w),1)+' '+y+'">'+body.join('')+'</svg>';}
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  /* Кириллица в DXF: файл остаётся ASCII, символы пишутся как \U+XXXX (понимает AutoCAD и совместимые). */
  const dxfText = s => s.replace(/[^\x20-\x7e]/gu, ch => '\\U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'));

  /* Сдвиг элемента по вертикали — листы в одном DXF не накладываются друг на друга. */
  function shiftItem(it, dy) {
    if (!dy) return it;
    const o = Object.assign({}, it);
    if (it.t === 'line') { o.y1 += dy; o.y2 += dy; }
    else if (it.t === 'poly') o.pts = it.pts.map(p => [p[0], p[1] + dy]);
    else if (it.t === 'rect') o.y += dy;
    else if (it.t === 'circle') o.cy += dy;
    else if (it.t === 'text') o.y += dy;
    return o;
  }

  /* ---------- DXF из модели: те же слои, что в PDF ----------
     Принимает лист или массив листов: на выходе один корректный документ. */
  function dxf(input) {
    const pages = Array.isArray(input) ? input : [input];
    const modelItems = [];
    let dy = 0;
    for (const pg of pages) {
      for (const it of (pg.items || [])) modelItems.push(shiftItem(it, dy));
      dy += (pg.h || 297) + 20;
    }
    const out = [];
    const T = (...a) => out.push(...a.map(String));
    const f = v => (Math.round(v * 1000) / 1000).toString();
    let handle = 0x100;
    const H = () => (handle++).toString(16).toUpperCase();
    const layers = [...new Set(modelItems.map(i => i.layer).filter(Boolean))];
    const names = [...new Set(['0',...Object.values(LAYER),...layers])];

    T(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1021', 9, '$MEASUREMENT', 70, 1, 9, '$INSUNITS', 70, 4, 9, '$HANDSEED', 5, 'FFFF', 0, 'ENDSEC');

    T(0, 'SECTION', 2, 'TABLES');
    T(0, 'TABLE', 2, 'LTYPE', 5, H(), 100, 'AcDbSymbolTable', 70, 2);
    T(0, 'LTYPE', 5, H(), 100, 'AcDbSymbolTableRecord', 100, 'AcDbLinetypeTableRecord',
      2, 'CONTINUOUS', 70, 0, 3, '', 72, 65, 73, 0, 40, 0);
    T(0,'LTYPE',5,H(),100,'AcDbSymbolTableRecord',100,'AcDbLinetypeTableRecord',2,'DASHED',70,0,3,'Dashed',72,65,73,2,40,12,49,6,74,0,49,-6,74,0);
    T(0, 'ENDTAB');
    T(0, 'TABLE', 2, 'LAYER', 5, H(), 100, 'AcDbSymbolTable', 70, names.length);
    for (const name of names) {
      T(0, 'LAYER', 5, H(), 100, 'AcDbSymbolTableRecord', 100, 'AcDbLayerTableRecord',
        2, name, 70, 0, 62, name === LAYER.HATCH ? 8 : 7, 6, 'CONTINUOUS', 370, name === LAYER.WALL ? 50 : name === LAYER.HATCH ? 25 : 18);
    }
    T(0, 'ENDTAB');
    T(0,'TABLE',2,'STYLE',5,H(),100,'AcDbSymbolTable',70,1,0,'STYLE',5,H(),100,'AcDbSymbolTableRecord',100,'AcDbTextStyleTableRecord',2,'STANDARD',70,0,40,0,41,1,50,0,71,0,42,2.5,3,'arial.ttf',4,'',0,'ENDTAB');
    T(0, 'ENDSEC');

    T(0, 'SECTION', 2, 'ENTITIES');
    const head = (type,lay,dash) => {T(0,type,5,H(),100,'AcDbEntity',8,lay);if(dash)T(6,'DASHED');};
    const seen=new Set();
    for (const it of modelItems) {
      const key=JSON.stringify(it);if(seen.has(key))continue;seen.add(key);
      const lay = it.layer || '0';
      if (it.t === 'line') {
        if(Math.hypot(it.x2-it.x1,it.y2-it.y1)<.001)continue;
        head('LINE', lay,it.dash);
        T(100, 'AcDbLine', 10, f(it.x1), 20, f(-it.y1), 30, 0, 11, f(it.x2), 21, f(-it.y2), 31, 0);
      } else if (it.t === 'poly') {
        const pts=it.pts.filter((p,i,a)=>i===0||dist(p,a[i-1])>.001);if(pts.length<2)continue;
        if(it.fill&&it.close&&pts.length>=3){head('HATCH',lay);T(100,'AcDbHatch',10,0,20,0,30,0,210,0,220,0,230,1,2,'SOLID',70,1,71,0,91,1,92,2,72,0,73,1,93,pts.length);for(const p of pts)T(10,f(p[0]),20,f(-p[1]));T(97,0,75,0,76,1,98,0);}
        else{head('LWPOLYLINE',lay);T(100,'AcDbPolyline',90,pts.length,70,it.close?1:0);for(const p of pts)T(10,f(p[0]),20,f(-p[1]));}
      } else if (it.t === 'rect') {
        head('LWPOLYLINE', lay);
        T(100, 'AcDbPolyline', 90, 4, 70, 1);
        for (const p of [[it.x, it.y], [it.x + it.w, it.y], [it.x + it.w, it.y + it.h], [it.x, it.y + it.h]]) T(10, f(p[0]), 20, f(-p[1]));
      } else if (it.t === 'circle') {
        head('CIRCLE', lay);
        T(100, 'AcDbCircle', 10, f(it.cx), 20, f(-it.cy), 30, 0, 40, f(it.r));
      } else if (it.t === 'text') {
        head('TEXT', lay);
        T(100, 'AcDbText', 10, f(it.x), 20, f(-it.y), 30, 0, 40, f(it.size || 2.5), 1, String(it.s).replace(/[\r\n]+/g,' '), 7, 'STANDARD');
        if (it.rot) T(50, f(-it.rot));
        if (it.anchor === 'middle') T(72, 1, 11, f(it.x), 21, f(-it.y), 31, 0, 100, 'AcDbText');
        else if (it.anchor === 'end') T(72, 2, 11, f(it.x), 21, f(-it.y), 31, 0, 100, 'AcDbText');
      }
    }
    T(0, 'ENDSEC', 0, 'EOF');
    return out.join('\n');
  }

  const sub = d => String(d).replace(/[0-9]/g, ch => '₀₁₂₃₄₅₆₇₈₉'[+ch]);

  window.ProSheets = { RELEASE, isBox,equipmentPlan,equipmentElevation,pipeMark,riserMark,fixtureMark,pointDetails,isFixture,route, diagonalLabel, radiatorPlan, radiatorElevation, pointName, mm, planSheet, elevSheet, heights, heightStats, svg, svgAll, dxf, LAYER, table, stamp, declash, box, mepSymbol, edgeAt, edgePath, contourOf, openingIntervals, wallGraphic, roomLabel, chainSegments, chainDraw, legend, drawPointMarks, segLine, bbox };
})();

