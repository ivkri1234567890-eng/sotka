const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(__dirname+'/obrazec-merge.js','utf8');
const def=src.match(/function resultGuard\(\)\{[^\n]+\}/)[0];
const guard=vm.runInNewContext(def+';resultGuard()');
const initial=guard.current();assert(guard.accept(initial));console.log('PASS unchanged result accepted');
guard.invalidate();assert(!guard.accept(initial));console.log('PASS stale result rejected');
const next=guard.current();assert(guard.accept(next));guard.invalidate();guard.invalidate();assert(!guard.accept(next));console.log('PASS successive settings edits reject old token');
assert(guard.accept(guard.current()));console.log('PASS re-run accepted');

const naming=src.match(/function uniqueInputName\([^]*?\n\}/)[0];
const unique=vm.runInNewContext(naming+';uniqueInputName');
assert.equal(unique('Отчёт.xlsx',[]),'Отчёт.xlsx');
assert.equal(unique('Отчёт.xlsx',['Отчёт.xlsx','Отчёт (2).xlsx']),'Отчёт (3).xlsx');
assert.equal(unique('A.XLSX',['a.xlsx','A (2).xlsx']),'A (3).XLSX');
assert.equal(unique('a.csv',['a.xlsx']),'a.csv');console.log('PASS duplicate name allocation');
