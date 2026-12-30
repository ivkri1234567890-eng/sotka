const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/obrazec-merge.js','utf8');
const def=src.match(/function resultGuard\(\)\{[^\n]+\}/)[0];
const guard=vm.runInNewContext(def+';resultGuard()');
const initial=guard.current();assert(guard.accept(initial));console.log('PASS unchanged result accepted');
guard.invalidate();assert(!guard.accept(initial));console.log('PASS stale result rejected');
const next=guard.current();assert(guard.accept(next));guard.invalidate();guard.invalidate();assert(!guard.accept(next));console.log('PASS successive settings edits reject old token');
assert(guard.accept(guard.current()));console.log('PASS re-run accepted');
