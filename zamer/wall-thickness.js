/*!
 * wall-thickness.js — per-wall thickness with an explicit source.
 *
 * Contract:
 *  - thickness is stored in MILLIMETRES on room.walls[i].thk;
 *  - a wall without a value is UNKNOWN, never zero and never guessed;
 *  - the source says how the number was obtained (measured / documents / unknown);
 *  - `thkFinish` records whether the number includes the finish layers;
 *  - a shared wall stores ONE agreed value, synced to both sides;
 *  - nothing is derived from a door width plus room sizes: a value appears only
 *    when the surveyor supplies the extra measurements and confirms them.
 */
(function (root) {
  'use strict';

  var SOURCES = [
    { id: 'measured', label: 'Измерено' },
    { id: 'docs', label: 'По документам' },
    { id: 'unknown', label: 'Неизвестно / нет доступа' }
  ];

  var FINISH = [
    { id: 'with', label: 'Входит отделка' },
    { id: 'without', label: 'Без отделки' },
    { id: 'unknown', label: 'Не указано' }
  ];

  var MM_MIN = 30;
  var MM_MAX = 3000;

  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : null; }
  function wallsOf(room) { return (room && room.walls) || []; }

  /**
   * Normalised thickness record for one wall. A missing value stays unknown.
   * @param {any} room room.
   * @param {number} i wall index.
   * @returns {{mm:number|null, src:string, finish:string, note:string, known:boolean}} record.
   */
  function read(room, i) {
    var w = wallsOf(room)[i];
    if (!w) return { mm: null, src: 'unknown', finish: 'unknown', note: '', known: false };
    var mm = num(w.thk);
    var src = w.thkSrc === 'measured' || w.thkSrc === 'docs' ? w.thkSrc : 'unknown';
    var finish = w.thkFinish === 'with' || w.thkFinish === 'without' ? w.thkFinish : 'unknown';
    var known = mm !== null && mm >= MM_MIN && mm <= MM_MAX && src !== 'unknown';
    if (!known) {
      // an unknown wall reports null even if a stale number is lying around
      return { mm: null, src: 'unknown', finish: finish, note: String(w.thkNote || ''), known: false };
    }
    return { mm: mm, src: src, finish: finish, note: String(w.thkNote || ''), known: true };
  }

  /**
   * Write a thickness patch, validating the value and the declared source.
   * Passing null/'' clears the value back to unknown.
   * @param {any} room room.
   * @param {number} i wall index.
   * @param {{mm?:number|null, src?:string, finish?:string, note?:string}} patch values.
   * @returns {{ok:boolean, error?:string, record?:object}} result.
   */
  function write(room, i, patch) {
    var w = wallsOf(room)[i];
    if (!w) return { ok: false, error: 'Стена не найдена' };
    var p = patch || {};
    if (Object.prototype.hasOwnProperty.call(p, 'mm')) {
      if (p.mm === null || p.mm === '' || p.mm === undefined) {
        delete w.thk;
        w.thkSrc = 'unknown';
      } else {
        var mm = Number(p.mm);
        if (!Number.isFinite(mm)) return { ok: false, error: 'Толщина должна быть числом, мм' };
        if (mm < MM_MIN || mm > MM_MAX) {
          return { ok: false, error: 'Толщина вне разумного диапазона ' + MM_MIN + '…' + MM_MAX + ' мм' };
        }
        w.thk = Math.round(mm * 10) / 10;
        if (!w.thkSrc || w.thkSrc === 'unknown') w.thkSrc = 'measured';
      }
    }
    if (Object.prototype.hasOwnProperty.call(p, 'src')) {
      if (p.src === 'measured' || p.src === 'docs' || p.src === 'unknown') {
        w.thkSrc = p.src;
        if (p.src === 'unknown') delete w.thk;
      }
    }
    if (Object.prototype.hasOwnProperty.call(p, 'finish')) {
      if (p.finish === 'with' || p.finish === 'without' || p.finish === 'unknown') w.thkFinish = p.finish;
    }
    if (Object.prototype.hasOwnProperty.call(p, 'note')) w.thkNote = String(p.note || '').slice(0, 500);
    return { ok: true, record: read(room, i) };
  }

  /** True when the wall has a usable, sourced thickness. */
  function known(room, i) { return read(room, i).known; }

  /** How many walls of a room still lack a usable thickness. */
  function unknownCount(room) {
    return wallsOf(room).reduce(function (n, _w, i) { return n + (read(room, i).known ? 0 : 1); }, 0);
  }

  /* ---------- stable identity, so shares survive splicing ---------- */

  /** Stable id for a wall. */
  function newUid() {
    return 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /**
   * Give every wall a stable uid once. Shares reference the uid, so deleting an
   * unrelated wall cannot re-bind a share to a different physical wall.
   * @param {any} project project.
   * @returns {number} how many walls received a uid.
   */
  function ensureUids(project) {
    var added = 0;
    ((project && project.rooms) || []).forEach(function (room) {
      (room.walls || []).forEach(function (w) { if (w && !w.uid) { w.uid = newUid(); added += 1; } });
    });
    return added;
  }

  /**
   * Resolve a side reference to the live wall.
   * Prefers the uid; falls back to the index for shares written before uids.
   * @returns {{room:any, i:number, wall:any}|null} resolved wall.
   */
  function findWall(project, ref) {
    var room = roomById(project, ref && ref.rid);
    if (!room) return null;
    var walls = wallsOf(room);
    if (ref.uid) {
      for (var k = 0; k < walls.length; k += 1) {
        if (walls[k] && walls[k].uid === ref.uid) return { room: room, i: k, wall: walls[k] };
      }
      return null;
    }
    if (typeof ref.i !== 'number') return null;
    return walls[ref.i] ? { room: room, i: ref.i, wall: walls[ref.i] } : null;
  }

  /** Reference object for a wall, carrying the uid when one exists. */
  function refOf(room, i) {
    var w = wallsOf(room)[i];
    var ref = { rid: room && room.id, i: i };
    if (w && w.uid) ref.uid = w.uid;
    return ref;
  }
  /* ---------- shared walls: one agreed value for two rooms ---------- */

  function roomById(project, rid) {
    return ((project && project.rooms) || []).filter(function (r) { return r.id === rid; })[0] || null;
  }

  function shareAt(project, rid, i) {
    var room = roomById(project, rid);
    var w = wallsOf(room)[i];
    var uid = w && w.uid;
    var all = (project && project.wallShares) || [];
    for (var k = 0; k < all.length; k += 1) {
      var s = all[k];
      if (!s) continue;
      for (var side = 0; side < 2; side += 1) {
        var ref = side === 0 ? s.a : s.b;
        if (!ref || ref.rid !== rid) continue;
        if (uid && ref.uid) { if (ref.uid === uid) return s; continue; }
        if (!ref.uid && ref.i === i) return s;
      }
    }
    return null;
  }

  /**
   * Link two walls as one shared wall. The agreed value is written to both.
   * @param {any} project project.
   * @param {{rid:string,i:number}} a first wall.
   * @param {{rid:string,i:number}} b second wall.
   * @param {{mm:number, src:string, finish?:string, note?:string}} agreed value.
   * @param {Function} idGen id generator.
   * @returns {{ok:boolean, error?:string, share?:object}} result.
   */
  function linkShared(project, a, b, agreed, idGen) {
    ensureUids(project);
    var ra = roomById(project, a.rid), rb = roomById(project, b.rid);
    if (!ra || !rb) return { ok: false, error: 'Помещение не найдено' };
    if (a.rid === b.rid) return { ok: false, error: 'Общая стена должна связывать два разных помещения' };
    if (shareAt(project, a.rid, a.i) || shareAt(project, b.rid, b.i)) {
      return { ok: false, error: 'Одна из стен уже связана' };
    }
    if (!agreed || !Number.isFinite(Number(agreed.mm))) {
      return { ok: false, error: 'Нужно согласованное значение толщины' };
    }
    var mm = Number(agreed.mm);
    if (mm < MM_MIN || mm > MM_MAX) return { ok: false, error: 'Толщина вне разумного диапазона' };
    var id = typeof idGen === 'function' ? idGen() : ('share-' + Date.now());
    var share = {
      id: id,
      a: { rid: a.rid, uid: a.uid, i: a.i },
      b: { rid: b.rid, uid: b.uid, i: b.i },
      mm: Math.round(mm * 10) / 10,
      src: agreed.src === 'docs' ? 'docs' : 'measured',
      finish: agreed.finish === 'with' || agreed.finish === 'without' ? agreed.finish : 'unknown',
      note: String(agreed.note || '').slice(0, 500),
      createdAt: new Date().toISOString()
    };
    (project.wallShares = project.wallShares || []).push(share);
    sync(project, share);
    return { ok: true, share: share };
  }

  /** Copy the agreed value onto both walls of a share. */
  function sync(project, share) {
    var out = 0;
    [findWall(project, share.a), findWall(project, share.b)].forEach(function (hit) {
      if (!hit) return;
      var res = write(hit.room, hit.i, { mm: share.mm, src: share.src, finish: share.finish, note: share.note });
      if (res.ok) out += 1;
    });
    return { written: out };
  }

  /** Re-apply every share. */
  function syncAll(project) {
    var n = 0;
    ((project && project.wallShares) || []).forEach(function (s) { n += sync(project, s).written; });
    return n;
  }

  /**
   * Change the agreed value of a share and propagate it to both walls.
   * @param {any} project project.
   * @param {string} shareId share id.
   * @param {{mm?:number, src?:string, finish?:string, note?:string}} patch new agreed values.
   * @returns {{ok:boolean, error?:string, share?:object}} result.
   */
  function updateShared(project, shareId, patch) {
    var share = ((project && project.wallShares) || []).filter(function (s) { return s.id === shareId; })[0];
    if (!share) return { ok: false, error: 'Связь стены не найдена' };
    var p = patch || {};
    if (Object.prototype.hasOwnProperty.call(p, 'mm')) {
      var mm = Number(p.mm);
      if (!Number.isFinite(mm) || mm < MM_MIN || mm > MM_MAX) {
        return { ok: false, error: 'Толщина вне разумного диапазона' };
      }
      share.mm = Math.round(mm * 10) / 10;
    }
    if (p.src === 'measured' || p.src === 'docs') share.src = p.src;
    if (p.finish === 'with' || p.finish === 'without' || p.finish === 'unknown') share.finish = p.finish;
    if (Object.prototype.hasOwnProperty.call(p, 'note')) share.note = String(p.note || '').slice(0, 500);
    sync(project, share);
    return { ok: true, share: share };
  }

  /** Remove a share; the measured numbers stay on both walls. */
  function removeShared(project, shareId) {
    var list = (project && project.wallShares) || [];
    var i = list.findIndex(function (s) { return s && s.id === shareId; });
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  }

  /** Drop shares pointing at walls that no longer exist. */
  function pruneShared(project) {
    var list = (project && project.wallShares) || [];
    var keep = [], removed = 0;
    list.forEach(function (s) {
      if (findWall(project, s.a) && findWall(project, s.b)) keep.push(s); else removed += 1;
    });
    if (removed && project) project.wallShares = keep;
    return { removed: removed };
  }

  /* ---------- optional derivation, never automatic ---------- */

  /**
   * Suggest a thickness from two independent measurements of the same wall.
   * Returns null unless BOTH figures are supplied, because a door width and the
   * room sizes alone say nothing about wall thickness.
   * The caller must show the inputs and ask for confirmation before writing.
   * @param {{outer:number, inner:number}} m measured outer and inner spans, mm.
   * @returns {{mm:number, inputs:object, note:string}|null} suggestion.
   */
  function suggestFrom(m) {
    if (!m || typeof m !== 'object') return null;
    var outer = Number(m.outer), inner = Number(m.inner);
    if (!Number.isFinite(outer) || !Number.isFinite(inner)) return null;
    if (outer <= 0 || inner <= 0) return null;
    var diff = outer - inner;
    if (diff < MM_MIN || diff > MM_MAX) return null;   // implausible for one wall
    return {
      mm: Math.round(diff * 10) / 10,
      inputs: { outer: outer, inner: inner },
      note: 'Вычислено как разность наружного и внутреннего размера. Проверьте и подтвердите.'
    };
  }

  /** Plain rows for the statement and the wall card. */
  function describe(project, room) {
    return wallsOf(room).map(function (_w, i) {
      var rec = read(room, i);
      var share = shareAt(project, room.id, i);
      return {
        wall: i + 1,
        mm: rec.mm,
        known: rec.known,
        src: rec.src,
        srcLabel: (SOURCES.filter(function (s) { return s.id === rec.src; })[0] || SOURCES[2]).label,
        finish: rec.finish,
        finishLabel: (FINISH.filter(function (f) { return f.id === rec.finish; })[0] || FINISH[2]).label,
        note: rec.note,
        shared: !!share
      };
    });
  }

  root.WallThickness = {
    SOURCES: SOURCES,
    FINISH: FINISH,
    MM_MIN: MM_MIN,
    MM_MAX: MM_MAX,
    read: read,
    write: write,
    known: known,
    unknownCount: unknownCount,
    newUid: newUid,
    ensureUids: ensureUids,
    findWall: findWall,
    refOf: refOf,
    shareAt: shareAt,
    linkShared: linkShared,
    updateShared: updateShared,
    removeShared: removeShared,
    pruneShared: pruneShared,
    sync: sync,
    syncAll: syncAll,
    suggestFrom: suggestFrom,
    describe: describe
  };
})(typeof window !== 'undefined' ? window : globalThis);