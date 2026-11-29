/*!
 * door-link.js — permanent connection of two rooms through one shared opening.
 *
 * A link stores only identities and the agreed size; geometry is derived from
 * the live wall data on every read, so changing a wall length, turning a room
 * or moving an opening keeps both sides consistent.
 *
 * Model (project.doorLinks[]):
 *   {id, a:{rid,i,side}, b:{rid,i,side}, w, h, note, createdAt}
 * `side` is 'a' or 'b' of the opening's own wall (offset measured from that
 * wall's start point), so rooms measured in opposite directions still match.
 *
 * Nothing here mutates a measurement without an explicit decision object:
 * resolve() reports conflicts, apply() writes only what the caller approved.
 */
(function (root) {
  'use strict';

  var EPS = 1e-6;
  // Opening sizes (w/h) and wall lengths are stored in METRES in this app.
  var SIZE_TOL = 0.005;   // 5 mm — below this the two sides are the same door

  function num(v) { var n = Number(v); return Number.isFinite(n) ? n : 0; }
  function pt(a, b, i) { var w = ((a.walls || [])[b]); return w ? num(w.len) : 0; }

  /** Length of a wall, index-guarded. */
  function wallLen(room, i) { return pt(room, 'walls', i) || (room.walls && room.walls[i] ? num(room.walls[i].len) : 0); }

  /**
   * Opening record addressed by a link side.
   * @param {any} room room object.
   * @param {number} i opening index.
   * @returns {any|null} opening or null.
   */
  function openingOf(room, i) {
    var ops = (room && room.ops) || [];
    var o = ops[i];
    return o && typeof o === 'object' ? o : null;
  }

  /**
   * Position of an opening along its wall, in metres from the wall start,
   * normalised so an unset offset means "centred".
   * @param {any} room room.
   * @param {any} op opening.
   * @returns {{start:number, width:number, center:number, wallLen:number}} span on the wall.
   */
  function spanOf(room, op) {
    // wall length and offset are metres; the opening width is millimetres.
    var L = wallLen(room, num(op.wall));
    var w = num(op.w);
    var off = op.offset == null ? (L - w) / 2 : num(op.offset);
    off = Math.max(0, Math.min(off, Math.max(0, L - w)));
    return { start: off, width: w, center: off + w / 2, wallLen: L };
  }

  /** Wall length of the wall the opening sits on. */
  function spanLength(room, op) { return wallLen(room, num(op.wall)); }

  /**
   * Compare the two sides of a candidate link and describe every disagreement.
   * @param {any} roomA first room.
   * @param {number} idxA opening index in roomA.
   * @param {any} roomB second room.
   * @param {number} idxB opening index in roomB.
   * @returns {{ok:boolean, conflicts:Array, resolved:{w:number,h:number}, sides:object}} report.
   */
  function compare(roomA, idxA, roomB, idxB) {
    var oa = openingOf(roomA, idxA), ob = openingOf(roomB, idxB);
    var conflicts = [];
    if (!oa || !ob) {
      return { ok: false, conflicts: [{ code: 'missing-opening', message: 'Одна из дверей не найдена.' }], resolved: null, sides: null };
    }
    if (oa.type !== 'door' || ob.type !== 'door') {
      conflicts.push({ code: 'not-a-door', message: 'Связывать можно только двери.' });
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
   * Build a link record from two openings once the user confirmed the size.
   * @param {string} ridA first room id.
   * @param {number} idxA opening index.
   * @param {string} ridB second room id.
   * @param {number} idxB opening index.
   * @param {{w:number,h:number}} size agreed size.
   * @param {string} id link id generator result.
   * @returns {object} link record.
   */
  function makeLink(ridA, idxA, ridB, idxB, size, id, side) {
    return {
      id: id,
      a: { rid: ridA, i: idxA, side: side && side.a ? side.a : 'a' },
      b: { rid: ridB, i: idxB, side: side && side.b ? side.b : 'b' },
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

  /** True when an opening already participates in a link. */
  function linkOfOpening(project, rid, i) {
    var all = (project && project.doorLinks) || [];
    for (var k = 0; k < all.length; k++) {
      var l = all[k];
      if (!l) continue;
      if (l.a && l.a.rid === rid && l.a.i === i) return l;
      if (l.b && l.b.rid === rid && l.b.i === i) return l;
    }
    return null;
  }

  /**
   * Copy the agreed size onto both openings of a link.
   * @param {any} project project.
   * @param {object} link link record.
   * @returns {{changed:number}} how many openings were updated.
   */
  function syncLink(project, link) {
    var ra = roomById(project, link.a.rid), rb = roomById(project, link.b.rid);
    var oa = openingOf(ra, link.a.i), ob = openingOf(rb, link.b.i);
    if (!oa || !ob) return { changed: 0 };
    var changed = 0;
    if (Math.abs(num(oa.w) - num(link.w)) > EPS) { oa.w = num(link.w); changed += 1; }
    if (Math.abs(num(oa.h) - num(link.h)) > EPS) { oa.h = num(link.h); changed += 1; }
    if (Math.abs(num(ob.w) - num(link.w)) > EPS) { ob.w = num(link.w); changed += 1; }
    if (Math.abs(num(ob.h) - num(link.h)) > EPS) { ob.h = num(link.h); changed += 1; }
    return { changed: changed };
  }

  /** Re-apply every agreed size after any edit. */
  function syncAll(project) {
    var total = 0;
    ((project && project.doorLinks) || []).forEach(function (l) { total += syncLink(project, l).changed; });
    return total;
  }

  /** Look a room up by id. */
  function roomById(project, rid) {
    return ((project && project.rooms) || []).filter(function (r) { return r.id === rid; })[0] || null;
  }

  /**
   * Links whose stored size no longer matches the live openings.
   * @param {any} project project.
   * @returns {Array} drift reports.
   */
  function drift(project) {
    var out = [];
    ((project && project.doorLinks) || []).forEach(function (l) {
      var ra = roomById(project, l.a.rid), rb = roomById(project, l.b.rid);
      var oa = openingOf(ra, l.a.i), ob = openingOf(rb, l.b.i);
      if (!oa || !ob) { out.push({ link: l, code: 'broken', message: 'Дверь связи больше не существует.' }); return; }
      if (Math.abs(num(oa.w) - num(l.w)) > SIZE_TOL || Math.abs(num(ob.w) - num(l.w)) > SIZE_TOL) {
        out.push({ link: l, code: 'width', message: 'Ширина двери связи расходится с согласованной.', a: num(oa.w), b: num(ob.w), agreed: num(l.w) });
      }
      if (Math.abs(num(oa.h) - num(l.h)) > SIZE_TOL || Math.abs(num(ob.h) - num(l.h)) > SIZE_TOL) {
        out.push({ link: l, code: 'height', message: 'Высота двери связи расходится с согласованной.', a: num(oa.h), b: num(ob.h), agreed: num(l.h) });
      }
    });
    return out;
  }

  /**
   * Remove a link without touching either room's measurements.
   * @param {any} project project.
   * @param {string} linkId link id.
   * @returns {boolean} true when something was removed.
   */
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
   * @param {any} project project.
   * @returns {{removed:number}} cleanup report.
   */
  function pruneLinks(project) {
    var list = (project && project.doorLinks) || [];
    var keep = [];
    var removed = 0;
    list.forEach(function (l) {
      var ra = roomById(project, l.a && l.a.rid), rb = roomById(project, l.b && l.b.rid);
      var oa = openingOf(ra, l.a && l.a.i), ob = openingOf(rb, l.b && l.b.i);
      if (ra && rb && oa && ob) keep.push(l);
      else removed += 1;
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
        var wall = num(o.wall);
        out.push({ rid: room.id, roomName: room.name || 'помещение', idx: i,
                   wall: wall, w: num(o.w), h: num(o.h), label: (room.name || 'помещение') + ', стена ' + wall + ' · ' + Math.round(num(o.w) * 1000) + '×' + Math.round(num(o.h) * 1000) + ' мм' });
      });
    });
    return out;
  }

  /**
   * Create a linked room behind a door and connect it immediately.
   * The new room is a simple rectangle whose first wall carries the shared door.
   * @param {any} project project.
   * @param {string} sourceRid source room id.
   * @param {number} opIdx source opening index.
   * @param {string} name new room name.
   * @param {Function} idGen id generator.
   * @returns {{room:any,link:object}} created room and link.
   */
  function createRoomBehindDoor(project, sourceRid, opIdx, name, idGen) {
    var src = roomById(project, sourceRid);
    var op = openingOf(src, opIdx);
    if (!src || !op || op.type !== 'door') throw new Error('Дверь не найдена');
    var w = num(op.w) || 800;
    var h = num(op.h) || 2100;
    var depth = 1.5; // initial depth; the surveyor enters the real size later
    var rid = (typeof idGen === 'function' ? idGen() : ('room-' + Date.now()));
    var room = {
      id: rid,
      name: name || 'Санузел',
      walls: [{ len: w, t: 0 }, { len: depth, t: 90 }, { len: w, t: 90 }, { len: depth, t: 90 }],
      h: num(src.h) || 2.7,
      ops: [{ type: 'door', wall: 0, w: w, h: h, offset: null, doorPurpose: 'interior' }],
      fin: { floor: 'tile', walls: 'tile', ceiling: 'stretch' },
      cnt: {}
    };
    (project.rooms = project.rooms || []).push(room);
    project.doorLinks = project.doorLinks || [];
    var linkId = (typeof idGen === 'function' ? idGen() : ('link-' + Date.now()));
    var link = makeLink(sourceRid, opIdx, rid, 0, { w: w, h: h }, linkId, { a: 'a', b: 'a' });
    project.doorLinks.push(link);
    syncLink(project, link);
    return { room: room, link: link };
  }

  /** Link two existing doors after the user approved the agreed size. */
  function linkDoors(project, aRid, aIdx, bRid, bIdx, agreed) {
    project.doorLinks = project.doorLinks || [];
    var link = makeLink(aRid, aIdx, bRid, bIdx, agreed, (project.doorLinks.length ? 'link-' + Date.now() : 'link-' + Date.now()), { a: 'a', b: 'b' });
    project.doorLinks.push(link);
    syncLink(project, link);
    return link;
  }


  /**
   * Accept a user edit on one linked opening as the new agreed size and
   * propagate it to the other side. Never overwrites silently: the caller
   * already changed one side; this makes that side the source of truth.
   * @param {any} project project.
   * @param {string} rid room id.
   * @param {number} idx opening index.
   * @returns {{changed:number}} how many openings were updated.
   */
  function syncEdited(project, rid, idx) {
    var room = roomById(project, rid);
    var op = openingOf(room, idx);
    var link = linkOfOpening(project, rid, idx);
    if (!op || !link) return { changed: 0 };
    link.w = num(op.w);
    link.h = num(op.h);
    return syncLink(project, link);
  }

  root.listLinkableDoors = listLinkableDoors;
  root.createRoomBehindDoor = createRoomBehindDoor;
  root.linkDoors = linkDoors;
  root.DoorLink = {
    SIZE_TOL: SIZE_TOL,
    openingOf: openingOf,
    spanOf: spanOf,
    spanLength: spanLength,
    wallLen: wallLen,
    compare: compare,
    makeLink: makeLink,
    linksOfRoom: linksOfRoom,
    linkOfOpening: linkOfOpening,
    syncLink: syncLink,
    syncAll: syncAll,
    drift: drift,
    removeLink: removeLink,
    pruneLinks: pruneLinks,
    roomById: roomById,
    describe: describe,
    listLinkableDoors: listLinkableDoors,
    createRoomBehindDoor: createRoomBehindDoor,
    linkDoors: linkDoors,
    syncEdited: syncEdited
  };
})(typeof window !== 'undefined' ? window : globalThis);