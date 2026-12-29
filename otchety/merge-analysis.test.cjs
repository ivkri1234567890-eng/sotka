const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'), crypto=require('node:crypto'),path=require('node:path');
const XLSX=require('./xlsx.full.min.js');
const ctx={XLSX,console,TextDecoder,TextEncoder,Uint8Array,ArrayBuffer,window:null,document:{readyState:'loading',addEventListener:()=>{}}};ctx.window=ctx;
vm.createContext(ctx);
for(const f of ['obrazec-read.js','obrazec-learn.js','obrazec-merge.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,f),'utf8'),ctx,{filename:f});
const R=ctx.ObrazecRead,M=ctx.ObrazecMerge;
function xlsx(rows){const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet(rows),'Данные');return XLSX.write(w,{bookType:'xlsx',type:'array'});}
const h=['Артикул','Наименование','Количество'];
function withBook(name,buf){return {name,book:R.readBook(name,buf)};}
const make=(name,rows)=>withBook(name,xlsx(rows));
const csv=(name,txt)=>withBook(name,new TextEncoder().encode(txt));
const f1=make('a.xlsx',[h,['A-1','Стол',2],['A-2','Тумба',3],['A-2','Тумба',3],[],['A-3','Шкаф',4]]);
const f2=make('b.xlsx',[h,['B-1','Полка',5],['B-2','Дверь',6]]);
const f3=csv('c.csv','Артикул;Наименование;Количество\nC-1;Ручка;7\nC-2;Петля;8\n');
const a=M.analyze([f1,f2,f3],0);
const tables=a.groups[0].parts.map(p=>({file:a.files[p.f].name,count:p.t.tb.rows.filter(x=>x.kind==='data').length,rows:p.t.tb.rows.filter(x=>x.kind==='data').map(x=>p.t.sh.grid[x.r])}));
console.log(JSON.stringify({mode:a.groups[0].mode,tables,notes:a.notes}));
assert.equal(a.groups[0].mode,'stack');assert.equal(a.groups[0].parts.length,3);console.log('PASS 8 — 2 XLSX and 1 CSV detected; mode stack, columns matched');
assert.equal(tables[0].rows.filter(row=>row[0]==='A-2').length,2);console.log('PASS 9 — repeated input row remains two rows in analysis');
assert.equal(tables[0].count,4);console.log('PASS 10 — isolated blank row is ignored and next data row retained');
const pre=crypto.createHash('sha256').update(f1.book.bytes).digest('hex');
M.analyze([f1,f2,f3],1);assert.equal(crypto.createHash('sha256').update(f1.book.bytes).digest('hex'),pre);console.log('PASS 11 — switching base leaves original byte sequence unchanged');
