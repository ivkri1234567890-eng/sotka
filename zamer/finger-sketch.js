/* 3.8.9-web-20270102.1 */
'use strict';
const FingerSketch = (() => {
  const MIN_POINT_DISTANCE = 9;
  const MAX_WALLS = 40;
  const WIDTH = 360;
  const HEIGHT = 300;
  const TAU = 2 * Math.PI;
  const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const wrap = angle => ((angle + 3 * Math.PI) % TAU) - Math.PI;

  // Simplify a finger stroke into corners using screen units.
  function simplify(points) {
    if (points.length < 3) return points;
    const first = points[0], last = points.at(-1);
    const dx = last[0] - first[0], dy = last[1] - first[1], length2 = dx * dx + dy * dy;
    let farthest = 0, split = -1;
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y] = points[i];
      const t = length2 ? Math.max(0, Math.min(1, ((x - first[0]) * dx + (y - first[1]) * dy) / length2)) : 0;
      const error = distance(points[i], [first[0] + dx * t, first[1] + dy * t]);
      if (error > farthest) { farthest = error; split = i; }
    }
    return farthest <= 7 ? [first, last]
      : [...simplify(points.slice(0, split + 1)).slice(0, -1), ...simplify(points.slice(split))];
  }

  function simplePolygon(points) {
    const n = points.length;
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const sign = value => Math.abs(value) < 1e-9 ? 0 : Math.sign(value);
    const inBox = (a, b, c) => [0, 1].every(i => c[i] >= Math.min(a[i], b[i]) - 1e-9 && c[i] <= Math.max(a[i], b[i]) + 1e-9);
    let area = 0;
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[(i + 1) % n], previous = points[(i + n - 1) % n];
      area += a[0] * b[1] - b[0] * a[1];
      if (distance(a, b) < 1e-7 || (!sign(cross(previous, a, b)) &&
          (a[0] - previous[0]) * (b[0] - a[0]) + (a[1] - previous[1]) * (b[1] - a[1]) < 0)) return 0;
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        const c = points[j], d = points[(j + 1) % n];
        const ac = sign(cross(a, b, c)), ad = sign(cross(a, b, d));
        const ca = sign(cross(c, d, a)), cb = sign(cross(c, d, b));
        if ((ac * ad < 0 && ca * cb < 0) || (!ac && inBox(a, b, c)) || (!ad && inBox(a, b, d)) ||
            (!ca && inBox(c, d, a)) || (!cb && inBox(c, d, b))) return 0;
      }
    }
    return area / 2;
  }

  function wallLength(raw, unit) {
    const value = raw.trim();
    if (unit === 'mm') {
      if (!/^\d{1,8}$/.test(value)) return 0;
      const mm = Number(value);
      return mm > 0 && mm <= 10000000 ? mm / 1000 : 0;
    }
    if (unit !== 'm' || !/^\d{1,5}(?:[,.]\d{1,3})?$/.test(value)) return 0;
    const metres = Number(value.replace(',', '.'));
    return metres > 0 && metres <= 10000 ? metres : 0;
  }

  function buildWalls(points, lengths) {
    if (points.length < 3 || points.length > MAX_WALLS || lengths.length !== points.length ||
        lengths.some(length => !Number.isFinite(length) || length <= 0 || length > 10000)) return null;
    const sketchArea = simplePolygon(points);
    if (Math.abs(sketchArea) < 100) return null;
    const perimeter = lengths.reduce((total, length) => total + length, 0);
    if (2 * Math.max(...lengths) >= perimeter) return null;

    const headings = points.map(([x, y], i) => {
      const next = points[(i + 1) % points.length];
      return Math.atan2(next[1] - y, next[0] - x);
    });
    // Snap nearly perpendicular walls relative to the first drawn wall.
    const axis = headings[0];
    const initial = headings.map(heading => {
      const snap = axis + Math.round((heading - axis) / (Math.PI / 2)) * (Math.PI / 2);
      return Math.abs(wrap(heading - snap)) <= Math.PI / 18 ? snap : heading;
    });
    let fitted = initial.slice(), shape;
    for (let iteration = 0; iteration < 40; iteration++) {
      let x = 0, y = 0, xx = 0, xy = 0, yy = 0;
      shape = [];
      const derivatives = fitted.map((angle, i) => {
        shape.push([x, y]);
        const dx = lengths[i] * Math.cos(angle), dy = lengths[i] * Math.sin(angle);
        x += dx; y += dy;
        xx += dy * dy; xy -= dx * dy; yy += dx * dx;
        return [-dy, dx];
      });
      if (Math.hypot(x, y) <= 0.0000001) {
        if (Math.sign(simplePolygon(shape)) !== Math.sign(sketchArea)) return null;
        for (let i = 0; i < points.length; i++) {
          const prev = (i + points.length - 1) % points.length;
          const drawnTurn = wrap(initial[i] - initial[prev]);
          const fittedTurn = wrap(fitted[i] - fitted[prev]);
          if (Math.abs(drawnTurn) >= Math.PI / 6 && Math.sign(fittedTurn) !== Math.sign(drawnTurn)) return null;
        }
        return {
          drawingHeading: axis * 180 / Math.PI,
          walls: lengths.map((len, i) => ({len, t: i ? wrap(fitted[i] - fitted[i - 1]) * 180 / Math.PI : 0}))
        };
      }
      // Solve J Δθ = −gap with the smallest angle update. The wall lengths stay fixed.
      const det = xx * yy - xy * xy;
      if (det <= (xx + yy) ** 2 * 1e-12) return null;
      const u = (xy * y - yy * x) / det, v = (xy * x - xx * y) / det;
      fitted = fitted.map((angle, i) => {
        const [dx, dy] = derivatives[i], step = dx * u + dy * v;
        return angle + Math.max(-0.2, Math.min(0.2, step));
      });
      if (fitted.some((angle, i) => Math.abs(wrap(angle - initial[i])) > Math.PI / 4)) return null;
    }
    return null;
  }
  function install({app, project, room, navigation, header, redraw, geometry, save, onSaved, onNext, notify, escape}) {
    const mode = new WeakMap(), drafts = new WeakMap();
    let gesture, previewFrame = 0;
    function drawPreview() {
      previewFrame = 0;
      if (!gesture?.board.isConnected) return;
      const {board, points, r} = gesture;
      board.querySelector('[data-finger-lines]').innerHTML = boardMarkup(draft(r), [...draft(r).points, ...simplify(points)]);
    }
    const active = () => {
      const r = room();
      return navigation().view === 'room' && mode.get(project()) === 'finger' && r && !r.walls.length ? r : null;
    };
    function draft(r) {
      if (!drafts.has(r)) drafts.set(r, {points: [], closed: false, values: [], unit: 'mm', selected: -1, error: ''});
      return drafts.get(r);
    }

    function selector(p) {
      const finger = mode.get(p) === 'finger';
      return '<div class="card finger-choice" role="group" aria-label="Способ замера">' +
        '<button type="button" class="chip" data-finger-mode="laser" aria-pressed="' + !finger + '">Дальномером</button>' +
        '<button type="button" class="chip" data-finger-mode="finger" aria-pressed="' + finger + '">Нарисовать пальцем</button>' +
        (finger ? '<p class="small muted">Выберите пустое помещение или добавьте новое. Готовые помещения появятся на вкладке «План».</p>' : '') + '</div>';
    }

    function boardMarkup(s, preview) {
      const points = preview || s.points;
      const path = points.map((p, i) => (i ? 'L' : 'M') + p.join(' ')).join(' ') + (s.closed ? ' Z' : '');
      let walls = '<path d="' + path + '" fill="' + (s.closed ? 'var(--acc-soft)' : 'none') +
        '" stroke="var(--acc)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>';
      for (let i = 0; i < points.length - (s.closed ? 0 : 1); i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        const x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2;
        if (s.closed) {
          walls += '<g data-finger-wall="' + i + '" role="button" tabindex="0" aria-label="Ввести длину стены ' + (i + 1) +
            '" aria-pressed="' + (s.selected === i) + '"><line class="finger-highlight" x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] +
            '"/><line class="finger-wall-hit" x1="' + a[0] + '" y1="' + a[1] + '" x2="' + b[0] + '" y2="' + b[1] + '"/>' +
            '<circle class="finger-wall-number" cx="' + x + '" cy="' + y + '" r="15"/>' +
            '<text x="' + x + '" y="' + y + '" dy=".34em" text-anchor="middle" font-size="13" fill="var(--ink)" pointer-events="none">' + (i + 1) + '</text></g>';
        } else {
          walls += '<circle cx="' + x + '" cy="' + y + '" r="9" fill="var(--surface)"/>' +
            '<text x="' + x + '" y="' + y + '" dy=".34em" text-anchor="middle" font-size="11" fill="var(--ink)">' + (i + 1) + '</text>';
        }
      }
      for (const [i, [x, y]] of points.entries()) {
        const endpoint = i === 0 || (!s.closed && i === points.length - 1);
        walls += '<circle cx="' + x + '" cy="' + y + '" r="' + (endpoint ? 5 : 3) + '" fill="var(--acc)"/>';
      }
      return walls;
    }

    function previewText(r, s) {
      const lengths = s.points.map((_, i) => wallLength(s.values[i] || '', s.unit));
      const count = lengths.filter(Boolean).length;
      if (count !== lengths.length) return 'Корректных длин: ' + count + ' из ' + lengths.length + '. Заполните все стены для расчёта.';
      const fitted = buildWalls(s.points, lengths);
      if (!fitted) return 'По этим длинам контур не замыкается. Проверьте размеры и порядок стен.';
      const g = geometry({...r, ...fitted});
      if (!g.closed || !Number.isFinite(g.floor) || !Number.isFinite(g.perim)) return 'Не удалось проверить контур. Проверьте размеры.';
      const fmt = n => n > 0 && n < 0.001 ? 'менее 0,001' : n.toLocaleString('ru-RU', {maximumFractionDigits: 3});
      return 'Приблизительная площадь: ' + fmt(g.floor) + ' м². Периметр по введённым длинам: ' + fmt(g.perim) + ' м. Контур замкнут. Уточните углы диагоналями.';
    }
    function editor(r) {
      const s = draft(r);
      return header(r.name) + '<div class="card finger-editor"><h3>Нарисовать пальцем</h3>' +
        '<p class="small muted">Обведите стены помещения по кругу или ставьте углы касаниями. Чтобы продолжить линию, начните с последнего угла.</p>' +
        '<svg data-finger-board aria-label="Эскиз помещения" viewBox="0 0 ' + WIDTH + ' ' + HEIGHT + '">' +
        '<defs><pattern id="finger-grid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="var(--line)"/></pattern></defs>' +
        '<rect width="100%" height="100%" fill="url(#finger-grid)"/><g data-finger-lines>' + boardMarkup(s) + '</g></svg>' +
        '<div class="chips finger-actions"><button type="button" class="chip" data-finger-action="undo"' + (s.points.length ? '' : ' disabled') + '>Отменить</button>' +
        '<button type="button" class="chip" data-finger-action="clear"' + (s.points.length ? '' : ' disabled') + '>Очистить</button>' +
        '<button type="button" class="chip" data-finger-action="close"' + (s.closed || s.points.length < 3 ? ' disabled' : '') + '>Контур замкнут</button></div>' +
        (s.closed ? '<form data-finger-form><label class="f">Единицы длины стен<select data-finger-unit aria-label="Единицы длины стен"><option value="mm"' + (s.unit === 'mm' ? ' selected' : '') + '>Миллиметры (мм)</option><option value="m"' + (s.unit === 'm' ? ' selected' : '') + '>Метры (м)</option></select></label>' +
          '<p class="small muted">Нажмите на стену или её номер на эскизе, чтобы перейти к нужному полю. Укажите длину каждой стены, например ' + (s.unit === 'mm' ? '3245 мм' : '3,245 м') + '. При переключении единиц введённые размеры пересчитываются. Углы приблизительные, их можно уточнить диагоналями.</p>' +
          '<div class="grid2">' + s.points.map((_, i) => '<label class="f">Стена ' + (i + 1) + ', ' + (s.unit === 'mm' ? 'мм' : 'м') + '<input data-finger-length="' + i +
            '" inputmode="' + (s.unit === 'mm' ? 'numeric' : 'decimal') + '" maxlength="9" autocomplete="off" value="' + escape(s.values[i] || '') + '"></label>').join('') + '</div>' +
          '<p class="small muted" data-finger-preview role="status" aria-live="polite">' + escape(previewText(r, s)) + '</p>' +
          '<button class="btn wide" type="submit">Сохранить помещение</button></form>' : '') +
        '<p class="small danger" data-finger-error role="status">' + escape(s.error) + '</p></div>';
    }

    function finish(s) {
      if (s.points.length < 3 || Math.abs(simplePolygon(s.points)) < 100) {
        s.error = 'Нужны минимум три угла и контур без пересечений. Отмените последний угол или перерисуйте эскиз.';
        return;
      }
      s.closed = true;
    }

    function point(event, board) {
      const rect = board.getBoundingClientRect();
      return [
        Math.max(4, Math.min(WIDTH - 4, (event.clientX - rect.left) * WIDTH / rect.width)),
        Math.max(4, Math.min(HEIGHT - 4, (event.clientY - rect.top) * HEIGHT / rect.height))
      ];
    }

    app.addEventListener('pointerdown', event => {
      const board = event.target.closest('[data-finger-board]'), r = active();
      if (!board || !r || !event.isPrimary || event.button !== 0 || draft(r).closed) return;
      gesture = {id: event.pointerId, board, r, points: [point(event, board)]};
      board.setPointerCapture(event.pointerId);
    });
    app.addEventListener('pointermove', event => {
      if (gesture?.id !== event.pointerId || !gesture.board.isConnected) return;
      const {board, points, r} = gesture, at = point(event, board);
      if (distance(points.at(-1), at) >= 1.5 && points.length < 2048) points.push(at);
      if (!previewFrame) previewFrame = requestAnimationFrame(drawPreview);
    });
    const cancelGesture = event => {
      if (gesture?.id !== event.pointerId) return;
      const {board, r} = gesture;
      gesture = null;
      if (board.isConnected) board.querySelector('[data-finger-lines]').innerHTML = boardMarkup(draft(r));
    };
    app.addEventListener('pointercancel', cancelGesture);
    app.addEventListener('lostpointercapture', cancelGesture);
    app.addEventListener('pointerup', event => {
      if (gesture?.id !== event.pointerId) return;
      const {board, points, r} = gesture;
      gesture = null;
      if (r !== active() || !board.isConnected) return;
      const s = draft(r), at = point(event, board);
      points.push(at);
      s.error = '';
      const stroke = simplify(points);
      for (const p of stroke) {
        if (s.points.length >= 3 && distance(p, s.points[0]) <= 16 && distance(p, s.points.at(-1)) >= MIN_POINT_DISTANCE) {
          finish(s);
          break;
        }
        if (s.points.length && distance(p, s.points.at(-1)) < MIN_POINT_DISTANCE) continue;
        if (s.points.length >= MAX_WALLS) {
          s.error = 'До ' + MAX_WALLS + ' стен на помещение. Замкните контур или упростите эскиз.';
          break;
        }
        if (s.values.length >= s.points.length && s.points.length) s.values.length = s.points.length - 1;
        s.points.push(p);
      }
      redraw();
    });

    function selectWall(r, index, focusField = false) {
      const s = draft(r);
      if (!s.closed || !Number.isInteger(index) || index < 0 || index >= s.points.length) return;
      const field = app.querySelector('[data-finger-length="' + index + '"]');
      if (!field) return;
      s.selected = index;
      app.querySelectorAll('[data-finger-wall]').forEach(wall => wall.setAttribute('aria-pressed', String(Number(wall.dataset.fingerWall) === index)));
      if (focusField) {
        field.focus();
        field.scrollIntoView({block: 'nearest', inline: 'nearest'});
      }
    }

    app.addEventListener('focusin', event => {
      const r = active(), index = event.target.dataset?.fingerLength;
      if (r && index != null) selectWall(r, Number(index));
    });
    app.addEventListener('keydown', event => {
      const r = active(), wall = event.target.closest('[data-finger-wall]');
      if (!r || !wall || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      selectWall(r, Number(wall.dataset.fingerWall), true);
    });

    app.addEventListener('click', event => {
      const r0 = active(), wall = event.target.closest('[data-finger-wall]');
      if (r0 && wall) {
        selectWall(r0, Number(wall.dataset.fingerWall), true);
        return;
      }
      const choice = event.target.closest('[data-finger-mode]');
      const p = project();
      if (choice && p && navigation().view === 'project' && navigation().tab === 'rooms') {
        mode.set(p, choice.dataset.fingerMode);
        redraw();
        app.querySelector('[data-finger-mode="' + choice.dataset.fingerMode + '"]')?.focus();
        return;
      }
      const button = event.target.closest('[data-finger-action]'), r = active();
      if (!button || !r) return;
      const s = draft(r), action = button.dataset.fingerAction;
      s.error = '';
      if (action === 'clear') {
        if (s.closed && s.values.some(v => typeof v === 'string' && v.trim()) && !window.confirm('Очистить эскиз и все введённые длины?')) return;
        drafts.delete(r);
      }
      if (action === 'undo') {
        if (s.closed) { s.closed = false; s.selected = -1; }
        else {
          s.points.pop();
          s.values.length = Math.min(s.values.length, Math.max(0, s.points.length - 1));
        }
      }
      if (action === 'close') finish(s);
      redraw();
    });
    app.addEventListener('input', event => {
      const index = event.target.dataset.fingerLength, r = active();
      if (index == null || !r) return;
      const s = draft(r);
      s.values[Number(index)] = event.target.value;
      event.target.removeAttribute('aria-invalid');
      s.error = '';
      const error = app.querySelector('[data-finger-error]'); if (error) error.textContent = '';
      const preview = app.querySelector('[data-finger-preview]'); if (preview && s.closed) preview.textContent = previewText(r, s);
    });

    app.addEventListener('change', event => {
      if (!event.target.matches('[data-finger-unit]')) return;
      const r = active();
      if (!r) return;
      const s = draft(r), next = event.target.value;
      if (next === s.unit || !['mm', 'm'].includes(next)) return;
      const invalid = s.values.findIndex(value => value && value.trim() && !wallLength(value, s.unit));
      if (invalid >= 0) {
        event.target.value = s.unit;
        s.error = 'Исправьте длину стены ' + (invalid + 1) + ', затем переключите единицы.';
        app.querySelector('[data-finger-error]').textContent = s.error;
        const field = app.querySelector('[data-finger-length="' + invalid + '"]');
        field?.setAttribute('aria-invalid', 'true');
        field?.focus();
        return;
      }
      s.values = s.values.map(value => {
        if (!value || !value.trim()) return '';
        const metres = wallLength(value, s.unit);
        return next === 'mm' ? String(Math.round(metres * 1000)) : String(metres).replace('.', ',');
      });
      s.unit = next;
      s.error = '';
      redraw();
      app.querySelector('[data-finger-unit]')?.focus();
    });

    app.addEventListener('submit', event => {
      if (!event.target.matches('[data-finger-form]')) return;
      event.preventDefault();
      const r = active();
      if (!r) return;
      const s = draft(r);
      const fields = [...event.target.querySelectorAll('[data-finger-length]')];
      const lengths = fields.map(field => wallLength(field.value, s.unit));
      const showError = message => {
        s.error = message;
        app.querySelector('[data-finger-error]').textContent = message;
      };
      const invalid = lengths.findIndex(length => !length);
      if (invalid >= 0) {
        fields[invalid].setAttribute('aria-invalid', 'true');
        fields[invalid].focus();
        showError('Введите длину стены ' + (invalid + 1) + (s.unit === 'mm' ? ' в целых миллиметрах.' : ' в метрах, до трёх знаков после запятой.'));
        return;
      }
      if (Math.max(...lengths) < 0.2 && !window.confirm('Все стены короче 200 мм. Проверьте единицы измерения. Сохранить такой маленький контур?')) {
        showError('Контур не сохранён. Проверьте длины или переключите единицы.');
        return;
      }
      const fitted = buildWalls(s.points, lengths);
      if (!fitted || !geometry({...r, ...fitted}).closed) {
        showError('По этим длинам контур не замыкается. Проверьте длины и порядок стен. Можно вернуться к эскизу кнопкой «Отменить».');
        return;
      }
      const old = {walls: r.walls, closed: r.closed, drawingHeading: r.drawingHeading, sketchAngles: r.sketchAngles};
      Object.assign(r, fitted, {closed: true, sketchAngles: lengths.length > 3});
      if (!save()) {
        Object.assign(r, old);
        showError('Помещение не удалось сохранить. Эскиз и размеры доступны для повторной попытки.');
        return;
      }
      drafts.delete(r);
      if (onNext) onNext(r);
      onSaved();
      redraw();
      notify('Контур сохранён. Можно добавить следующее помещение.');
    });
    return {active, selector, editor};
  }
  return {install};
})();
