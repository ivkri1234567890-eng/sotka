/* 3.8.9-web-20261222.10 */
/*!
 * door-link.js — permanent connection of two rooms through one shared opening.
 *
 * A link stores identity plus the agreed size; geometry is derived from the
 * live wall data on every read, so changing a wall length, turning a room or
 * moving an opening keeps both sides consistent.
 *
 * Identity: every wall and opening receives a stable uid (ensureUids). Links
 * reference the uid, so deleting an unrelated opening or wall never re-binds a
 * link to the wrong object — the old index alone shifted on splice. References
 * written before uids existed keep resolving by index for compatibility.
 *
 * Model (project.doorLinks[]):
 *   {id, a:{rid, uid, i}, b:{rid, uid, i}, w, h, note, createdAt}
 *
 * Nothing here mutates a measurement without an explicit decision object:
 * compare() reports conflicts, the caller decides, linkDoors()/syncEdited()
 * write only what was approved.
 */
(function (root) {
  'use strict';

  var EPS = 1e-6;
  // Opening sizes (w/h) and wall lengths are stored in METRES in this app.
  var SIZE_TOL = 0.005;   // 5 mm — below this the two sides are the same door

  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : 0; }

  /** Stable id for a wall or an opening, so links survive splicing. */
  function newUid() {
    return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /**
   * Give every wall and opening a stable uid once.
   * @param {any} project project.
   * @returns {number} how many objects received a uid.
   */
  function ensureUids(project) {
    var added = 0;
    ((project && project.rooms) || []).forEach(function (room) {
      (room.walls || []).forEach(function (w) { if (w && !w.uid) { w.uid = newUid(); added += 1; } });
      (room.ops || []).forEach(function (o) { if (o && !o.uid) { o.uid = newUid(); added += 1; } });
    });
    return added;
  }

  /** Look a room up by id. */
  function roomById(project, rid) {
    return ((project && project.rooms) || []).filter(function (r) { return r && r.id === rid; })[0] || null;
  }

  /** Opening record at an index, index-guarded. */
  function openingOf(room, i) {
    var o = ((room && room.ops) || [])[i];
    return o && typeof o === 'object' ? o : null;
  }

  /** Length of a wall by index. */
  function wallLen(room, i) {
    var w = ((room && room.walls) || [])[i];
    return w ? num(w.len) : 0;
  }

  /** Reference object for an opening, carrying the uid when one exists. */
  function refOf(room, i) {
    var op = openingOf(room, i);
    var ref = { rid: room && room.id, i: i };
    if (op && op.uid) ref.uid = op.uid;
    return ref;
  }

  /**
   * Resolve a link side to the live opening.
   * Prefers the stable uid; falls back to the index only for legacy refs.
   * @returns {{room:any, i:number, op:any}|null} resolved opening.
   */
  function findOpening(project, ref) {
    var room = roomById(project, ref && ref.rid);
    if (!room) return null;
    var ops = room.ops || [];
    if (ref.uid) {
      for (var k = 0; k < ops.length; k += 1) {
        if (ops[k] && ops[k].uid === ref.uid) return { room: room, i: k, op: ops[k] };
      }
      return null;                        // the uid is gone: the opening was deleted
    }
    if (typeof ref.i !== 'number') return null;
    return ops[ref.i] ? { room: room, i: ref.i, op: ops[ref.i] } : null;
  }

  /**
   * Position of an opening along its wall in metres, normalised so an unset
   * offset means "centred".
   */
  function spanOf(room, op) {
    var L = wallLen(room, num(op.wall));
    var w = num(op.w);
    var off = op.offset == null ? (L - w) / 2 : num(op.offset);
    off = Math.max(0, Math.min(off, Math.max(0, L - w)));
    return { start: off, width: w, center: off + w / 2, wallLen: L };
  }

  /**
   * Compare two candidate sides and describe every disagreement.
   * @returns {{ok:boolean, conflicts:Array, resolved:object|null, sides:object|null}} report.
   */
  function compare(roomA, idxA, roomB, idxB) {
    var oa = openingOf(roomA, idxA), ob = openingOf(roomB, idxB);
    var conflicts = [];
    if (!oa || !ob) {
      return { ok: false, conflicts: [{ code: 'missing-opening', message: 'Одна из дверей не найдена.' }], resolved: null, sides: null };
    }
    if (oa.type !== 'door' || ob.type !== 'door' || !!oa.passage !== !!ob.passage || !!oa.arch !== !!ob.arch) {
      conflicts.push({ code: 'not-a-door', message: 'Типы проёмов различаются: дверь и открытый проём необходимо согласовать.' });
    }
    var wa = num(oa.w), ha = num(oa.h), wb = num(ob.w), hb = num(ob.h);
    if (Math.abs(wa - wb) > SIZE_TOL) {
      conflicts.push({ code: 'width', message: 'Ширина двери различается: ' + Math.round(wa * 1000) + ' и ' + Math.round(wb * 1000) + ' мм.', a: wa, b: wb });
    }
    if (Math.abs(ha - hb) > SIZE_TOL) {
      conflicts.push({ code: 'height', message: 'Высота двери различается: ' + Math.round(ha * 1000) + ' и ' + Math.round(hb * 1000) + ' мм.', a: ha, b: hb });
    }
    return {
      ok: conflicts.length === 0,
      conflicts: conflicts,
      resolved: { w: wa || wb, h: ha || hb },
      sides: { a: spanOf(roomA, oa), b: spanOf(roomB, ob) }
    };
  }

  /**
   * Build a link record from two resolved sides.
   * @param {{rid:string, uid?:string, i:number}} refA first side.
   * @param {{rid:string, uid?:string, i:number}} refB second side.
   * @param {{w:number, h:number}} size agreed size.
   * @param {string} id link id.
   * @returns {object} link record.
   */
  function makeLink(refA, refB, size, id) {
    return {
      id: id,
      a: { rid: refA.rid, uid: refA.uid, i: refA.i },
      b: { rid: refB.rid, uid: refB.uid, i: refB.i },
      w: num(size && size.w),
      h: num(size && size.h),
      note: '',
      createdAt: new Date().toISOString()
    };
  }

  /** Links that reference one room. */
  function linksOfRoom(project, rid) {
    return ((project && project.doorLinks) || []).filter(function (l) {
      return l && ((l.a && l.a.rid === rid) || (l.b && l.b.rid === rid));
    });
  }

  /** Link that owns an opening, or null. */
  function linkOfOpening(project, rid, i) {
    var room = roomById(project, rid);
    var op = openingOf(room, i);
    var uid = op && op.uid;
    var all = (project && project.doorLinks) || [];
    for (var k = 0; k < all.length; k += 1) {
      var l = all[k];
      if (!l) continue;
      for (var s = 0; s < 2; s += 1) {
        var side = s === 0 ? l.a : l.b;
        if (!side || side.rid !== rid) continue;
        if (uid && side.uid) { if (side.uid === uid) return l; continue; }
        if (!side.uid && side.i === i) return l;
      }
    }
    return null;
  }

  /** Copy the agreed size onto both openings of a link. */
  function syncLink(project, link) {
    var ra = findOpening(project, link.a), rb = findOpening(project, link.b);
    if (!ra || !rb) return { changed: 0 };
    var changed = 0;
    [ra.op, rb.op].forEach(function (o) {
      if (Math.abs(num(o.w) - num(link.w)) > EPS) { o.w = num(link.w); changed += 1; }
      if (Math.abs(num(o.h) - num(link.h)) > EPS) { o.h = num(link.h); changed += 1; }
    });
    return { changed: changed };
  }

  /** Re-apply every agreed size after any edit. */
  function syncAll(project) {
    var total = 0;
    ((project && project.doorLinks) || []).forEach(function (l) { total += syncLink(project, l).changed; });
    return total;
  }

  /**
   * Accept a user edit on one linked opening as the new agreed size and
   * propagate it to the other side.
   */
  function syncEdited(project, rid, idx) {
    var room = roomById(project, rid);
    var op = openingOf(room, idx);
    var link = linkOfOpening(project, rid, idx);
    if (!op || !link) return { changed: 0 };
    if(link.mirrored){
      var a=findOpening(project,link.a),b=findOpening(project,link.b);
      if(!a||!b||[a,b].some(x=>!(num(op.w)>0&&num(op.h)>0)||x.op.offset==null||num(x.op.offset)+num(op.w)>num(x.room.walls[num(x.op.wall)-1]?.len)+.001||num(op.h)>(num(x.room.h)||2.7)+.002))return {changed:0,conflict:true};
    }
    link.w = num(op.w);
    link.h = num(op.h);
    return syncLink(project, link);
  }

  /** Links whose stored size no longer matches the live openings. */
  function drift(project) {
    var out = [];
    ((project && project.doorLinks) || []).forEach(function (l) {
      var ra = findOpening(project, l.a), rb = findOpening(project, l.b);
      if (!ra || !rb) { out.push({ link: l, code: 'broken', message: 'Дверь связи больше не существует.' }); return; }
      if (Math.abs(num(ra.op.w) - num(l.w)) > SIZE_TOL || Math.abs(num(rb.op.w) - num(l.w)) > SIZE_TOL) {
        out.push({ link: l, code: 'width', message: 'Ширина двери связи расходится с согласованной.', a: num(ra.op.w), b: num(rb.op.w), agreed: num(l.w) });
      }
      if (Math.abs(num(ra.op.h) - num(l.h)) > SIZE_TOL || Math.abs(num(rb.op.h) - num(l.h)) > SIZE_TOL) {
        out.push({ link: l, code: 'height', message: 'Высота двери связи расходится с согласованной.', a: num(ra.op.h), b: num(rb.op.h), agreed: num(l.h) });
      }
    });
    return out;
  }

  /** Remove a link without touching either room's measurements. */
  function removeLink(project, linkId) {
    var list = (project && project.doorLinks) || [];
    var i = list.findIndex(function (l) { return l && l.id === linkId; });
    if (i < 0) return false;
    list.splice(i, 1);
    return true;
  }

  /**
   * Drop links that point at openings or rooms that disappeared.
   * Deleting a door or a room removes only the reference, never the neighbour.
   */
  function pruneLinks(project) {
    var list = (project && project.doorLinks) || [];
    var keep = [], removed = 0;
    list.forEach(function (l) {
      var ra = findOpening(project, l.a), rb = findOpening(project, l.b);
      if (ra && rb) keep.push(l); else removed += 1;
    });
    if (removed > 0 && project) project.doorLinks = keep;
    return { removed: removed };
  }

  /** Plain-language list of links for a room card. */
  function describe(project, rid) {
    return linksOfRoom(project, rid).map(function (l) {
      var otherId = l.a.rid === rid ? l.b.rid : l.a.rid;
      var other = roomById(project, otherId);
      return { id: l.id, room: other ? (other.name || 'помещение') : 'удалённое помещение', w: l.w, h: l.h };
    });
  }

  /** All door openings that can be linked, except the current room. */
  function listLinkableDoors(project, exceptRid) {
    var out = [];
    ((project && project.rooms) || []).forEach(function (room) {
      if (!room || room.id === exceptRid) return;
      (room.ops || []).forEach(function (o, i) {
        if (!o || o.type !== 'door') return;
        out.push({
          rid: room.id, idx: i, uid: o.uid, roomName: room.name || 'помещение',
          wall: num(o.wall), w: num(o.w), h: num(o.h),
          label: (room.name || 'помещение') + ', стена ' + num(o.wall) + ' · '
            + Math.round(num(o.w) * 1000) + '×' + Math.round(num(o.h) * 1000) + ' мм'
        });
      });
    });
    return out;
  }

  /**
   * Create a linked room behind a door and connect it immediately.
   * The new room is a rectangle whose first wall carries the shared door.
   */
  function createRoomBehindDoor(project, sourceRid, opIdx, name, idGen) {
    ensureUids(project);
    var src = roomById(project, sourceRid);
    var op = openingOf(src, opIdx);
    if (!src || !op || op.type !== 'door') throw new Error('Дверь не найдена');
    var w = num(op.w) || 0.8;
    var h = num(op.h) || 2.1;
    var depth = 1.5;              // initial depth; the surveyor enters the real size later
    var rid = (typeof idGen === 'function' ? idGen() : ('room-' + Date.now()));
    var room = {
      id: rid,
      name: name || 'Санузел',
      walls: [{ len: w, t: 0 }, { len: depth, t: 90 }, { len: w, t: 90 }, { len: depth, t: 90 }],
      h: num(src.h) || 2.7,
      ops: [{ type: 'door', wall: 0, w: w, h: h, offset: null, doorPurpose: 'interior', uid: (typeof idGen === 'function' ? idGen() : newUid()) }],
      fin: { floor: 'tile', walls: 'tile', ceiling: 'stretch' },
      cnt: {}
    };
    (project.rooms = project.rooms || []).push(room);
    room.walls.forEach(function (wall) { wall.uid = (typeof idGen === 'function' ? idGen() : newUid()); });
    project.doorLinks = project.doorLinks || [];
    var link = makeLink(refOf(src, opIdx), refOf(room, 0), { w: w, h: h },
      (typeof idGen === 'function' ? idGen() : ('link-' + Date.now())));
    project.doorLinks.push(link);
    syncLink(project, link);
    return { room: room, link: link };
  }

  /** Link two existing doors after the user approved the agreed size. */
  function linkDoors(project, aRid, aIdx, bRid, bIdx, agreed, idGen) {
    ensureUids(project);
    var ra = roomById(project, aRid), rb = roomById(project, bRid);
    if (!ra || !rb) return { ok: false, error: 'Помещение не найдено' };
    if (!openingOf(ra, aIdx) || !openingOf(rb, bIdx)) return { ok: false, error: 'Дверь не найдена' };
    project.doorLinks = project.doorLinks || [];
    var link = makeLink(refOf(ra, aIdx), refOf(rb, bIdx), agreed,
      (typeof idGen === 'function' ? idGen() : ('link-' + Date.now())));
    project.doorLinks.push(link);
    syncLink(project, link);
    return { ok: true, link: link };
  }

  // Add the other face of an existing opening, never invent receiving walls.
  // 1-based wall index in the app. Offset is explicitly confirmed in metres.
  function mirrorOpening(project, sourceRid, idx, targetRid, wall, offset, opts) {
    var source = roomById(project, sourceRid), target = roomById(project, targetRid), op = openingOf(source, idx);
    var fail = error => ({ok:false,error});
    if (!source || !target || source === target || !op || op.type !== 'door' || op.grp || op.doorPurpose === 'entry') return fail('Выберите межкомнатную дверь или проём');
    if (linkOfOpening(project, sourceRid, idx)) return fail('Проём уже связан с помещением');
    if (op.offset == null || !Number.isFinite(Number(op.offset)) || Number(op.offset)<0 || !(num(op.w)>0 && num(op.h)>0)) return fail('Сначала измерьте ширину, высоту и привязку исходного проёма');
    var sourceLength=opts?.sourceLength ?? wallLen(source,num(op.wall)-1);
    if (!(sourceLength>0) || Number(op.offset)+num(op.w)>sourceLength+.001) return fail('Исходный проём выходит за пределы стены');
    if (!Number.isInteger(wall) || !target.walls?.[wall-1]) return fail('Выберите измеренную стену соседней комнаты');
    var length = opts?.length ?? num(target.walls[wall-1].len), w = num(op.w), h = num(op.h);
    if (!Number.isFinite(offset) || offset < 0 || offset+w > length+.001 || h > (opts?.height ?? (num(target.h)||2.7))+.002) return fail('Размеры проёма не помещаются на выбранной стене');
    var overlaps = (target.ops||[]).map((o,i)=>({o,i,off:o.offset==null?(length-num(o.w))/2:num(o.offset)})).filter(x=>Number(x.o.wall)===wall&&x.off<offset+w-.001&&x.off+num(x.o.w)>offset+.001);
    if(overlaps.length) return fail('На этом месте уже есть проём. Соедините существующие проёмы после проверки размеров');
    ensureUids(project);
    var mirror = {type:'door',wall,w,h,offset,uid:newUid(),doorPurpose:'interior',passage:!!op.passage,...(op.arch?{arch:true,archRise:op.archRise}:{}),mirroredFrom:{rid:sourceRid,uid:op.uid},offsetSource:opts?.projected?'projected-confirmed':'user-confirmed'};
    if(!mirror.passage){mirror.hinge=opts?.reverse===false?(op.hinge||'a'):(op.hinge==='b'?'a':'b');mirror.swing=op.swing==='out'?'in':'out';}
    (target.ops=target.ops||[]).push(mirror);
    var link=makeLink(refOf(source,idx),refOf(target,target.ops.length-1),{w,h},newUid());
    link.mirrored=true;
    (project.doorLinks=project.doorLinks||[]).push(link);
    return {ok:true,opening:mirror,link};
  }

  root.DoorLink = {
    mirrorOpening,
    SIZE_TOL: SIZE_TOL,
    newUid: newUid,
    ensureUids: ensureUids,
    openingOf: openingOf,
    wallLen: wallLen,
    refOf: refOf,
    findOpening: findOpening,
    spanOf: spanOf,
    compare: compare,
    makeLink: makeLink,
    linksOfRoom: linksOfRoom,
    linkOfOpening: linkOfOpening,
    syncLink: syncLink,
    syncAll: syncAll,
    syncEdited: syncEdited,
    drift: drift,
    removeLink: removeLink,
    pruneLinks: pruneLinks,
    roomById: roomById,
    describe: describe,
    listLinkableDoors: listLinkableDoors,
    createRoomBehindDoor: createRoomBehindDoor,
    linkDoors: linkDoors
  };
})(typeof window !== 'undefined' ? window : globalThis);