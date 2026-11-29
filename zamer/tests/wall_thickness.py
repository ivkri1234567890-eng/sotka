"""Wall thickness contract. Pure model — runs the browser module in Node.

Run: python zamer/tests/wall_thickness.py
"""
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODULE = ROOT / 'wall-thickness.js'

HARNESS = r"""
const fs = require('fs');
const src = fs.readFileSync(process.env.WALL_THICKNESS_MODULE, 'utf8');
const g = {};
(new Function('globalThis', src))(g);
const W = g.WallThickness;

function room(id, walls) { return {id, name:id, walls: walls.map(len => ({len}))}; }
function project(rooms) { return {rooms, wallShares: []}; }
function wall(i) { return {rid: 'a', i}; }
function aref(p, rid, i) { W.ensureUids(p); return W.refOf(W && p.rooms.find(r => r.id === rid), i); }

const out = {};
function run(name, fn) {
  try { out[name] = {ok:true, value: fn()}; }
  catch (e) { out[name] = {ok:false, error: String(e && e.message || e)}; }
}

run('unset_is_unknown', () => W.read(room('a', [4, 3, 4, 3]), 0));

run('write_sets_measured', () => {
  const r = room('a', [4, 3, 4, 3]);
  const res = W.write(r, 0, {mm: 180});
  return {ok: res.ok, rec: res.record, raw: r.walls[0]};
});

run('write_rejects_out_of_range', () => {
  const r = room('a', [4, 3, 4, 3]);
  const low = W.write(r, 0, {mm: 5});
  const high = W.write(r, 0, {mm: 5000});
  return {low: low.ok, high: high.ok, error: high.error, hasThk: Object.prototype.hasOwnProperty.call(r.walls[0], 'thk')};
});

run('write_rejects_garbage', () => {
  const r = room('a', [4, 3, 4, 3]);
  const res = W.write(r, 0, {mm: 'abc'});
  return {ok: res.ok, hasThk: Object.prototype.hasOwnProperty.call(r.walls[0], 'thk')};
});

run('clearing_returns_to_unknown', () => {
  const r = room('a', [4, 3, 4, 3]);
  W.write(r, 0, {mm: 180});
  const res = W.write(r, 0, {mm: null});
  return {ok: res.ok, rec: res.record, hasThk: Object.prototype.hasOwnProperty.call(r.walls[0], 'thk')};
});

run('source_unknown_clears_value', () => {
  const r = room('a', [4, 3, 4, 3]);
  W.write(r, 0, {mm: 180});
  W.write(r, 0, {src: 'unknown'});
  return W.read(r, 0);
});

run('docs_source_kept', () => {
  const r = room('a', [4, 3, 4, 3]);
  W.write(r, 0, {mm: 250});
  W.write(r, 0, {src: 'docs'});
  const rec = W.read(r, 0);
  return {known: rec.known, src: rec.src, mm: rec.mm};
});

run('measured_without_src_defaults', () => {
  const r = room('a', [4, 3, 4, 3]);
  W.write(r, 0, {mm: 120});
  return W.read(r, 0);
});

run('finish_recorded', () => {
  const r = room('a', [4, 3, 4, 3]);
  W.write(r, 0, {mm: 180, finish: 'with'});
  const a = W.read(r, 0);
  W.write(r, 0, {finish: 'without'});
  const b = W.read(r, 0);
  W.write(r, 0, {finish: 'bogus'});
  const c = W.read(r, 0);
  return {with: a.finish, without: b.finish, bogus: c.finish};
});

run('note_truncated', () => {
  const r = room('a', [4, 3, 4, 3]);
  W.write(r, 0, {mm: 180, note: 'x'.repeat(900)});
  return W.read(r, 0).note.length;
});

run('unknown_count', () => {
  const r = room('a', [4, 3, 4, 3]);
  const before = W.unknownCount(r);
  W.write(r, 0, {mm: 180});
  W.write(r, 1, {mm: 90});
  return {before, after: W.unknownCount(r), total: r.walls.length};
});

run('shared_wall_syncs_both', () => {
  const a = room('a', [4, 3, 4, 3]), b = room('b', [3, 2, 3, 2]);
  const p = project([a, b]);
  const res = W.linkShared(p, aref(p,'a',1), aref(p,'b',0), {mm: 200, src:'measured', finish:'with'}, () => 'S1');
  return {ok: res.ok, aRec: W.read(a, 1), bRec: W.read(b, 0), shares: p.wallShares.length};
});

run('shared_update_propagates', () => {
  const a = room('a', [4, 3, 4, 3]), b = room('b', [3, 2, 3, 2]);
  const p = project([a, b]);
  W.linkShared(p, aref(p,'a',1), aref(p,'b',0), {mm: 200, src:'measured'}, () => 'S1');
  const res = W.updateShared(p, 'S1', {mm: 250});
  return {ok: res.ok, a: W.read(a, 1).mm, b: W.read(b, 0).mm, share: p.wallShares[0].mm};
});

run('shared_rejects_same_room', () => {
  const a = room('a', [4, 3, 4, 3]);
  const p = project([a]);
  return W.linkShared(p, aref(p,'a',0), aref(p,'a',1), {mm: 200, src:'measured'}, () => 'S1');
});

run('shared_rejects_double_link', () => {
  const a = room('a', [4, 3, 4, 3]), b = room('b', [3, 2, 3, 2]);
  const p = project([a, b]);
  W.linkShared(p, aref(p,'a',0), aref(p,'b',0), {mm: 200, src:'measured'}, () => 'S1');
  return W.linkShared(p, aref(p,'a',0), aref(p,'b',1), {mm: 210, src:'measured'}, () => 'S2');
});

run('shared_rejects_missing_agreement', () => {
  const a = room('a', [4, 3, 4, 3]), b = room('b', [3, 2, 3, 2]);
  const p = project([a, b]);
  return W.linkShared(p, aref(p,'a',0), aref(p,'b',0), {}, () => 'S1');
});

run('unlink_keeps_measurements', () => {
  const a = room('a', [4, 3, 4, 3]), b = room('b', [3, 2, 3, 2]);
  const p = project([a, b]);
  W.linkShared(p, aref(p,'a',1), aref(p,'b',0), {mm: 200, src:'measured'}, () => 'S1');
  const ok = W.removeShared(p, 'S1');
  return {ok, shares: p.wallShares.length, a: W.read(a, 1).mm, b: W.read(b, 0).mm};
});

run('delete_wall_keeps_neighbour', () => {
  const a = room('a', [4, 3, 4, 3]), b = room('b', [3, 2, 3, 2]);
  const p = project([a, b]);
  W.linkShared(p, aref(p,'a',1), aref(p,'b',0), {mm: 200, src:'measured'}, () => 'S1');
  a.walls.splice(1, 1);
  const res = W.pruneShared(p);
  return {removed: res.removed, shares: p.wallShares.length, rooms: p.rooms.length,
          neighbourWalls: b.walls.length, neighbourThk: W.read(b, 0).mm};
});

run('delete_room_keeps_neighbour', () => {
  const a = room('a', [4, 3, 4, 3]), b = room('b', [3, 2, 3, 2]);
  const p = project([a, b]);
  W.linkShared(p, aref(p,'a',1), aref(p,'b',0), {mm: 200, src:'measured'}, () => 'S1');
  p.rooms = p.rooms.filter(r => r.id !== 'a');
  const res = W.pruneShared(p);
  return {removed: res.removed, rooms: p.rooms.length, neighbourThk: W.read(b, 0).mm};
});

run('share_lookup', () => {
  const a = room('a', [4, 3, 4, 3]), b = room('b', [3, 2, 3, 2]);
  const p = project([a, b]);
  W.linkShared(p, aref(p,'a',1), aref(p,'b',0), {mm: 200, src:'measured'}, () => 'S1');
  return {hitA: !!W.shareAt(p, 'a', 1), hitB: !!W.shareAt(p, 'b', 0), miss: W.shareAt(p, 'a', 0)};
});

run('suggest_needs_both_inputs', () => {
  return {none: W.suggestFrom(null), onlyOuter: W.suggestFrom({outer: 400}),
          onlyInner: W.suggestFrom({inner: 220}), empty: W.suggestFrom({})};
});

run('suggest_from_two_spans', () => {
  const s = W.suggestFrom({outer: 400, inner: 220});
  return s;
});

run('suggest_rejects_implausible', () => {
  return {tooThin: W.suggestFrom({outer: 300, inner: 295}), tooThick: W.suggestFrom({outer: 9000, inner: 100}),
          negative: W.suggestFrom({outer: 200, inner: 400})};
});

run('describe_rows', () => {
  const a = room('a', [4, 3, 4, 3]), b = room('b', [3, 2, 3, 2]);
  const p = project([a, b]);
  W.write(a, 0, {mm: 180, src: 'measured', finish: 'with'});
  W.linkShared(p, aref(p,'a',1), aref(p,'b',0), {mm: 200, src:'docs'}, () => 'S1');
  return W.describe(p, a);
});

run('share_survives_neighbour_delete', () => {
  // wall 3 of room a is shared; deleting wall 1 must not re-bind the share
  const a = room('a', [4, 3, 4, 3]), b = room('b', [3, 2, 3, 2]);
  const p = project([a, b]);
  W.ensureUids(p);
  const sharedUid = a.walls[2].uid;
  W.linkShared(p, aref(p,'a',2), aref(p,'b',0), {mm: 200, src:'measured'}, () => 'S1');
  a.walls.splice(0, 1);                       // index 2 -> 1
  const pruned = W.pruneShared(p);
  const hit = W.findWall(p, p.wallShares[0].a);
  const after = W.updateShared(p, 'S1', {mm: 250});
  return {
    pruned: pruned.removed,
    stillShared: p.wallShares.length,
    resolvedIndex: hit ? hit.i : null,
    sameWall: hit ? hit.wall.uid === sharedUid : false,
    updateOk: after.ok,
    roomA: W.describe(p, a).map(r => r.mm),
    roomB: W.read(b, 0).mm
  };
});

run('share_drops_when_shared_wall_deleted', () => {
  const a = room('a', [4, 3, 4, 3]), b = room('b', [3, 2, 3, 2]);
  const p = project([a, b]);
  W.ensureUids(p);
  W.linkShared(p, aref(p,'a',2), aref(p,'b',0), {mm: 200, src:'measured'}, () => 'S1');
  a.walls.splice(2, 1);                       // delete the SHARED wall
  const pruned = W.pruneShared(p);
  return {removed: pruned.removed, shares: p.wallShares.length, rooms: p.rooms.length,
          neighbourWalls: b.walls.length, neighbourMm: W.read(b, 0).mm};
});
console.log(JSON.stringify(out));
"""


def run_harness():
    proc = subprocess.run(
        ['node', '-e', HARNESS],
        capture_output=True, text=True, encoding='utf-8',
        env={**os.environ, 'WALL_THICKNESS_MODULE': str(MODULE)})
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

    v = value(r, 'unset_is_unknown')
    check('unset_is_unknown', v['mm'] is None and v['known'] is False and v['src'] == 'unknown', str(v))

    v = value(r, 'write_sets_measured')
    check('write_sets_measured',
          v['ok'] and v['rec']['mm'] == 180 and v['rec']['known'] and v['rec']['src'] == 'measured', str(v))

    v = value(r, 'write_rejects_out_of_range')
    check('write_rejects_out_of_range',
          v['low'] is False and v['high'] is False and v['hasThk'] is False, str(v))

    v = value(r, 'write_rejects_garbage')
    check('write_rejects_garbage', v['ok'] is False and v['hasThk'] is False, str(v))

    v = value(r, 'clearing_returns_to_unknown')
    check('clearing_returns_to_unknown',
          v['rec']['mm'] is None and v['rec']['known'] is False and not v['hasThk'], str(v))

    v = value(r, 'source_unknown_clears_value')
    check('source_unknown_clears_value', v['mm'] is None and v['known'] is False, str(v))

    v = value(r, 'docs_source_kept')
    check('docs_source_kept', v['known'] and v['src'] == 'docs' and v['mm'] == 250, str(v))

    v = value(r, 'measured_without_src_defaults')
    check('measured_without_src_defaults', v['src'] == 'measured' and v['known'], str(v))

    v = value(r, 'finish_recorded')
    check('finish_recorded', v['with'] == 'with' and v['without'] == 'without' and v['bogus'] == 'without', str(v))

    v = value(r, 'note_truncated')
    check('note_truncated', v == 500, str(v))

    v = value(r, 'unknown_count')
    check('unknown_count', v['before'] == 4 and v['after'] == 2 and v['total'] == 4, str(v))

    v = value(r, 'shared_wall_syncs_both')
    check('shared_wall_syncs_both',
          v['ok'] and v['aRec']['mm'] == 200 and v['bRec']['mm'] == 200
          and v['aRec']['src'] == 'measured' and v['shares'] == 1, str(v))

    v = value(r, 'shared_update_propagates')
    check('shared_update_propagates',
          v['ok'] and v['a'] == 250 and v['b'] == 250 and v['share'] == 250, str(v))

    v = value(r, 'shared_rejects_same_room')
    check('shared_rejects_same_room', v['ok'] is False, str(v))

    v = value(r, 'shared_rejects_double_link')
    check('shared_rejects_double_link',
          v['ok'] is False and 'уже связана' in (v.get('error') or ''), str(v))

    v = value(r, 'shared_rejects_missing_agreement')
    check('shared_rejects_missing_agreement', v['ok'] is False, str(v))

    v = value(r, 'unlink_keeps_measurements')
    check('unlink_keeps_measurements',
          v['ok'] and v['shares'] == 0 and v['a'] == 200 and v['b'] == 200, str(v))

    v = value(r, 'delete_wall_keeps_neighbour')
    check('delete_wall_keeps_neighbour',
          v['removed'] == 1 and v['shares'] == 0 and v['rooms'] == 2
          and v['neighbourWalls'] == 4 and v['neighbourThk'] == 200, str(v))

    v = value(r, 'delete_room_keeps_neighbour')
    check('delete_room_keeps_neighbour',
          v['removed'] == 1 and v['rooms'] == 1 and v['neighbourThk'] == 200, str(v))

    v = value(r, 'share_lookup')
    check('share_lookup', v['hitA'] and v['hitB'] and v['miss'] is None, str(v))

    v = value(r, 'suggest_needs_both_inputs')
    check('suggest_needs_both_inputs',
          v['none'] is None and v['onlyOuter'] is None and v['onlyInner'] is None and v['empty'] is None, str(v))

    v = value(r, 'suggest_from_two_spans')
    check('suggest_from_two_spans',
          v is not None and v['mm'] == 180 and v['inputs'] == {'outer': 400, 'inner': 220}, str(v))

    v = value(r, 'suggest_rejects_implausible')
    check('suggest_rejects_implausible',
          v['tooThin'] is None and v['tooThick'] is None and v['negative'] is None, str(v))

    v = value(r, 'describe_rows')
    check('describe_rows',
          len(v) == 4 and v[0]['mm'] == 180 and v[0]['src'] == 'measured'
          and v[0]['finish'] == 'with' and not v[0]['shared']
          and v[1]['shared'] and v[1]['src'] == 'docs' and v[1]['mm'] == 200
          and v[2]['mm'] is None and not v[2]['known'], str(v))


    v = value(r, 'share_survives_neighbour_delete')
    check('share_survives_neighbour_delete',
          v['pruned'] == 0 and v['stillShared'] == 1 and v['resolvedIndex'] == 1
          and v['sameWall'] is True and v['updateOk'] is True
          and v['roomA'][1] == 250 and v['roomB'] == 250, str(v))

    v = value(r, 'share_drops_when_shared_wall_deleted')
    check('share_drops_when_shared_wall_deleted',
          v['removed'] == 1 and v['shares'] == 0 and v['rooms'] == 2
          and v['neighbourWalls'] == 4 and v['neighbourMm'] == 200, str(v))

    if failures:
        print('FAILED:')
        for f in failures:
            print('  -', f)
        return 1
    print('Wall thickness: ' + str(len(r)) + ' cases passed '
          '(unknown stays unknown, validation, sources, shared wall, safe delete, optional derivation).')
    return 0


if __name__ == '__main__':
    sys.exit(main())