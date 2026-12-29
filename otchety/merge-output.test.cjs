const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'), crypto=require('node:crypto'),path=require('node:path');
const dir=__dirname, a=dir;
const XLSX=require('./xlsx.full.min.js'), JSZip=require('./jszip.min.js');
global.window=global; require('./xml-js.min.js');
function node(el){
 const kids=(el.elements||[]).filter(x=>x.type==='element').map(node);
 return {localName:el.name.split(':').pop(),getAttribute:k=>el.attributes?.[k]??null,textContent:(el.elements||[]).filter(x=>x.type==='text'||x.type==='cdata').map(x=>x.text||x.cdata||'').join('')+kids.map(x=>x.textContent).join(''),getElementsByTagNameNS:(ns,tag)=>kids.flatMap(k=>[...(k.localName===tag?[k]:[]),...k.getElementsByTagNameNS(ns,tag)])};
}
class DOMParser{parseFromString(s){try{const p=xml2js(s,{compact:false});const root=p.elements.filter(x=>x.type==='element');if(root.length!==1)throw Error('root');const r=node(root[0]);return {documentElement:r,getElementsByTagNameNS:(ns,t)=>[...(r.localName===t?[r]:[]),...r.getElementsByTagNameNS(ns,t)]}}catch(e){return {getElementsByTagNameNS:()=>[{}]}}}}
const ctx={XLSX,JSZip,DOMParser,console,TextDecoder,TextEncoder,Uint8Array,ArrayBuffer,window:null,document:{readyState:'loading',addEventListener:()=>{}}};ctx.window=ctx;
vm.createContext(ctx);
for(const f of ['obrazec-read.js','obrazec-learn.js','obrazec-write.js','obrazec-merge.js'])vm.runInContext(fs.readFileSync(path.join(a,f),'utf8'),ctx,{filename:f});
const R=ctx.ObrazecRead,M=ctx.ObrazecMerge;
function xlsx(rows){const w=XLSX.utils.book_new();XLSX.utils.book_append_sheet(w,XLSX.utils.aoa_to_sheet(rows),'Данные');return XLSX.write(w,{bookType:'xlsx',type:'array'});}
const h=['Артикул','Наименование','Количество'];
function withBook(name,buf){return {name,book:R.readBook(name,buf)};}
const make=(name,rows)=>withBook(name,xlsx(rows));
const csv=(name,txt)=>withBook(name,new TextEncoder().encode(txt));
const digest=x=>crypto.createHash('sha256').update(x.book.bytes).digest('hex');
async function merge(inputs, name, opt={}){
 const before=inputs.map(digest), an=M.analyze(inputs,0);
 for(const g of an.groups)g.mode='stack';
 const res=await M.build(an,{sourceCol:true,check:true,...opt});
 const wb=XLSX.read(res.bytes,{type:'array'}); const sheets=wb.SheetNames.map(n=>[n,XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1})]);
 assert.deepEqual(inputs.map(digest),before);
 // Synthetic workbook is validated in memory; no repository output files.
 return {sheets,res};
}
(async()=>{
 const items=[make('a.xlsx',[h,['A-1','Стол',2],['A-2','Тумба',3],['A-2','Тумба',3],[],['A-3','Шкаф',4]]),make('b.xlsx',[h,['B-1','Полка',5],['B-2','Дверь',6]]),csv('c.csv','Количество;Артикул;Наименование\n7;C-1;Ручка\n8;C-2;Петля\n')];
 let x=await merge(items,'mixed-output.xlsx');
 let rows=x.sheets[0][1].filter(r=>r[0]&&/^[ABC]-[1-3]$/.test(r[0]));
 assert.equal(rows.length,8);assert.equal(rows.filter(r=>r[0]==='A-2').length,2);assert.equal(rows.find(r=>r[0]==='C-2')[2],8);assert(x.sheets.some(s=>s[0].startsWith('Сверка')));console.log('PASS MIXED 8 rows duplicate retained, blank ignored, CSV columns reordered, reconciliation present, all source hashes unchanged');
 let batch=Array.from({length:20},(_,i)=>make('branch-'+i+'.xlsx',[h,...Array.from({length:6},(_,j)=>['K'+i+'-'+j,'Деталь',i*10+j])]));
 x=await merge(batch,'stress20-output.xlsx');
 rows=x.sheets[0][1].filter(r=>/^K\d+-\d+$/.test(r[0]||''));
 assert.equal(rows.length,120);assert.equal(new Set(rows.map(r=>r[0])).size,120);assert.equal(rows.reduce((a,r)=>a+r[2],0),batch.reduce((a,_,i)=>a+60*i+15,0));assert.equal(rows.find(r=>r[0]==='K19-5')[2],195);
 console.log('PASS STRESS 20 XLSX 120 unique rows, expected quantities exact, source hashes unchanged');
 let missing=[make('a.xlsx',[h,['A-1','Стол',2],['A-2','Тумба',3]]),make('b.xlsx',[['Артикул','Наименование'],['B-1','Шкаф'],['B-2','Полка']])];
 x=await merge(missing,'missing-output.xlsx');
 assert(x.res.partial);rows=x.sheets[0][1];assert(rows.some(r=>r[0]==='B-1'&&(r[2]===undefined||r[2]===null)));assert(x.sheets.some(s=>s[0].startsWith('Сверка')));
 console.log('PASS PARTIAL missing quantity left blank, warning, reconciliation sheet');
})().catch(e=>{console.error(e);process.exit(1)});
