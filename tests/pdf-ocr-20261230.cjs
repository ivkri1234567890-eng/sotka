const assert=require('node:assert/strict'),o=require('../pomoshnik/pdf-ocr.js'),p=require('../pomoshnik/pdf-excel.js');
const h='level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
const line=(x,y,w,t,c=98)=>['5','1','1','1','1','1',x,y,w,30,c,t].join('\t');
let r=o.fromTSV([h,line(30,20,30,'Артикул'),line(300,20,30,'Цена'),line(30,100,60,'00123'),line(300,100,70,'12,50',61)].join('\n'),600,800);
assert.equal(r.total,4);assert.deepEqual(p.grid(p.layout(r.items,r.viewport,r.transform)).lowCells,[[false,false],[false,true]]);assert.equal(r.low,1);assert.equal(r.confidence,89);assert.deepEqual(p.grid(p.layout(r.items,r.viewport,r.transform)).data,[['Артикул','Цена'],['00123','12,50']]);
assert.equal(o.fromTSV(h+'\n',600,800).total,0);assert.equal(o.fromTSV(line(10,20,50,'00123'),600,800).total,1);assert.throws(()=>o.fromTSV('bad',100,100));assert.throws(()=>o.fromTSV(h+'\n'+line(-1,10,40,'bad'),100,100));
assert.deepEqual(o.fit(100,200,false),{width:100,height:200,scale:1});assert.ok(o.fit(5000,8000,true).width*o.fit(5000,8000,true).height<=3500000);assert.ok(Math.max(o.fit(5000,8000,true).width,o.fit(5000,8000,true).height)<=2200);
assert.equal(o.kind(Uint8Array.from([137,80,78,71,13,10,26,10])),'png');assert.equal(o.kind(Uint8Array.from([255,216,255])),'jpg');assert.equal(o.kind(new TextEncoder().encode('%PDF-1.4')),'pdf');assert.equal(o.kind(new TextEncoder().encode('<svg>')),'');
console.log('PASS TSV, Russian strings + leading zeros, confidence, blank/error, fit, file signatures');