/* Обмерная документация «Замер»: вкладка «Документация», высоты по углам, экспорт PDF/DXF/IFC/SVG/JSON/CSV/ZIP.
   Надстраивается над приложением отдельным файлом, index.html почти не меняется.
   Важно: состояние приложения объявлено через const/let, поэтому обращаемся к нему по именам,
   а не через window (иначе получаем undefined). Доступ проверяем через typeof. */
(function () {
  'use strict';
  const has = n => { try { return typeof eval(n) !== 'undefined'; } catch (e) { return false; } };
  const call = (n, ...a) => { try { return typeof eval(n) === 'function' ? eval(n)(...a) : null; } catch (e) { return null; } };

  const app = () => call('P');
  const curRoom = () => call('RM');
  const state = () => (has('R') ? eval('R') : {});
  const ui = () => (has('UI') ? eval('UI') : {});
  const settings = () => (has('DB') && DB.settings ? DB.settings : {});
  const doSave = () => call('save');
  const doRender = () => call('render');
  const doToast = m => call('toast', m);
  const doEsc = s => { const v = call('esc', s); return v == null ? String(s == null ? '' : s) : v; };
  const doGeo = r => call('geo', r) || { closed: false, floor: 0, perim: 0 };
  const doPlanPts = r => call('planPts', r) || { pts: [], segments: [] };

  /* Углы помещения: planPts отдаёт на одну точку больше (замыкающую), поэтому берём ровно
     столько, сколько стенных сегментов. */
  function corners(r) {
    const shape = doPlanPts(r), segs = shape.segments || [];
    const n = segs.length || (r.walls || []).length || Math.max(0, (shape.pts || []).length - 1);
    return { pts: (shape.pts || []).slice(0, n), segments: segs.slice(0, n), n };
  }

  /* ---------- высоты по углам ---------- */
  function proHeights(r) {
    const n = corners(r).n;
    const src = Array.isArray(r.hv) ? r.hv : [];
    const base = Math.round((Number(r.h) || 2.7) * 1000);
    return Array.from({ length: n }, (_, i) => (Number.isFinite(Number(src[i])) && Number(src[i]) > 0 ? Math.round(Number(src[i])) : base));
  }
  function proSetHeights(r, arr) {
    r.hv = arr.map(v => Math.max(500, Math.min(15000, Math.round(Number(v) || 0))));
    r.h = Math.round(r.hv.reduce((a, b) => a + b, 0) / r.hv.length) / 1000;
    return r.hv;
  }

  /* ---------- сходимость диагоналей ---------- */
  function proGeometry(r) {
    const pts = corners(r).pts, n = pts.length;
    if (n < 4 || n % 2) return { ok: true, gap: 0 };
    const d = [];
    for (let i = 0; i < n / 2; i++) {
      const a = pts[i], b = pts[(i + n / 2) % n];
      d.push(Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const gap = Math.round((Math.max(...d) - Math.min(...d)) * 1000);
    return { ok: gap <= 15, gap, diag: d.map(x => Math.round(x * 1000)) };
  }

  /* ---------- вход для движка листов ---------- */
  function proRoomInput(r, p) {
    const shape = corners(r), pts = shape.pts.map(p => [p[0], p[1]]);
    const n = pts.length || 1;
    const hv = proHeights(r);
    const edges = shape.segments.map(s => ({ len: s.length, curve: s.curve || 0, radius: s.radius || 0 }));
    const cut = i => Math.max(0, Math.min(n - 1, i));
    const measured = v => v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
    const points = (r.points || []).map(pt => ({
      type: pt.type, label: pt.label || '', edge: pt.wall == null ? null : cut(Number(pt.wall) - 1), x: measured(pt.x), y: measured(pt.y),
      offset: measured(pt.offset), height: measured(pt.height ?? pt.h),
    }));
    /* инженерные точки объекта, привязанные к стенам этой комнаты */
    if (p && Array.isArray(p.engineering)) {
      for (const e of p.engineering) {
        if (!e || e.surface !== 'Стена' || e.room !== r.id) continue;
        const wi = (r.walls || []).findIndex(w => w.engKey && w.engKey === e.wallKey);
        if (wi < 0) continue;
        const seg = shape.segments[wi];
        if (!seg || e.offset == null || e.offset > seg.length) continue;
        const off = e.end ? seg.length - e.offset : e.offset;
        points.push({
          type: e.type, label: e.type || 'точка', group: e.group,
          edge: wi, offset: off, height: measured(e.height),
        });
      }
    }
    return {
      name: r.name || 'Помещение',
      pts, edges, heights: hv, hM: Number(r.h) || 2.7,
      openings: (r.ops || []).map(o => ({
        type: o.type, edge: cut((Number(o.wall) || 1) - 1),
        offset: Number(o.offset) || 0, w: Number(o.w) || 0.9, h: Number(o.h) || 2.05, sill: measured(o.sill),
      })),
      points,
    };
  }
  const proProject = p => ({
    name: p.name || 'Объект', client: p.client || '', date: p.date || '',
    master: settings().master || '', company: settings().company || '',
  });
  const proRooms = p => (p.rooms || []).filter(r => doGeo(r).closed);

  /* Листы объекта: титул, планы помещений, развёртки стен. */
  function proPages(p) {
    const rooms = proRooms(p), project = proProject(p);
    if (!rooms.length) return [];
    const pages = [titlePage(project, rooms)];
    rooms.forEach(r => pages.push(ProSheets.planSheet({ project, room: proRoomInput(r, p), scale: 50, sheet: 'A3', sheetNo: pages.length + 1, totalSheets: 1 + rooms.length * 2 })));
    rooms.forEach(r => pages.push(ProSheets.elevSheet({ project, room: proRoomInput(r, p), scale: 50, sheet: 'A3', sheetNo: pages.length + 1, totalSheets: 1 + rooms.length * 2 })));
    pages.forEach((pg, i) => { pg.total = pages.length; pg.no = i + 1; });
    return pages;
  }

  function titlePage(project, rooms) {
    const items = [], PW = 420, PH = 297;
    items.push({ t: 'rect', x: 5, y: 5, w: PW - 10, h: PH - 10, sw: 0.7, line: '#111', layer: 'WALLS' });
    items.push({ t: 'text', x: PW / 2, y: 70, s: 'ОБМЕРНЫЙ ЧЕРТЁЖ', size: 12, anchor: 'middle', color: '#111', layer: 'TEXT' });
    items.push({ t: 'text', x: PW / 2, y: 88, s: project.name, size: 7, anchor: 'middle', color: '#111', layer: 'TEXT' });
    items.push({ t: 'text', x: PW / 2, y: 100, s: 'Заказчик: ' + (project.client || '—'), size: 4, anchor: 'middle', color: '#333', layer: 'TEXT' });
    const rows = rooms.map((r, i) => {
      const g = doGeo(r), st = ProSheets.heightStats(proHeights(r));
      return [String(i + 1), r.name || 'Помещение', g.floor.toFixed(2), Math.round(g.perim * 1000), st.min + '–' + st.max, String(st.avg)];
    });
    const t = ProSheets.table(30, 120, [{ title: '№', w: 14 }, { title: 'Помещение', w: 92 }, { title: 'S, м²', w: 34, align: 'end' }, { title: 'P, мм', w: 36, align: 'end' }, { title: 'H min–max, мм', w: 46, align: 'end' }, { title: 'H ср., мм', w: 34, align: 'end' }],
      rows, { title: 'Сводная экспликация по объекту', grid: true, size: 3, rowH: 6.4 });
    items.push(...t.items);
    items.push({t:'text',x:30,y:110,s:'Общая площадь: '+rooms.reduce((a,r)=>a+doGeo(r).floor,0).toFixed(2).replace('.',',')+' м²',size:4,color:'#111'});
    if (120+t.h+18<230) items.push({t:'text',x:30,y:120+t.h+12,s:'Содержание: титул — 1; планы — 2–'+(rooms.length+1)+'; развёртки — '+(rooms.length+2)+'–'+(rooms.length*2+1),size:3.2,color:'#111'});
    items.push({ t: 'text', x: 30, y: 250, s: 'Состав: планы помещений, развёртки стен, экспликации, ведомости проёмов и инженерных точек.', size: 3.2, color: '#333', layer: 'TEXT' });
    items.push({ t: 'text', x: 30, y: 258, s: 'Дата: ' + (project.date || '') + '   ·   Замерщик: ' + (project.master || '') + '   ·   Масштаб указан на листах', size: 3.2, color: '#333', layer: 'TEXT' });
    items.push({ t: 'text', x: 30, y: 272, s: 'Расчёт стоимости работ и материалов в документ не входит.', size: 3, color: '#555', layer: 'TEXT' });
    return { w: PW, h: PH, items, meta: { kind: 'title' } };
  }

  function proCSV(p) {
    const rows = [['№', 'Помещение', 'Площадь, м²', 'Периметр, мм', 'Высота min, мм', 'Высота max, мм', 'Высота средняя, мм', 'Проёмов', 'Инженерных точек']];
    proRooms(p).forEach((r, i) => {
      const g = doGeo(r), st = ProSheets.heightStats(proHeights(r));
      rows.push([i + 1, r.name || '', g.floor.toFixed(2), Math.round(g.perim * 1000), st.min, st.max, st.avg, (r.ops || []).length, (r.points || []).length]);
    });
    return '\ufeff' + rows.map(r => r.map(v => String(v).replace(/;/g, ',')).join(';')).join('\r\n');
  }

  function engineeringCSV(p) {
    const rows=[['Марка','Наименование','Помещение','Стена','От угла, мм','От пола, мм','Примечание']];
    proRooms(p).forEach(r=>proRoomInput(r,p).points.forEach((pt,i)=>rows.push(['Т-'+(i+1),ProSheets.pointName(pt),r.name,pt.edge==null?'—':pt.edge+1,ProSheets.mm(pt.offset),ProSheets.mm(pt.height),pt.label||''])));
    return '\ufeff'+rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');
  }
  /* ---------- файлы ---------- */
  const dl = (name, data, type) => {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const safe = s => String(s || '').replace(/[\\/:*?"<>|]/g, '-').trim();
  async function proPdfBytes(p) {
    await ProPdf.load('assets/Roboto-Regular.ttf');
    return ProPdf.make(proPages(p));
  }

  /* ---------- вкладка ---------- */
  function vDocs(p) {
    const rooms = proRooms(p);
    if (!rooms.length) return '<div class="card"><h3>Документация</h3><p class="small muted">Сначала замкните контур хотя бы одного помещения на вкладке «Замер» — тогда соберутся листы.</p></div>';
    const U = ui();
    const idx = Math.min(U.docsRoom || 0, rooms.length - 1);
    U.docsRoom = idx;
    const r = rooms[idx];
    const project = proProject(p), room = proRoomInput(r, p);
    const plan = ProSheets.planSheet({ project, room, scale: 50, sheet: 'A3', sheetNo: 2, totalSheets: 2 });
    const elev = ProSheets.elevSheet({ project, room, scale: 50, sheet: 'A3', sheetNo: 3, totalSheets: 3 });
    const geo = proGeometry(r), st = ProSheets.heightStats(proHeights(r));
    const warn = geo.ok ? '' : '<p class="small" style="color:#c0392b;margin:6px 0 0">⚠ Диагонали расходятся на ' + geo.gap + ' мм — проверьте углы (допуск 15 мм).</p>';
    const chips = rooms.map((x, i) => '<button class="chip" data-a="docsroom" data-i="' + i + '" aria-pressed="' + (i === idx) + '">' + doEsc(x.name || ('Помещение ' + (i + 1))) + '</button>').join('');
    return '<div class="card"><h3>Документация объекта</h3>' +
      '<p class="small muted" style="margin:0 0 8px">Обмерные листы: план помещения и развёртки стен. Высоты по углам: ' + st.min + '–' + st.max + ' мм (средняя ' + st.avg + ' мм).</p>' +
      '<div class="chips">' + chips + '</div>' + warn +
      '<div class="grid2" style="margin-top:10px"><button class="btn" data-a="docs" data-m="zip">Скачать весь пакет (ZIP)</button>' +
      '<button class="btn sec" data-a="docs" data-m="pdf">PDF</button>' +
      '<button class="btn sec" data-a="docs" data-m="dxf">DXF (AutoCAD)</button>' +
      '<button class="btn sec" data-a="docs" data-m="ifc">IFC (Archicad)</button>' +
      '<button class="btn sec" data-a="docs" data-m="svg">SVG</button>' +
      '<button class="btn sec" data-a="docs" data-m="csv">CSV (экспликация)</button></div>' +
      '<p class="hint" id="docsmsg"></p>' +
      '<p class="small muted">DWG не выгружается: открытого генератора DWG не существует — берите DXF, он открывается в AutoCAD и ArchiCAD. Формат PLA закрыт Graphisoft; для ArchiCAD выгружается IFC (открывается через «Открыть IFC»).</p></div>' +
      '<div class="card"><h3>Лист · План помещения</h3><div class="sheet">' + ProSheets.svg(plan) + '</div></div>' +
      '<div class="card"><h3>Лист · Развёртки стен</h3><div class="sheet">' + ProSheets.svg(elev) + '</div></div>';
  }

  function heightsCard(r) {
    const hv = proHeights(r), st = ProSheets.heightStats(hv), geo = proGeometry(r);
    const rows = hv.map((h, i) => '<label class="f" style="display:flex;gap:8px;align-items:center">Угол ' + (i + 1) +
      '<input inputmode="numeric" data-hv="' + i + '" value="' + h + '" style="max-width:110px;margin-left:auto"><span class="small muted">мм</span></label>').join('');
    return '<div class="card"><h3>Высоты углов</h3>' +
      '<p class="small muted" style="margin:0 0 8px">У каждого угла своя высота: ' + st.min + '–' + st.max + ' мм. Для ровного потолка задайте одно значение и примените ко всем.</p>' +
      rows +
      '<div class="row wrap" style="margin-top:8px"><input id="hvAll" inputmode="numeric" placeholder="Высота, мм" style="max-width:150px;min-height:44px">' +
      '<button class="btn ghost sm" data-a="hvall">Применить ко всем углам</button>' +
      '<button class="btn ghost sm" data-a="hvavg">Взять среднее</button></div>' +
      (geo.ok ? '' : '<p class="small" style="color:#c0392b;margin:8px 0 0">⚠ Диагонали расходятся на ' + geo.gap + ' мм (допуск 15 мм) — проверьте углы.</p>') +
      '</div>';
  }

  /* ---------- установка ---------- */
  function proUpload() {
    const oldVProject = eval('vProject');
    vProject = function () {
      let h = oldVProject.apply(this, arguments);
      const pp = app();
      if (pp && state().tab === 'docs') {
        const body = vDocs(pp);
        const i = h.lastIndexOf('<div class="foot">');
        h = i >= 0 ? h.slice(0, i) + body + h.slice(i) : h + body;
      }
      return h;
    };
    const oldVRoom = eval('vRoom');
    vRoom = function () {
      let h = oldVRoom.apply(this, arguments);
      const rr = curRoom();
      if (!rr || state().view !== 'room') return h;
      const card = heightsCard(rr);
      const i = h.lastIndexOf('<div class="foot">');
      return i >= 0 ? h.slice(0, i) + card + h.slice(i) : h + card;
    };
    /* «PDF клиенту» отдаёт обмерный чертёж, а не смету */
    if (typeof makeAndSend === 'function') {
      makeAndSend = async function (p, mode) {
        try {
          const pdf = await proPdfBytes(p);
          const name = safe((p && p.name) || 'Объект') + ' — обмерный чертёж.pdf';
          const file = new File([pdf], name, { type: 'application/pdf' });
          if (mode === 'share' && navigator.canShare && navigator.canShare({ files: [file] })) {
            try { await navigator.share({ files: [file], title: name }); return; } catch (e) { /* сохраняем файлом */ }
          }
          dl(name, pdf, 'application/pdf');
          doToast('PDF сохранён: ' + name);
        } catch (err) { doToast('Ошибка PDF: ' + err.message); }
      };
    }
    /* вкладки: добавить «Документация», убрать только сметные.
       «3D · 5D» возвращена по просьбе владельца. */
    const drop = new Set(['est', 'var', 'foreman', 'design', 'furn', 'fence']);
    for (const name of ['TABS25', 'MAIN_TABS27', 'MORE_TABS27']) {
      let arr;
      try { arr = eval(name); } catch (e) { continue; }
      if (!Array.isArray(arr)) continue;
      for (let i = arr.length - 1; i >= 0; i--) if (drop.has(arr[i][0])) arr.splice(i, 1);
      if (name === 'MAIN_TABS27' && !arr.some(x => x[0] === 'docs')) arr.push(['docs', 'Документация']);
    }
    /* Сметные кнопки, которые остались в глубине экранов, отключаем в интерфейсе */
    const cut = document.createElement('style');
    cut.textContent = '[data-a="roomest"],[data-a="roomfull"],[data-a="backest"],[data-a="prices"],[data-a="fexport"],[data-a="setv"],[data-a="addcustom"],[data-a="fcalc"]{display:none!important}';
    document.head.appendChild(cut);

    /* Подсветка ошибки геометрии на интерактивном плане: если диагонали расходятся
       больше 15 мм, контур обводится красным пунктиром и рисуется предупреждение. */
    if (typeof planCanvas === 'function') {
      const oldPlan = planCanvas;
      planCanvas = function (ctx, room, x, y, W, H) {
        oldPlan.apply(this, arguments);
        try {
          const g = proGeometry(room);
          if (!g.ok) {
            const P = planPrims(room, W, H, 34);
            if (P && P.sp && P.sp.length > 2) {
              ctx.save(); ctx.translate(x, y);
              ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 2.5; ctx.setLineDash([5, 4]);
              ctx.beginPath();
              P.sp.slice(0, -1).forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
              ctx.closePath(); ctx.stroke();
              ctx.setLineDash([]);
              ctx.fillStyle = '#c0392b'; ctx.font = 'bold 10px ' + (typeof PF !== 'undefined' ? PF : 'sans-serif');
              ctx.fillText('⚠ диагонали: ' + g.gap + ' мм', 10, 18);
              ctx.restore();
            }
          }
        } catch (e) { /* план без геометрии — пропускаем */ }
      };
    }

    /* Автопереход намеренно НЕ на input: фокус переводится в saveHeight после blur/Enter. */

    document.title = 'Замер — обмерная документация';
    const t = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (t) t.setAttribute('content', 'Замер');
  }

  /* ---------- обработчики ---------- */
  document.addEventListener('click', async e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-a]') : null;
    if (!el) return;
    const a = el.dataset.a;
    if (a === 'docsroom') { ui().docsRoom = +el.dataset.i; doRender(); return; }
    if (a === 'hvall' || a === 'hvavg') {
      const r = curRoom(); if (!r) return;
      const box = document.getElementById('hvAll');
      let v = Number(String(box ? box.value : '').replace(',', '.'));
      if (!Number.isFinite(v) || v <= 0) {
        const cur = proHeights(r);
        v = a === 'hvavg' ? Math.round(cur.reduce((s, x) => s + x, 0) / cur.length) : cur[0];
      }
      proSetHeights(r, proHeights(r).map(() => v));
      doSave(); doRender(); doToast('Высота ' + Math.round(v) + ' мм применена ко всем углам');
      return;
    }
    if (a !== 'docs') return;
    const p = app(); if (!p) return;
    syncHeightsFromDom(curRoom());
    const msg = document.getElementById('docsmsg');
    const set = s => { if (msg) msg.textContent = s; };
    const m = el.dataset.m;
    try {
      set('Готовлю ' + String(m).toUpperCase() + '…');
      const name = safe(p.name || 'Объект');
      if (m === 'pdf') { dl(name + ' — обмерный чертёж.pdf', await proPdfBytes(p), 'application/pdf'); set('PDF сохранён.'); return; }
      if (m === 'dxf') { dl(name + ' — план.dxf', eval('planDXF')(p), 'application/dxf'); set('DXF сохранён: слои WALLS, DIMENSIONS, OPENINGS, MEP_POINTS, HEIGHTS, TEXT.'); return; }
      if (m === 'ifc') { dl(name + ' — модель.ifc', eval('planIFC')(p), 'model/ifc'); set('IFC сохранён — открывается в ArchiCAD и Revit.'); return; }
      if (m === 'svg') { dl(name + ' — листы.svg', proPages(p).map(pg => ProSheets.svg(pg)).join('\n'), 'image/svg+xml'); set('SVG сохранён.'); return; }
      if (m === 'csv') { dl(name + ' — экспликация.csv', proCSV(p), 'text/csv;charset=utf-8'); set('CSV сохранён, без сметных разделов.'); return; }
      if (m === 'zip') {
        const zip = new JSZip();
        zip.file('drawings.pdf', await proPdfBytes(p));
        zip.file('plan.dxf', eval('planDXF')(p));
        zip.file('drawing-sheets.dxf', ProSheets.dxf(proPages(p)));
        zip.file('model.ifc', eval('planIFC')(p));
        zip.file('project.json', eval('studioJSON')(p));
        zip.file('explication.csv', proCSV(p));
        zip.file('engineering.csv', engineeringCSV(p));
        const folder = zip.folder('sheets');
        proPages(p).forEach((pg, i) => folder.file('sheet-' + (i + 1) + '.svg', ProSheets.svg(pg)));
        zip.file('manifest.json', JSON.stringify({
          app: 'Замер', exported: new Date().toISOString(), project: p.name || '',
          formats: {
            'drawings.pdf': { status: 'ok', note: 'векторный PDF, кириллица встроенным шрифтом' },
            'plan.dxf': { status: 'ok', note: 'Общий план в реальных миллиметрах; листы отдельно в drawing-sheets.dxf' },
            'model.ifc': { status: 'ok', note: 'IFC для ArchiCAD и Revit' },
            'project.json': { status: 'ok', note: 'данные проекта' },
            'explication.csv': { status: 'ok', note: 'экспликация помещений, без смет' },
            'dwg': { status: 'not-produced', note: 'открытого генератора DWG нет; используйте DXF' },
            'pla': { status: 'not-produced', note: 'формат PLA закрыт Graphisoft; для ArchiCAD используйте model.ifc' },
          },
        }, null, 1));
        dl(name + ' — обмерный пакет.zip', await zip.generateAsync({ type: 'blob' }), 'application/zip');
        set('Пакет сохранён: PDF, DXF, IFC, JSON, CSV и листы SVG.');
        return;
      }
    } catch (err) {
      set('Ошибка: ' + err.message);
    }
  });

  /* Ввод высоты угла: сохраняем, когда пользователь закончил с полем (blur/Enter),
     и только тогда переводим фокус на следующее поле. На каждый символ фокус не трогаем —
     иначе в поле попадает одна цифра, а в модель уходит мусор. */
  const HV_MIN = 500, HV_MAX = 15000;
  const hvValue = el => {
    const v = Number(String(el.value == null ? '' : el.value).replace(',', '.').trim());
    return Number.isFinite(v) ? v : null;
  };
  function saveHeight(el, advance) {
    const r = curRoom(); if (!r) return false;
    const i = +el.dataset.hv, v = hvValue(el);
    const hv = proHeights(r);
    if (v == null || v < HV_MIN || v > HV_MAX) {          // не число или вне диапазона — возвращаем прежнее
      el.value = hv[i] == null ? '' : hv[i];
      doToast('Высота должна быть от ' + HV_MIN + ' до ' + HV_MAX + ' мм');
      return false;
    }
    hv[i] = Math.round(v);
    proSetHeights(r, hv);
    doSave();
    if (advance) {
      const inputs = [...document.querySelectorAll('[data-hv]')];
      const k = inputs.indexOf(el);
      if (k >= 0 && k + 1 < inputs.length) inputs[k + 1].focus();
    }
    return true;
  }
  document.addEventListener('change', e => {
    const el = e.target;
    if (!el || !el.dataset || el.dataset.hv == null) return;
    saveHeight(el, true);
  });
  document.addEventListener('keydown', e => {
    const el = e.target;
    if (!el || !el.dataset || el.dataset.hv == null) return;
    if (e.key === 'Enter') { e.preventDefault(); if (saveHeight(el, true)) el.blur(); }
  });

  /* Перед выгрузкой подбираем всё, что пользователь мог не подтвердить: читаем поля из DOM. */
  function syncHeightsFromDom(r) {
    if (!r) return;
    const inputs = [...document.querySelectorAll('[data-hv]')];
    if (!inputs.length) return;
    const hv = proHeights(r);
    let touched = false;
    inputs.forEach(el => {
      const i = +el.dataset.hv, v = hvValue(el);
      if (Number.isFinite(i) && v != null && v >= HV_MIN && v <= HV_MAX && Math.round(v) !== hv[i]) { hv[i] = Math.round(v); touched = true; }
    });
    if (touched) { proSetHeights(r, hv); doSave(); }
  }

  /* Починка данных после сбоя автоперехода: высоты вне диапазона и «средняя» больше 6 м. */
  function repairHeights() {
    if (!has('DB') || !Array.isArray(eval('DB').projects)) return 0;
    let fixed = 0;
    for (const p of eval('DB').projects) for (const r of (p.rooms || [])) {
      if (Array.isArray(r.hv) && r.hv.some(v => !(Number(v) >= 500 && Number(v) <= 15000))) { delete r.hv; fixed++; }
      if (!(Number(r.h) >= 1.5 && Number(r.h) <= 6)) { r.h = 2.7; fixed++; }
    }
    if (fixed) doSave();
    return fixed;
  }

  const start = () => {
    try { repairHeights(); } catch (e) { console.warn('pro-docs: repair', e); }
    try { proUpload(); } catch (e) { console.warn('pro-docs:', e); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  window.ProDocs = { proHeights, proSetHeights, proGeometry, proPages, proRoomInput, proCSV, engineeringCSV, vDocs };
})();

