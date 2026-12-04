/* Векторный PDF для обмерных листов.
   Кириллица — через встроенный TrueType-шрифт (Identity-H), без растра: линии остаются линиями.
   Зависимостей нет. Подключение: <script src="pro-pdf.js"></script>
   API: await ProPdf.make(pages) -> Uint8Array
        страница: { w, h, items } в миллиметрах, начало координат — левый верхний угол.
        элементы: {t:'line',x1,y1,x2,y2,w,dash} | {t:'poly',pts,close,w,dash,fill}
                  {t:'rect',x,y,w,h,line,fill,sw,dash} | {t:'circle',cx,cy,r,line,fill,sw}
                  {t:'text',x,y,s,size,anchor,rot,color} */
(function () {
  'use strict';
  const MM = 72 / 25.4;               // миллиметры -> пункты PDF
  let FONT = null;

  const u16 = (b, o) => (b[o] << 8) | b[o + 1];
  const i16 = (b, o) => { const v = u16(b, o); return v & 0x8000 ? v - 0x10000 : v; };
  const u32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];

  function parseTtf(bytes) {
    const n = u16(bytes, 4), tab = {};
    for (let i = 0; i < n; i++) {
      const o = 12 + i * 16;
      tab[String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3])] = { off: u32(bytes, o + 8), len: u32(bytes, o + 12) };
    }
    if (!tab.head || !tab.hhea || !tab.hmtx || !tab.cmap) throw new Error('шрифт: не хватает таблиц');

    const head = tab.head.off;
    const unitsPerEm = u16(bytes, head + 18);
    const bbox = [i16(bytes, head + 36), i16(bytes, head + 38), i16(bytes, head + 40), i16(bytes, head + 42)];
    const hhea = tab.hhea.off;
    const ascender = i16(bytes, hhea + 4), descender = i16(bytes, hhea + 6), numHMetrics = u16(bytes, hhea + 34);
    const numGlyphs = u16(bytes, tab.maxp.off + 4);

    const adv = new Array(numGlyphs);
    let last = 0;
    for (let g = 0; g < numGlyphs; g++) {
      if (g < numHMetrics) last = u16(bytes, tab.hmtx.off + g * 4);
      adv[g] = last;
    }

    /* карта код -> номер глифа: берём формат 4 (BMP: латиница, кириллица, знаки) */
    const cm = tab.cmap.off, cnt = u16(bytes, cm + 2);
    let sub = 0;
    for (let i = 0; i < cnt; i++) {
      const o = cm + 4 + i * 8, pid = u16(bytes, o), eid = u16(bytes, o + 2), off = u32(bytes, o + 4);
      if (u16(bytes, cm + off) !== 4) continue;
      if ((pid === 3 && (eid === 1 || eid === 0)) || pid === 0) { sub = cm + off; break; }
    }
    if (!sub) throw new Error('шрифт: нет таблицы символов Unicode');
    const segX2 = u16(bytes, sub + 6), seg = segX2 / 2;
    const endO = sub + 14, startO = endO + segX2 + 2, deltaO = startO + segX2, rangeO = deltaO + segX2;

    const gid = cp => {
      if (cp > 0xFFFF) return 0;
      for (let i = 0; i < seg; i++) {
        if (u16(bytes, endO + i * 2) < cp) continue;
        const start = u16(bytes, startO + i * 2);
        if (start > cp) return 0;
        const delta = i16(bytes, deltaO + i * 2), ro = u16(bytes, rangeO + i * 2);
        if (ro === 0) return (cp + delta) & 0xFFFF;
        const at = rangeO + i * 2 + ro + (cp - start) * 2;
        const g = at + 1 < bytes.length ? u16(bytes, at) : 0;
        return g === 0 ? 0 : (g + delta) & 0xFFFF;
      }
      return 0;
    };
    return { bytes, unitsPerEm, bbox, ascender, descender, numGlyphs, adv, gid };
  }

  /* номер глифа и ширина в тысячных долях em */
  function glyph(font, ch) {
    const cp = ch.codePointAt(0);
    const g = font.gid(cp) || font.gid(0x3F) || 0;      // нет глифа — «?»
    return { g, w: Math.round((font.adv[g] || 0) * 1000 / font.unitsPerEm) };
  }
  function textWidth(font, s, size) {
    let w = 0;
    for (const ch of s) w += glyph(font, ch).w;
    return w * size / 1000;
  }
  function hexGlyphs(font, s) {
    let out = '';
    for (const ch of s) out += glyph(font, ch).g.toString(16).padStart(4, '0');
    return out;
  }

  const num = v => (Math.round(v * 100) / 100).toString();
  const rgb = c => {
    if (!c) return '0 0 0';
    const m = /^#?([0-9a-f]{6})$/i.exec(String(c).replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3'));
    if (!m) return '0 0 0';
    const v = parseInt(m[1], 16);
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255].map(x => (Math.round(x * 1000) / 1000)).join(' ');
  };

  /* построение потока операторов одной страницы */
  function pageContent(page, font) {
    const H = page.h, out = [];
    const X = x => num(x * MM), Y = y => num((H - y) * MM);
    for (const it of page.items) {
      if (!it) continue;
      const sw = (it.t === 'rect' || it.t === 'circle' ? (it.sw ?? 0.2) : (it.w ?? 0.2)) * MM;
      if (it.t === 'line') {
        out.push('q', '0.5 w'.replace('0.5', num(sw)), it.dash ? '[' + it.dash + '] 0 d' : '[] 0 d', rgb(it.color) + ' RG',
          X(it.x1) + ' ' + Y(it.y1) + ' m', X(it.x2) + ' ' + Y(it.y2) + ' l', 'S', 'Q');
      } else if (it.t === 'poly') {
        if (!it.pts || it.pts.length < 2) continue;
        out.push('q', num(sw) + ' w', it.dash ? '[' + it.dash + '] 0 d' : '[] 0 d');
        out.push(it.fill ? rgb(it.fill) + ' rg' : rgb(it.color) + ' RG');
        out.push(X(it.pts[0][0]) + ' ' + Y(it.pts[0][1]) + ' m');
        for (let i = 1; i < it.pts.length; i++) out.push(X(it.pts[i][0]) + ' ' + Y(it.pts[i][1]) + ' l');
        if (it.close) out.push('h');
        out.push(it.fill ? (it.line ? 'B' : 'f') : 'S', 'Q');
      } else if (it.t === 'rect') {
        out.push('q', num(sw) + ' w', it.dash ? '[' + it.dash + '] 0 d' : '[] 0 d');
        if (it.fill) out.push(rgb(it.fill) + ' rg', X(it.x) + ' ' + Y(it.y + it.h) + ' ' + num(it.w * MM) + ' ' + num(it.h * MM) + ' re', 'f');
        if (it.line !== false) out.push(rgb(it.line) + ' RG', X(it.x) + ' ' + Y(it.y + it.h) + ' ' + num(it.w * MM) + ' ' + num(it.h * MM) + ' re', 'S');
        out.push('Q');
      } else if (it.t === 'circle') {
        const k = 0.5523 * it.r, cx = it.cx, cy = it.cy;
        out.push('q', num(sw) + ' w', it.fill ? rgb(it.fill) + ' rg' : '', rgb(it.color) + ' RG');
        out.push(X(cx + it.r) + ' ' + Y(cy) + ' m');
        out.push(X(cx + it.r) + ' ' + Y(cy - k) + ' ' + X(cx + k) + ' ' + Y(cy - it.r) + ' ' + X(cx) + ' ' + Y(cy - it.r) + ' c');
        out.push(X(cx - k) + ' ' + Y(cy - it.r) + ' ' + X(cx - it.r) + ' ' + Y(cy - k) + ' ' + X(cx - it.r) + ' ' + Y(cy) + ' c');
        out.push(X(cx - it.r) + ' ' + Y(cy + k) + ' ' + X(cx - k) + ' ' + Y(cy + it.r) + ' ' + X(cx) + ' ' + Y(cy + it.r) + ' c');
        out.push(X(cx + k) + ' ' + Y(cy + it.r) + ' ' + X(cx + it.r) + ' ' + Y(cy + k) + ' ' + X(cx + it.r) + ' ' + Y(cy) + ' c');
        out.push(it.fill ? (it.line ? 'B' : 'f') : 'S', 'Q');
      } else if (it.t === 'text') {
        if (!it.s) continue;
        const size = it.size || 2.5, w = textWidth(font, it.s, size);
        let ax = 0;
        if (it.anchor === 'middle') ax = -w / 2;
        else if (it.anchor === 'end') ax = -w;
        const x0 = it.x + ax, y0 = it.y;
        if (it.rot) {
          const a = -it.rot * Math.PI / 180, c = Math.cos(a), si = Math.sin(a);
          out.push('q', num(c) + ' ' + num(si) + ' ' + num(-si) + ' ' + num(c) + ' ' + X(it.x) + ' ' + Y(it.y) + ' cm');
          out.push('BT', '/' + font.name + ' ' + num(size * MM) + ' Tf', rgb(it.color) + ' rg', num(ax * MM) + ' 0 Td', '<' + hexGlyphs(font, it.s) + '> Tj', 'ET', 'Q');
        } else {
          out.push('BT', '/' + font.name + ' ' + num(size * MM) + ' Tf', rgb(it.color) + ' rg', X(x0) + ' ' + Y(y0) + ' Td', '<' + hexGlyphs(font, it.s) + '> Tj', 'ET');
        }
      }
    }
    return out.filter(Boolean).join('\n');
  }

  function toUnicodeCMap(font, chars) {
    const rows = [];
    for (const ch of chars) {
      const g = glyph(font, ch).g;
      const cp = ch.codePointAt(0);
      rows.push('<' + g.toString(16).padStart(4, '0') + '> <' + cp.toString(16).toUpperCase().padStart(4, '0') + '>');
    }
    return '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
      '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
      rows.length + ' beginbfchar\n' + rows.join('\n') + '\nendbfchar\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend';
  }

  async function make(pages) {
    const font = FONT;
    if (!font) throw new Error('шрифт не загружен');
    const enc = new TextEncoder();
    const parts = [], offs = [];
    let len = 0;
    const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (id, body) => { offs[id] = len; push(id + ' 0 obj\n' + body + '\nendobj\n'); };

    /* какие символы встречаются — для ToUnicode */
    const used = new Set();
    for (const pg of pages) for (const it of pg.items || []) if (it && it.t === 'text' && it.s) for (const ch of it.s) used.add(ch);
    const fontObjStart = 3;

    push('%PDF-1.4\n%\u00e2\u00e3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [' + pages.map((_, i) => (8 + i * 2) + ' 0 R').join(' ') + '] /Count ' + pages.length + ' >>');

    /* 3 Type0, 4 CIDFont, 5 FontDescriptor, 6 FontFile2, 7 ToUnicode */
    obj(3, '<< /Type /Font /Subtype /Type0 /BaseFont /Roboto /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 7 0 R >>');
    const scale = 1000 / font.unitsPerEm;
    const bb = font.bbox.map(v => Math.round(v * scale)).join(' ');
    obj(4, '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Roboto /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> ' +
      '/FontDescriptor 5 0 R /DW 1000 /W [' + widthsArray(font, used) + '] /CIDToGIDMap /Identity >>');
    obj(5, '<< /Type /FontDescriptor /FontName /Roboto /Flags 32 /FontBBox [' + bb + '] /ItalicAngle 0 /Ascent ' + Math.round(font.ascender * scale) +
      ' /Descent ' + Math.round(font.descender * scale) + ' /CapHeight ' + Math.round(font.ascender * scale * 0.7) + ' /StemV 80 /FontFile2 6 0 R >>');

    offs[6] = len;
    push('6 0 obj\n<< /Length ' + font.bytes.length + ' /Length1 ' + font.bytes.length + ' >>\nstream\n');
    push(font.bytes); push('\nendstream\nendobj\n');

    const cmap = toUnicodeCMap(font, used);
    offs[7] = len;
    push('7 0 obj\n<< /Length ' + enc.encode(cmap).length + ' >>\nstream\n' + cmap + '\nendstream\nendobj\n');

    pages.forEach((pg, i) => {
      const pageId = 8 + i * 2, contId = pageId + 1, w = (pg.w * MM).toFixed(2), h = (pg.h * MM).toFixed(2);
      obj(pageId, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h + '] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + contId + ' 0 R >>');
      const cs = pageContent(pg, font);
      offs[contId] = len;
      push(contId + ' 0 obj\n<< /Length ' + enc.encode(cs).length + ' >>\nstream\n' + cs + '\nendstream\nendobj\n');
    });

    const last = 7 + pages.length * 2;
    const xref = len;
    let x = 'xref\n0 ' + (last + 1) + '\n0000000000 65535 f \n';
    for (let i = 1; i <= last; i++) x += String(offs[i] || 0).padStart(10, '0') + ' 00000 n \n';
    push(x + 'trailer\n<< /Size ' + (last + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');

    const out = new Uint8Array(len);
    let o = 0;
    for (const b of parts) { out.set(b, o); o += b.length; }
    return out;
  }

  function widthsArray(font, used) {
    const seen = new Map();
    for (const ch of used) { const { g, w } = glyph(font, ch); if (g && !seen.has(g)) seen.set(g, w); }
    const ids = [...seen.keys()].sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < ids.length; i++) {
      let j = i;
      while (j + 1 < ids.length && ids[j + 1] === ids[j] + 1 && seen.get(ids[j + 1]) === seen.get(ids[i])) j++;
      const w = seen.get(ids[i]);
      if (j > i) { out.push(ids[i] + ' ' + ids[j] + ' ' + w); i = j; }
      else out.push(ids[i] + ' [' + w + ']');
    }
    return out.join(' ');
  }

  window.ProPdf = {
    make,
    MM,
    textWidth,
    async load(url) {
      if (FONT) return true;
      const r = await fetch(url || 'assets/Roboto-Regular.ttf');
      if (!r.ok) throw new Error('шрифт не загружен: ' + r.status);
      FONT = parseTtf(new Uint8Array(await r.arrayBuffer()));
      FONT.name = 'F1';
      return true;
    },
    /* для проверок без сети */
    _setFont(bytes, name) { FONT = parseTtf(bytes); FONT.name = name || 'F1'; return FONT; },
    _parse: parseTtf,
  };
})();
