const assert=require('node:assert/strict'),p=require('../pomoshnik/pdf-excel.js');
assert.deepEqual(p.parseCuts('20; 40,5; 90'),[20,40.5,90]);assert.deepEqual(p.parseCuts(''),[]);
for(const x of ['40; 20','0; 100','nan','20;20','1e2'])assert.throws(()=>p.parseCuts(x));
assert.equal(p.numeric('00123'),null);assert.equal(p.numeric('1234567890123456'),null);assert.equal(p.numeric('1e3'),null);assert.equal(p.numeric('=1+2'),null);assert.equal(p.numeric('21,5'),'21.5');assert.equal(p.numeric('0'),'0');assert.equal(p.col(26),'AA');
const s=p.sheetXML([['00123','=A1','<x> &','20,5','😀']],true);assert.match(s,/t="inlineStr".*00123/);assert.match(s,/<v>20.5<\/v>/);assert.match(s,/&lt;x&gt; &amp;/);assert.ok(!s.includes('<f>'));assert.match(s,/😀/);assert.throws(()=>p.sheetXML([['\u0000']],false));assert.throws(()=>p.sheetXML([['\uD800']],false));
const items=[['A',10,20],['B',100,20],['C',200,20],['a',10,35],['b',100,35],['c',200,35],['d',10,50],['f',200,50]].map(([str,x,y])=>({str,width:10,transform:[10,0,0,-10,x,y]}));let l=p.layout(items,{transform:[1,0,0,1,0,0],width:300,height:600,scale:1},(_,m)=>m);
assert.deepEqual(p.grid(l).data,[['A','B','C'],['a','b','c'],['d','','f']]);assert.deepEqual(p.grid(l,[]).data,[['A B C'],['a b c'],['d f']]);
console.log('unit: cuts, conservative numeric, safe OOXML, three columns, missing cells, manual one-column PASS');
