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
  const LAYER = { WALL: 'WALLS', DIM: 'DIMENSIONS', OPEN: 'OPENINGS', MEP: 'MEP_POINTS', H: 'HEIGHTS', TEXT: 'TEXT' };
  const INK = { wall: '#111', dim: '#333', thin: '#555', note: '#444', faint: '#888' };
  const W_WALL = 0.6, W_DIM = 0.18, W_THIN = 0.15;

  /* ---------- служебное ---------- */
  const r1 = v => Math.round(v * 10) / 10;
  const fmt = (v, d) => v.toFixed(d == null ? 0 : d).replace('.', ',');
  const SIZES = { A4: [297, 210], A3: [420, 297], A2: [594, 420] };

  const names = {socket:'Розетка',socket2:'Двойная розетка',socket3:'Тройная розетка',socket4:'Четверная розетка',socket_power:'Силовая розетка',output:'Электровывод',thermostat:'Терморегулятор',switch:'Выключатель',switch_pass:'Проходной выключатель',chandelier:'Люстра',light:'Светильник',spot:'Точечный светильник',walllamp:'Бра',panel:'Электрощит',lan:'Интернет-розетка',tv:'ТВ-розетка',water_c:'Холодная вода',water_h:'Горячая вода',sewer:'Канализация',radiator:'Радиатор',pipe:'Труба',door:'Дверь',window:'Окно',ac:'Кондиционер',power:'Электрика',water:'Водоснабжение'};
  const pointName = p => names[p.type] || (/^[a-z_0-9]+$/i.test(p.type || '') ? 'Инженерная точка' : p.type) || 'Инженерная точка';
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
      const valid=b=>inside(b,limit)&&!obstacles.some(o=>hit(b,o))&&!placed.some(o=>hit(b,o))&&!segments.some(seg=>crosses(b,seg));
      let chosen=null; const dir=t.out||[0,-1], angle=Math.atan2(dir[1],dir[0]);
      for(let r=0;r<=Math.hypot(limit.w,limit.h)&&!chosen;r+=2) {
        for(let j=0;j<(r?16:1);j++) { const theta=angle+(j%2?1:-1)*Math.ceil(j/2)*Math.PI/8; const dx=r*Math.cos(theta),dy=r*Math.sin(theta); const b=pad({...base,x:base.x+dx,y:base.y+dy}); if(valid(b)){chosen={dx,dy,b};break;} }
      }
      if(!chosen){t.layoutWarning=true;placed.push(pad(base));continue;}
      t.x+=chosen.dx;t.y+=chosen.dy;t.box=box(t.s,t.x,t.y,t.size,t.anchor);placed.push(chosen.b);
      if(t.source || Math.hypot(chosen.dx,chosen.dy)>1) {
        const a=t.source||origin, b=chosen.b;
        const end=[Math.max(b.x,Math.min(a[0],b.x+b.w)),Math.max(b.y,Math.min(a[1],b.y+b.h))];
        const seg=[a,end];
        if(!placed.slice(0,-1).some(o=>crosses(o,seg))) {items.push({t:'line',x1:a[0],y1:a[1],x2:end[0],y2:end[1],w:.12,color:INK.thin,layer:t.layer});segments.push(seg);}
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
      ['Стадия', 'Обмерный чертёж'],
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

  /* ---------- лист 1: план помещения ---------- */
  function planSheet(input) {
    const room = input.room, hv = heights(room), n = room.pts.length;
    const [PW, PH] = SIZES[input.sheet || 'A3'];
    const M = 16;                                            // поля
    const tableW = 140;                                      // правая колонка
    const drawW = PW - M * 2 - tableW - 8, drawH = PH - M * 2 - 24;

    /* Масштаб подбираем так, чтобы чертёж занимал лист: из ряда стандартных
       берём самый крупный, который ещё помещается в поле чертежа. */
    const rb = bbox(room.pts);
    const needW = rb.w * 1000 / (drawW - 30), needH = rb.h * 1000 / (drawH - 30);
    const need = Math.max(needW, needH, 1);
    const scale = [10, 15, 20, 25, 30, 40, 50, 75, 100, 200, 500, 1000].find(s => s >= need) || Math.ceil(need / 100) * 100;

    const paper = p => [p[0] * 1000 / scale, p[1] * 1000 / scale];
    const pb = bbox(room.pts.map(paper));
    const ox = M + (drawW - pb.w) / 2 - pb.x0;
    const oy = M + (drawH - pb.h) / 2 - pb.y0;
    const T = p => { const q = paper(p); return [q[0] + ox, q[1] + oy]; };

    const items = [], obstacles = [];
    const c = room.pts.map(T);
    const cc = centroid(c);
    const areaM2 = area(room.pts);
    const titleY = (room.points || []).some(p=>p.edge==null && p.x!=null && p.y!=null && Math.hypot(T([p.x,p.y])[0]-cc[0],T([p.x,p.y])[1]-cc[1])<18) ? cc[1]-18 : cc[1];

    /* контур стен — толстая линия */
    items.push({ t: 'poly', pts: c, close: true, w: W_WALL, color: INK.wall, layer: LAYER.WALL });
    for (let i = 0; i < n; i++) {
      const a = c[i], q = c[(i + 1) % n];
      obstacles.push({ x: Math.min(a[0], q[0]) - 1.5, y: Math.min(a[1], q[1]) - 1.5, w: Math.abs(q[0] - a[0]) + 3, h: Math.abs(q[1] - a[1]) + 3 });
    }

    /* диагонали для проверки геометрии */
    if (n >= 4) {
      for (let i = 0; i < Math.min(n, 8); i += 2) {
        const a = c[i], q = c[(i + 3) % n];
        items.push({ t: 'line', x1: a[0], y1: a[1], x2: q[0], y2: q[1], w: 0.13, dash: '1.2 1.2', color: INK.faint, layer: LAYER.DIM });
      }
    }

    /* подписи внутри контура */
    items.push({ t: 'text', x: cc[0], y: titleY - 9.5, s: 'ПОМЕЩЕНИЕ', size: 2.4, anchor: 'middle', color: INK.note, layer: LAYER.TEXT });
    items.push({ t: 'text', x: cc[0], y: titleY, s: String(room.name || '1'), size: 6.5, anchor: 'middle', color: INK.wall, layer: LAYER.TEXT });
    items.push({ t: 'text', x: cc[0], y: titleY + 5.4, s: 'S = ' + fmt(areaM2, 2) + ' м²', size: 3, anchor: 'middle', color: INK.wall, layer: LAYER.TEXT });

    /* отметки высот углов h1..hn */
    hv.forEach((h, i) => {
      const v = c[i], nx = v[0] - cc[0], ny = v[1] - cc[1], L = Math.hypot(nx, ny) || 1;
      const d = -7;
      const px = v[0] - nx / L * d, py = v[1] - ny / L * d;
      const s = 'h' + sub(i + 1) + '=' + h;
      const t = { t: 'text', x: px, y: py, s, size: 2.2, anchor: 'middle', color: INK.wall, layer: LAYER.H, box: box(s, px, py, 2.2, 'middle'), out: [nx / L, ny / L] };
      t.source = v;
      items.push(t);
    });

    /* размерные цепочки снаружи */
    const dims = [];
    for (let i = 0; i < n; i++) {
      const a = c[i], q = c[(i + 1) % n];
      const mx = (a[0] + q[0]) / 2, my = (a[1] + q[1]) / 2;
      const nx = mx - cc[0], ny = my - cc[1], L = Math.hypot(nx, ny) || 1;
      const off = dist(a,q)<30 ? 12 + (i%3)*5 : 7.5, ox2 = nx / L * off, oy2 = ny / L * off;
      const a2 = [a[0] + ox2, a[1] + oy2], q2 = [q[0] + ox2, q[1] + oy2];
      items.push({ t: 'line', x1: a2[0], y1: a2[1], x2: q2[0], y2: q2[1], w: W_THIN, color: INK.dim, layer: LAYER.DIM });
      items.push({ t: 'line', x1: a[0], y1: a[1], x2: a2[0], y2: a2[1], w: 0.1, color: INK.faint, layer: LAYER.DIM });
      items.push({ t: 'line', x1: q[0], y1: q[1], x2: q2[0], y2: q2[1], w: 0.1, color: INK.faint, layer: LAYER.DIM });
      const edge = (room.edges || [])[i] || {};
      const len = Math.round((edge.len || dist(room.pts[i], room.pts[(i + 1) % n])) * 1000);
      const s = String(len) + (edge.curve ? ' (дуга)' : '');
      const tx = mx + ox2 * 1.12, ty = my + oy2 * 1.12;
      dims.push({ t: 'text', x: tx, y: ty, s, size: 2.3, anchor: 'middle', color: INK.wall, layer: LAYER.DIM, box: box(s, tx, ty, 2.3, 'middle'), out: [nx / L, ny / L], _mid: [mx, my] });
      if (edge.curve && edge.radius) {
        const rs = 'R=' + Math.round(edge.radius * 1000);
        dims.push({ t: 'text', x: tx + nx / L * 4, y: ty + ny / L * 4, s: rs, size: 2.1, anchor: 'middle', color: INK.note, layer: LAYER.DIM, box: box(rs, tx + nx / L * 4, ty + ny / L * 4, 2.1, 'middle'), out: [nx / L, ny / L] });
      }
    }
    items.push(...dims);

    /* проёмы: символ на стене + маркировка */
    const opRows = [];
    const opCount = { door: 0, window: 0 };
    (room.openings || []).forEach(o => {
      const e = (room.edges || [])[o.edge] || {};
      const a = room.pts[o.edge], q = room.pts[(o.edge + 1) % n];
      const L = e.len || dist(a, q);
      const t0 = Math.max(0, Math.min(1, (o.offset || 0) / L));
      const t1 = Math.max(0, Math.min(1, ((o.offset || 0) + (o.w || 0.9)) / L));
      const P = t => { const x = a[0] + (q[0] - a[0]) * t, y = a[1] + (q[1] - a[1]) * t; return T([x, y]); };
      const p0 = P(t0), p1 = P(t1);
      const mark = (o.type === 'door' ? 'Д-' : 'О-') + (++opCount[o.type === 'door' ? 'door' : 'window']);
      items.push({ t: 'line', x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], w: 1.4, color: '#fff', layer: LAYER.OPEN });
      items.push({ t: 'line', x1: p0[0], y1: p0[1], x2: p1[0], y2: p1[1], w: W_THIN, color: INK.wall, layer: LAYER.OPEN });
      const mx = (p0[0] + p1[0]) / 2, my = (p0[1] + p1[1]) / 2;
      const nx = mx - cc[0], ny = my - cc[1], LL = Math.hypot(nx, ny) || 1;
      const lx = mx + nx / LL * 5, ly = my + ny / LL * 5;
      items.push({ t: 'line', x1: mx, y1: my, x2: lx, y2: ly, w: 0.12, color: INK.thin, layer: LAYER.OPEN });
      const s = mark;
      items.push({ t: 'text', x: lx, y: ly, s, size: 2.3, anchor: 'middle', color: INK.wall, layer: LAYER.OPEN, box: box(s, lx, ly, 2.3, 'middle'), out: [nx / LL, ny / LL] });
      opRows.push([mark, o.type === 'door' ? 'дверь' : 'окно', Math.round((o.w || 0) * 1000) + ' × ' + Math.round((o.h || 2.1) * 1000),
        o.type === 'window' ? mm(o.sill) : '—', o.open || '—']);
    });

    /* инженерные точки */
    const ptRows = [];
    (room.points || []).forEach((p, i) => {
      const e = (room.edges || [])[p.edge] || {};
      const a = room.pts[p.edge], q = room.pts[(p.edge + 1) % n];
      const L = a && q ? (e.len || dist(a,q)) : 0;
      const t = L ? Math.max(0, Math.min(1, (p.offset || 0) / L)) : 0;
      const w = p.edge == null ? (p.x != null && p.y != null ? T([p.x,p.y]) : null) : T([a[0]+(q[0]-a[0])*t,a[1]+(q[1]-a[1])*t]);
      const mark = 'Т-' + (i+1);
      ptRows.push([mark, pointName(p), p.edge == null ? '—' : p.edge+1, mm(p.offset), mm(p.height)]);
      if (!w) return;
      mepSymbol(p.group || p.type || 'power', w[0], w[1], items);
      items.push({ t: 'text', x: w[0] + 2.8, y: w[1] - 1.6, s: mark, size: 2.4, color: INK.wall, layer: LAYER.MEP, box: box(mark,w[0]+2.8,w[1]-1.6,2.4,'start'), out:[1,-0.5] });

    });

    /* правая колонка: таблицы, легенда и штамп */
    const side = [];
    const tx0 = PW - M - tableW + 2;
    const stampTop = PH - M - 36;
    let ty = M;
    const hs = heightStats(hv);
    const t1 = table(tx0, ty, [{ title: '№', w: 9 }, { title: 'Наименование', w: 44 }, { title: 'S, м²', w: 20, align: 'end' }, { title: 'P, мм', w: 20, align: 'end' }, { title: 'Высота, мм', w: 35, align: 'end' }],
      [['1', room.name || 'Помещение', fmt(areaM2, 2), String(Math.round(((room.edges || []).reduce((s, e) => s + (e.len || 0), 0)) * 1000)), hs.min + '–' + hs.max]],
      { title: 'Экспликация помещений', grid: true, size: 2.6, rowH: 5.2 });
    side.push(...t1.items); ty += t1.h + 6;

    if (opRows.length) {
      const t2 = table(tx0, ty, [{ title: 'Марка', w: 13 }, { title: 'Тип', w: 15 }, { title: 'Ш × В', w: 24, align: 'end' }, { title: 'Подок., мм', w: 22, align: 'end' }, { title: 'Откр.', w: 18 }], opRows,
        { title: 'Ведомость проёмов', grid: true, size: 2.6, rowH: 5.2 });
      side.push(...t2.items); ty += t2.h + 6;
    }
    if (ptRows.length) {
      const t3 = table(tx0, ty, [{ title: 'Марка', w: 13 }, { title: 'Наименование', w: 54 }, { title: 'Стена', w: 15 }, { title: 'От угла, мм', w: 27, align: 'end' }, { title: 'От пола, мм', w: 29, align: 'end' }], ptRows,
        { title: 'Экспликация инженерных точек', grid: true, size: 2.6, rowH: 5.2 });
      side.push(...t3.items); ty += t3.h + 6;
    }

    /* легенда: если она не помещается над штампом, уводим её под чертёж слева */
    const lgRoom = stampTop - 4 - ty;
    const lg = legend(tx0, ty);
    if (lg.h + 4 <= lgRoom) { side.push(...lg.items); ty += lg.h + 4; }
    else {
      const lg2 = legend(M + 4, PH - M - 34);
      side.push(...lg2.items);
    }

    /* штамп */
    const st = stamp(PW - M - tableW + 2, stampTop, tableW - 2, {
      project: input.project && input.project.name, room: room.name, date: input.project && input.project.date,
      master: input.project && input.project.master, scale: '1:' + scale, sheetNo: input.sheetNo, total: input.totalSheets,
    });
    side.push(...st.items);

    /* подписи чертежа разводим с учётом таблиц и штампа */
    const textObstacles = [
      { x: tx0 - 2, y: M - 2, w: (PW - M + 2) - (tx0 - 2), h: (ty + 2) - (M - 2) },
      { x: PW - M - tableW + 2, y: stampTop, w: tableW, h: 40 },
    ];
    declash(items, textObstacles, { w: PW, h: PH, bounds:{x:10,y:10,w:tx0-14,h:PH-20} });

    /* рамка листа */
    side.push({ t: 'rect', x: M / 2, y: M / 2, w: PW - M, h: PH - M, sw: 0.5, line: INK.wall });

    return { w: PW, h: PH, items: items.concat(side), meta: { kind: 'plan', room: room.name, area: areaM2, heights: hs } };
  }

  /* ---------- легенда условных обозначений ---------- */
  function legend(x, y) {
    const items = [], rows = [
      ['Стена (внутренний обмер)', 'line', W_WALL, null],
      ['Размеры и выноски', 'line', W_DIM, null],
      ['Диагональ проверки', 'line', 0.13, '1.2 1.2'],
      ['Отметка высоты угла', 'text', 0, 'h₁'],
      ['Розетка', 'circle', W_THIN, null],
      ['Выключатель', 'circle', 0.3, null],
    ];
    items.push({ t: 'text', x, y: y - 1.4, s: 'Условные обозначения', size: 2.8, color: INK.wall, layer: LAYER.TEXT });
    let cy = y + 2.4;
    for (const [name, kind, w, dash] of rows) {
      if (kind === 'line') items.push({ t: 'line', x1: x, y1: cy + 1.2, x2: x + 10, y2: cy + 1.2, w: w || W_THIN, dash, color: INK.wall, layer: LAYER.TEXT });
      else if (kind === 'circle') items.push({ t: 'circle', cx: x + 5, cy: cy + 1.2, r: 1.4, sw: w || W_THIN, color: INK.wall, layer: LAYER.TEXT });
      else items.push({ t: 'text', x: x + 4, y: cy + 2, s: 'h₁', size: 2.2, color: INK.wall, layer: LAYER.TEXT });
      items.push({ t: 'text', x: x + 13, y: cy + 2, s: name, size: 2.1, color: INK.note, layer: LAYER.TEXT });
      cy += 4.2;
    }
    return { items, h: cy - y };
  }

  /* ---------- лист 2: развёртки стен ---------- */
  function elevSheet(input) {
    const room = input.room, hv = heights(room), n = room.pts.length;
    const [PW, PH] = SIZES[input.sheet || 'A3'];
    const M = 16;
    const items = [];
    const hMax = Math.max(...hv, 1000);

    /* Место под мини-схему сверху и штамп снизу — сетка развёрток между ними. */
    const MINI_H = 66, STAMP_H = 40;
    const gridTop = M + MINI_H;
    const gridBottom = PH - M - STAMP_H;
    const cols = n <= 4 ? 2 : 3, rows = Math.max(1, Math.ceil(n / cols));
    const cellW = (PW - M * 2) / cols;
    const cellH = Math.max(40, (gridBottom - gridTop) / rows);

    /* мини-схема помещения */
    const mini = miniPlan(room, M, M, 56);
    items.push(...mini.items);

    for (let i = 0; i < n; i++) {
      const col = i % cols, row = Math.floor(i / cols);
      const x0 = M + col * cellW, y0 = gridTop + row * cellH;
      const edge = (room.edges || [])[i] || {};
      const lenMm = Math.round((edge.len || dist(room.pts[i], room.pts[(i + 1) % n])) * 1000);
      const hL = hv[i], hR = hv[(i + 1) % n];
      /* внутри ячейки: 8 мм на заголовок, 6 мм на подпись длины снизу, 8 мм запаса */
      const wAvail = cellW - 26, hAvail = Math.max(20, cellH - 26);
      const kx = Math.min(wAvail / Math.max(lenMm, 1), hAvail / Math.max(hMax, 1), 0.09);
      const ky = kx;
      const wD = lenMm * kx, hLd = hL * ky, hRd = hR * ky;

      items.push({ t: 'text', x: x0, y: y0 + 3, s: 'Развёртка стены №' + (i + 1), size: 2.9, color: INK.wall, layer: LAYER.TEXT });
      items.push({ t: 'text', x: x0, y: y0 + 7, s: 'Угол ' + (i + 1) + ' — Угол ' + ((i + 1) % n + 1) + (edge.curve ? '  ·  по дуге L=' + lenMm : ''), size: 2.1, color: INK.note, layer: LAYER.TEXT });

      const baseY = y0 + 12 + hAvail;                 // уровень пола развёртки
      const ax = x0 + 12, bx = ax + wD;
      items.push({ t: 'poly', pts: [[ax, baseY], [bx, baseY], [bx, baseY - hRd], [ax, baseY - hLd]], close: true, w: W_WALL, color: INK.wall, layer: LAYER.WALL });
      items.push({ t: 'line', x1: ax, y1: baseY, x2: bx, y2: baseY, w: W_WALL, color: INK.wall, layer: LAYER.WALL });

      /* высоты по краям: слева и справа от развёртки, с выносками */
      items.push({ t: 'line', x1: ax - 4.5, y1: baseY, x2: ax - 4.5, y2: baseY - hLd, w: 0.12, color: INK.thin, layer: LAYER.H });
      items.push({ t: 'text', x: ax - 5.5, y: baseY - hLd / 2, s: String(hL), size: 2.2, anchor: 'middle', rot: -90, color: INK.wall, layer: LAYER.H });
      items.push({ t: 'line', x1: bx + 4.5, y1: baseY, x2: bx + 4.5, y2: baseY - hRd, w: 0.12, color: INK.thin, layer: LAYER.H });
      items.push({ t: 'text', x: bx + 7.5, y: baseY - hRd / 2, s: String(hR), size: 2.2, anchor: 'middle', rot: -90, color: INK.wall, layer: LAYER.H });
      items.push({ t: 'text', x: (ax + bx) / 2, y: baseY + 4.5, s: String(lenMm), size: 2.2, anchor: 'middle', color: INK.wall, layer: LAYER.DIM });

      const region={x:x0+1,y:y0+8,w:cellW-2,h:cellH-9};
      /* проёмы на этой стене */
      (room.openings || []).filter(o => o.edge === i).forEach(o => {
        const ow = (o.w || 0.9) * 1000 * kx, oh = (o.h || 2.1) * 1000 * ky;
        const off = (o.offset || 0) * 1000 * kx;
        const sill = o.type === 'window' ? (o.sill ?? 0) * 1000 * ky : 0;
        const rx = ax + off, ry = baseY - sill - oh;
        items.push({ t: 'rect', x: rx, y: ry, w: ow, h: oh, sw: W_THIN, line: INK.wall });
        const label=Math.round((o.w || 0)*1000)+'×'+Math.round((o.h || 2.1)*1000); const lx=rx+ow/2,ly=ry-2; items.push({t:'text',x:lx,y:ly,s:label,size:2.1,anchor:'middle',color:INK.note,layer:LAYER.OPEN,box:box(label,lx,ly,2.1,'middle'),out:[0,-1],region,source:[lx,ry]});
      });
      (room.points || []).forEach((p,j)=>{if(p.edge!==i || p.height==null || p.offset==null) return; const x=ax+p.offset*1000*kx,y=baseY-p.height*1000*ky; if(x<ax||x>bx||y<baseY-Math.max(hLd,hRd)||y>baseY)return; mepSymbol(p.group||p.type,x,y,items); const mark='Т-'+(j+1); items.push({t:'text',x:x+2,y:y-2,s:mark,size:1.9,color:INK.wall,layer:LAYER.MEP,box:box(mark,x+2,y-2,1.9),out:[1,-1],region,source:[x,y]});});
    }

    /* штамп и рамка */
    const st = stamp(PW - M - 150, PH - M - 36, 148, {
      project: input.project && input.project.name, room: room.name, date: input.project && input.project.date,
      master: input.project && input.project.master, scale: 'По размерам', sheetNo: input.sheetNo, total: input.totalSheets,
    });
    items.push(...st.items);
    items.push({ t: 'rect', x: M / 2, y: M / 2, w: PW - M, h: PH - M, sw: 0.5, line: INK.wall });

    declash(items, [], { w: PW, h: PH });

    return { w: PW, h: PH, items, meta: { kind: 'elev', room: room.name, heights: heightStats(hv) } };
  }

  function miniPlan(room, x, y, size) {
    const items = [], c = room.pts, b = bbox(c);
    const k = size / Math.max(b.w, b.h || 1);
    const P = p => [x + (p[0] - b.x0) * k + (size - b.w * k) / 2, y + (p[1] - b.y0) * k + (size - b.h * k) / 2];
    const pts = c.map(P);
    items.push({ t: 'poly', pts, close: true, w: 0.4, color: INK.wall, layer: LAYER.WALL });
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
      if (it.t === 'line') out.push('<line x1="' + r1(it.x1) + '" y1="' + r1(it.y1) + '" x2="' + r1(it.x2) + '" y2="' + r1(it.y2) + '" stroke="' + (it.color || INK.wall) + '" stroke-width="' + (it.w || W_THIN) + '"' + (it.dash ? ' stroke-dasharray="' + it.dash + '"' : '') + '/>');
      else if (it.t === 'poly') out.push('<polygon points="' + it.pts.map(p => r1(p[0]) + ',' + r1(p[1])).join(' ') + '" fill="' + (it.fill || 'none') + '" stroke="' + (it.color || INK.wall) + '" stroke-width="' + (it.w || W_THIN) + '"' + (it.dash ? ' stroke-dasharray="' + it.dash + '"' : '') + '/>');
      else if (it.t === 'rect') out.push('<rect x="' + r1(it.x) + '" y="' + r1(it.y) + '" width="' + r1(it.w) + '" height="' + r1(it.h) + '" fill="' + (it.fill || 'none') + '" stroke="' + (it.line === false ? 'none' : (it.line || INK.wall)) + '" stroke-width="' + (it.sw || W_THIN) + '"' + (it.dash ? ' stroke-dasharray="' + it.dash + '"' : '') + '/>');
      else if (it.t === 'circle') out.push('<circle cx="' + r1(it.cx) + '" cy="' + r1(it.cy) + '" r="' + r1(it.r) + '" fill="' + (it.fill || 'none') + '" stroke="' + (it.color || INK.wall) + '" stroke-width="' + (it.sw || W_THIN) + '"/>');
      else if (it.t === 'text') out.push('<text x="' + r1(it.x) + '" y="' + r1(it.y) + '" font-family="Roboto,system-ui,sans-serif" font-size="' + (it.size || 2.5) + '" fill="' + (it.color || INK.wall) + '"' + (it.anchor ? ' text-anchor="' + it.anchor + '"' : '') + (it.rot ? ' transform="rotate(' + it.rot + ' ' + r1(it.x) + ' ' + r1(it.y) + ')"' : '') + '>' + esc(it.s) + '</text>');
    }
    out.push('</svg>');
    return out.join('');
  }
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
    const names = ['0', ...layers];

    T(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$INSUNITS', 70, 4, 9, '$HANDSEED', 5, 'FFFF', 0, 'ENDSEC');

    T(0, 'SECTION', 2, 'TABLES');
    T(0, 'TABLE', 2, 'LTYPE', 5, H(), 100, 'AcDbSymbolTable', 70, 1);
    T(0, 'LTYPE', 5, H(), 100, 'AcDbSymbolTableRecord', 100, 'AcDbLinetypeTableRecord',
      2, 'CONTINUOUS', 70, 0, 3, '', 72, 65, 73, 0, 40, 0);
    T(0, 'ENDTAB');
    T(0, 'TABLE', 2, 'LAYER', 5, H(), 100, 'AcDbSymbolTable', 70, names.length);
    for (const name of names) {
      T(0, 'LAYER', 5, H(), 100, 'AcDbSymbolTableRecord', 100, 'AcDbLayerTableRecord',
        2, name, 70, 0, 62, name === '0' ? 7 : 3, 6, 'CONTINUOUS');
    }
    T(0, 'ENDTAB');
    T(0, 'ENDSEC');

    T(0, 'SECTION', 2, 'ENTITIES');
    const head = (type, lay) => T(0, type, 5, H(), 100, 'AcDbEntity', 8, lay);
    for (const it of modelItems) {
      const lay = it.layer || '0';
      if (it.t === 'line') {
        head('LINE', lay);
        T(100, 'AcDbLine', 10, f(it.x1), 20, f(-it.y1), 30, 0, 11, f(it.x2), 21, f(-it.y2), 31, 0);
      } else if (it.t === 'poly') {
        head('LWPOLYLINE', lay);
        T(100, 'AcDbPolyline', 90, it.pts.length, 70, it.close ? 1 : 0);
        for (const p of it.pts) T(10, f(p[0]), 20, f(-p[1]));
      } else if (it.t === 'rect') {
        head('LWPOLYLINE', lay);
        T(100, 'AcDbPolyline', 90, 4, 70, 1);
        for (const p of [[it.x, it.y], [it.x + it.w, it.y], [it.x + it.w, it.y + it.h], [it.x, it.y + it.h]]) T(10, f(p[0]), 20, f(-p[1]));
      } else if (it.t === 'circle') {
        head('CIRCLE', lay);
        T(100, 'AcDbCircle', 10, f(it.cx), 20, f(-it.cy), 30, 0, 40, f(it.r));
      } else if (it.t === 'text') {
        head('TEXT', lay);
        T(100, 'AcDbText', 10, f(it.x), 20, f(-it.y), 30, 0, 40, f(it.size || 2.5), 1, dxfText(String(it.s)));
        if (it.rot) T(50, f(it.rot));
        if (it.anchor === 'middle') T(72, 1, 11, f(it.x), 21, f(-it.y), 31, 0, 100, 'AcDbText');
        else if (it.anchor === 'end') T(72, 2, 11, f(it.x), 21, f(-it.y), 31, 0, 100, 'AcDbText');
      }
    }
    T(0, 'ENDSEC', 0, 'EOF');
    return out.join('\n');
  }

  const sub = d => String(d).replace(/[0-9]/g, ch => '₀₁₂₃₄₅₆₇₈₉'[+ch]);

  window.ProSheets = { pointName, mm, planSheet, elevSheet, heights, heightStats, svg, dxf, LAYER, table, stamp, declash, box, mepSymbol };
})();

