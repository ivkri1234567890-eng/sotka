"""Door-link geometry and safety cases. Pure model — no browser needed.

Run: python zamer/tests/door_link.py
The module under test is zamer/door-link.js, loaded into Node so the same code
the browser runs is the code being checked.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODULE = ROOT / 'door-link.js'

HARNESS = r"""
const fs = require('fs');
const src = fs.readFileSync(process.env.DOOR_LINK_MODULE, 'utf8');
const g = {};
(new Function('globalThis', src))(g);
const D = g.DoorLink;

function room(id, walls, ops, extra) {
  return Object.assign({id, name:id, walls: walls.map(len => ({len})), ops: ops.map(o => Object.assign({type:'door'}, o))}, extra || {});
}
function project(rooms) { return {rooms, doorLinks: []}; }
function mkLink(p, ridA, iA, ridB, iB, size, id) {
  D.ensureUids(p);
  const ra = D.roomById(p, ridA), rb = D.roomById(p, ridB);
  return D.makeLink(D.refOf(ra, iA), D.refOf(rb, iB), size, id);
}

const out = {};
function run(name, fn) {
  try { out[name] = {ok:true, value: fn()}; }
  catch (e) { out[name] = {ok:false, error: String(e && e.message || e)}; }
}

// corridor 4000x2000 measured clockwise; bathroom 2000x1500 measured the
// opposite way (walls listed in reverse), door on its wall 2.
run('span_centre', () => {
  const r = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  return D.spanOf(r, r.ops[0]);
});

run('span_explicit_offset', () => {
  const r = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1, offset:0.25}]);
  return D.spanOf(r, r.ops[0]);
});

run('span_offset_clamped', () => {
  const r = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1, offset:99}]);
  return D.spanOf(r, r.ops[0]);
});

run('compare_equal', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  return D.compare(a, 0, b, 0);
});

run('compare_width_mismatch', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.9, h:2.1}]);
  return D.compare(a, 0, b, 0);
});

run('compare_height_mismatch', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.0}]);
  return D.compare(a, 0, b, 0);
});

run('compare_within_tolerance', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.803, h:2.102}]);  // 3 mm / 2 mm: inside tolerance
  return D.compare(a, 0, b, 0);
});

run('compare_not_a_door', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'window', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  return D.compare(a, 0, b, 0);
});

run('compare_missing', () => {
  const a = room('c', [4, 2, 4, 2], []);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  return D.compare(a, 0, b, 0);
});

run('sync_both_sides', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.9, h:2.0}]);
  const p = project([a, b]);
  const link = mkLink(p, 'c', 0, 'b', 0, {w:0.9, h:2.1}, 'L1');
  p.doorLinks.push(link);
  const res = D.syncLink(p, link);
  return {changed: res.changed, a: {w:a.ops[0].w,h:a.ops[0].h}, b: {w:b.ops[0].w,h:b.ops[0].h}};
});

run('sync_is_idempotent', () => {
  // one side differs first, then both sides agree: the second pass must be a no-op
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.9, h:2.0}]);
  const p = project([a, b]);
  const link = mkLink(p, 'c', 0, 'b', 0, {w:0.8, h:2.1}, 'L1');
  p.doorLinks.push(link);
  const first = D.syncLink(p, link).changed;
  const second = D.syncLink(p, link).changed;
  return {first, second};
});

run('drift_detected', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  const p = project([a, b]);
  p.doorLinks.push(mkLink(p, 'c', 0, 'b', 0, {w:0.8, h:2.1}, 'L1'));
  b.ops[0].w = 950;                       // hand-edited on one side only
  return D.drift(p);
});

run('drift_clean', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  const p = project([a, b]);
  p.doorLinks.push(mkLink(p, 'c', 0, 'b', 0, {w:0.8, h:2.1}, 'L1'));
  return D.drift(p);
});

run('delete_door_keeps_neighbour_room', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  const p = project([a, b]);
  p.doorLinks.push(mkLink(p, 'c', 0, 'b', 0, {w:0.8, h:2.1}, 'L1'));
  a.ops.splice(0, 1);                     // corridor door deleted
  const res = D.pruneLinks(p);
  return {removed: res.removed, links: p.doorLinks.length, rooms: p.rooms.length,
          neighbourDoor: b.ops.length, neighbourWalls: b.walls.length};
});

run('delete_room_keeps_neighbour_data', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  const p = project([a, b]);
  p.doorLinks.push(mkLink(p, 'c', 0, 'b', 0, {w:0.8, h:2.1}, 'L1'));
  p.rooms = p.rooms.filter(r => r.id !== 'c');
  const res = D.pruneLinks(p);
  return {removed: res.removed, rooms: p.rooms.length, neighbourWalls: b.walls.length,
          neighbourDoorW: b.ops[0].w};
});

run('link_of_opening', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  const p = project([a, b]);
  p.doorLinks.push(mkLink(p, 'c', 0, 'b', 0, {w:0.8, h:2.1}, 'L1'));
  return {hitA: !!D.linkOfOpening(p, 'c', 0), hitB: !!D.linkOfOpening(p, 'b', 0),
          miss: D.linkOfOpening(p, 'c', 3)};
});

run('describe_room', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  b.name = 'Санузел';
  const p = project([a, b]);
  p.doorLinks.push(mkLink(p, 'c', 0, 'b', 0, {w:0.8, h:2.1}, 'L1'));
  return D.describe(p, 'c');
});

// Four orientations: the same physical door reached from rooms measured in
// opposite orders must give the same span once the wall start is normalised.
run('orientation_consistency', () => {
  const cases = [];
  const wallsBase = [4, 2, 4, 2];
  for (const rot of [0, 90, 180, 270]) {
    const a = room('a'+rot, wallsBase, [{type:'door', wall:0, w:0.8, h:2.1, offset:600}], {drawingHeading: rot});
    const b = room('b'+rot, [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1, offset:600}]);
    const cmp = D.compare(a, 0, b, 0);
    cases.push({rot, ok: cmp.ok, aCenter: cmp.sides.a.center.toFixed(3), bCenter: cmp.sides.b.center.toFixed(3)});
  }
  return cases;
});

run('list_linkable', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  const p = project([a, b]);
  return D.listLinkableDoors(p, 'c');
});

run('create_behind_door', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const p = project([a]);
  let n = 0;
  const res = D.createRoomBehindDoor(p, 'c', 0, 'Санузел', () => (++n === 1 ? 'room-2' : 'L1'));
  return {
    rooms: p.rooms.length,
    linkCount: (p.doorLinks||[]).length,
    roomName: res.room.name,
    doorW: res.room.ops[0].w,
    doorH: res.room.ops[0].h,
    linkA: p.doorLinks[0].a, linkB: p.doorLinks[0].b,
    agreedW: p.doorLinks[0].w,
    sync: {srcW: a.ops[0].w, srcH: a.ops[0].h}
  };
});

run('link_existing', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.9, h:2.0}]);
  const p = project([a, b]);
  const res = D.linkDoors(p, 'c', 0, 'b', 0, {w:0.9, h:2.1});
  return {ok: res.ok, links: p.doorLinks.length, a: a.ops[0], b: b.ops[0], linkW: res.link.w};
});
run('sync_edited_propagates', () => {
  const a = room('c', [4, 2, 4, 2], [{type:'door', wall:1, w:0.8, h:2.1}]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  const p = project([a, b]);
  p.doorLinks.push(mkLink(p, 'c', 0, 'b', 0, {w:0.8, h:2.1}, 'L1'));
  a.ops[0].w = 0.9;                     // user edits corridor side
  const res = D.syncEdited(p, 'c', 0);
  return {changed: res.changed, a: a.ops[0].w, b: b.ops[0].w, linkW: p.doorLinks[0].w};
});
run('link_survives_neighbour_delete', () => {
  // corridor has two doors; the second one is linked. Deleting the first must
  // not re-bind the link to a different physical opening (index shift).
  const a = room('c', [4, 2, 4, 2], [
    {type:'door', wall:1, w:0.8, h:2.1, offset:0.2},
    {type:'door', wall:1, w:0.8, h:2.1, offset:1.4}
  ]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  const p = project([a, b]);
  D.ensureUids(p);
  const linkedUid = a.ops[1].uid;
  p.doorLinks.push(mkLink(p, 'c', 1, 'b', 0, {w:0.8, h:2.1}, 'L1'));
  a.ops.splice(0, 1);                 // delete the neighbour door, index 1 -> 0
  const pruned = D.pruneLinks(p);
  const resolved = D.findOpening(p, p.doorLinks[0].a);
  a.ops[0].w = 0.9;                   // edit the surviving physical door
  const after = D.syncEdited(p, 'c', 0);
  return {
    pruned: pruned.removed,
    stillLinked: p.doorLinks.length,
    resolvedIndex: resolved ? resolved.i : null,
    sameOpening: resolved ? resolved.op.uid === linkedUid : false,
    syncChanged: after.changed,
    aW: a.ops[0].w, bW: b.ops[0].w
  };
});

run('link_drops_when_linked_door_deleted', () => {
  const a = room('c', [4, 2, 4, 2], [
    {type:'door', wall:1, w:0.8, h:2.1, offset:0.2},
    {type:'door', wall:1, w:0.8, h:2.1, offset:1.4}
  ]);
  const b = room('b', [2, 1.5, 2, 1.5], [{type:'door', wall:2, w:0.8, h:2.1}]);
  const p = project([a, b]);
  D.ensureUids(p);
  p.doorLinks.push(mkLink(p, 'c', 1, 'b', 0, {w:0.8, h:2.1}, 'L1'));
  a.ops.splice(1, 1);                 // delete the LINKED door
  const pruned = D.pruneLinks(p);
  return {removed: pruned.removed, links: p.doorLinks.length, rooms: p.rooms.length,
          neighbourDoorW: b.ops[0].w};
});
console.log(JSON.stringify(out));
"""


def run_harness():
    proc = subprocess.run(
        ['node', '-e', HARNESS],
        capture_output=True, text=True, encoding='utf-8',
        env={**os.environ, 'DOOR_LINK_MODULE': str(MODULE)})
    if proc.returncode != 0:
        raise SystemExit('node failed:\n' + proc.stderr)
    return json.loads(proc.stdout)


def value(result, name):
    entry = result[name]
    if not entry['ok']:
        raise AssertionError(f'{name} threw: {entry["error"]}')
    return entry['value']


def main():
    r = run_harness()
    failures = []

    def check(name, condition, detail=''):
        if not condition:
            failures.append(f'{name}: {detail}')

    v = value(r, 'span_centre')
    check('span_centre', abs(v['start'] - 0.6) < 1e-9 and abs(v['center'] - 1.0) < 1e-9, str(v))

    v = value(r, 'span_explicit_offset')
    check('span_explicit_offset', abs(v['start'] - 0.25) < 1e-9, str(v))

    v = value(r, 'span_offset_clamped')
    check('span_offset_clamped', abs(v['start'] - 1.2) < 1e-9, str(v))

    v = value(r, 'compare_equal')
    check('compare_equal', v['ok'] is True and not v['conflicts'], str(v))

    v = value(r, 'compare_width_mismatch')
    check('compare_width_mismatch',
          v['ok'] is False and any(c['code'] == 'width' for c in v['conflicts']), str(v))

    v = value(r, 'compare_height_mismatch')
    check('compare_height_mismatch',
          v['ok'] is False and any(c['code'] == 'height' for c in v['conflicts']), str(v))
    check('compare_height_keeps_width',
          not any(c['code'] == 'width' for c in v['conflicts']), str(v))

    v = value(r, 'compare_within_tolerance')
    check('compare_within_tolerance', v['ok'] is True, str(v))

    v = value(r, 'compare_not_a_door')
    check('compare_not_a_door', v['ok'] is False, str(v))

    v = value(r, 'compare_missing')
    check('compare_missing',
          v['ok'] is False and v['conflicts'][0]['code'] == 'missing-opening', str(v))

    v = value(r, 'sync_both_sides')
    check('sync_both_sides',
          v['a'] == {'w': 0.9, 'h': 2.1} and v['b'] == {'w': 0.9, 'h': 2.1}, str(v))

    v = value(r, 'sync_is_idempotent')
    check('sync_is_idempotent', v['first'] > 0 and v['second'] == 0, str(v))

    v = value(r, 'drift_detected')
    check('drift_detected', len(v) == 1 and v[0]['code'] == 'width', str(v))

    v = value(r, 'drift_clean')
    check('drift_clean', v == [], str(v))

    v = value(r, 'delete_door_keeps_neighbour_room')
    check('delete_door_keeps_neighbour_room',
          v['removed'] == 1 and v['links'] == 0 and v['rooms'] == 2
          and v['neighbourWalls'] == 4 and v['neighbourDoor'] == 1, str(v))

    v = value(r, 'delete_room_keeps_neighbour_data')
    check('delete_room_keeps_neighbour_data',
          v['removed'] == 1 and v['rooms'] == 1 and v['neighbourWalls'] == 4
          and v['neighbourDoorW'] == 0.8, str(v))

    v = value(r, 'link_of_opening')
    check('link_of_opening', v['hitA'] and v['hitB'] and v['miss'] is None, str(v))

    v = value(r, 'describe_room')
    check('describe_room', len(v) == 1 and v[0]['room'] == 'Санузел', str(v))

    v = value(r, 'orientation_consistency')
    check('orientation_consistency', all(c['ok'] for c in v), str(v))


    v = value(r, 'list_linkable')
    check('list_linkable', len(v) == 1 and v[0]['roomName'] == 'b' and v[0]['w'] == 0.8, str(v))

    v = value(r, 'create_behind_door')
    check('create_behind_door',
          v['rooms'] == 2 and v['linkCount'] == 1 and v['roomName'] == 'Санузел'
          and v['doorW'] == 0.8 and v['doorH'] == 2.1
          and v['linkA']['rid'] == 'c' and v['linkB']['rid'] == 'room-2'
          and v['agreedW'] == 0.8 and v['sync']['srcW'] == 0.8, str(v))

    v = value(r, 'link_existing')
    check('link_existing',
          v['ok'] and v['links'] == 1 and v['a']['w'] == 0.9 and v['a']['h'] == 2.1
          and v['b']['w'] == 0.9 and v['b']['h'] == 2.1 and v['linkW'] == 0.9, str(v))


    v = value(r, 'sync_edited_propagates')
    check('sync_edited_propagates',
          v['changed'] == 1 and v['a'] == 0.9 and v['b'] == 0.9 and v['linkW'] == 0.9, str(v))


    v = value(r, 'link_survives_neighbour_delete')
    check('link_survives_neighbour_delete',
          v['pruned'] == 0 and v['stillLinked'] == 1 and v['resolvedIndex'] == 0
          and v['sameOpening'] is True and v['syncChanged'] == 1
          and v['aW'] == 0.9 and v['bW'] == 0.9, str(v))

    v = value(r, 'link_drops_when_linked_door_deleted')
    check('link_drops_when_linked_door_deleted',
          v['removed'] == 1 and v['links'] == 0 and v['rooms'] == 2
          and v['neighbourDoorW'] == 0.8, str(v))

    if failures:
        print('FAILED:')
        for f in failures:
            print('  -', f)
        return 1
    print('Door-link: ' + str(len(r)) + ' cases passed '
          '(spans, size conflicts, tolerance, sync, drift, safe delete, orientations).')
    return 0


if __name__ == '__main__':
    sys.exit(main())