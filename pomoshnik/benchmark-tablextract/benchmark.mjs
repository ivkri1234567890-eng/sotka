import fs from 'node:fs';
import {createRequire} from 'node:module';
import {performance} from 'node:perf_hooks';
const engine=process.argv[2];if(!['existing','tablextract'].includes(engine))throw Error('Engine required');
const extractPdf=engine==='tablextract'?(await import('@context-dot-dev/tablextract/pdf')).extractPdf:null;
const require=createRequire(import.meta.url);
const core=require('../pdf-excel.js');
let pdfjs,reader;
if(engine==='existing')try{pdfjs=require('../pdf.min.js');reader='production pdf.min.js '+pdfjs.version;pdfjs.GlobalWorkerOptions.workerSrc=require.resolve('../pdf.worker.min.js');}
catch(e){pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');reader='same pdfjs-dist '+pdfjs.version+'; production Node load unavailable';}
if(engine==='tablextract')reader='Tablextract 0.1.1 / pdfjs-dist 5.4.296 (independent process)';
const norm=v=>String(v??'').normalize('NFC').trim().replace(/\s+/g,' ');
const expected=JSON.parse(fs.readFileSync('synthetic/expected.json','utf8'));
const modes={};
for(const item of expected){
 const bytes=fs.readFileSync('synthetic/'+item.file);
 const result={file:item.file,mode:item.mode,rows:item.rows.length};
 let a=[],b=[],meta=[],errors=[];
 let start=performance.now();
 if(engine==='existing')try{
 const doc=await pdfjs.getDocument({data:new Uint8Array(bytes),disableFontFace:true,useSystemFonts:true,isEvalSupported:false}).promise;
 for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i),view=page.getViewport({scale:1}),content=await page.getTextContent();a.push(...core.grid(core.layout(content.items,view,pdfjs.Util.transform)).data.map(row=>row.map(norm)));}
 await doc.destroy();
 }catch(e){errors.push('existing: '+String(e));}
 result.old_ms=Math.round(performance.now()-start);
 start=performance.now();
 if(engine==='tablextract')try{const results=await extractPdf(new Uint8Array(bytes),{maxPages:2,onError:e=>errors.push('tablextract: '+String(e))});
 for(const t of results)for(const r of (t.records??[])){const cells=Object.entries(r.cells??{}).map(([k,v])=>[norm(k),norm(v)]);b.push(cells.map(x=>x[1]).concat((r.path??[]).map(norm)));meta.push(cells);}}
 catch(e){errors.push('tablextract: '+String(e));}
 result.new_ms=Math.round(performance.now()-start);
 const metrics=(pred,strictHeaders=false)=>{
  let full=0,fields=0,ids=0,duplicate=0,wrong=0;
  for(const row of item.rows){
   const candidates=pred.filter(r=>r.includes(row[0]));
   if(candidates.length===1)ids++;else if(candidates.length>1)duplicate++;
   const best=Math.max(0,...candidates.map(r=>row.filter(x=>r.includes(x)).length));
   fields+=best;
   if(candidates.length===1&&best===row.length)full++;
   if(candidates.length===1&&best<row.length)wrong++;
  }
  return {full,fields,ids,duplicate,wrong};
 };
 result.old=metrics(a);result.new=metrics(b);
 // Check exact semantic header for each field as additional gate, even if all text appears together.
 const patterns=[/артикул/i,/VIN/i,/наименование/i,/количество/i,/цена/i];
 result.newHeaders=item.rows.filter(row=>meta.some(c=>row.every((v,i)=>c.some(([k,x])=>x===v&&patterns[i].test(k))))).length;
 result.newRecords=b.length;
 if(errors.length)result.errors=errors.slice(0,3).map(x=>x.slice(0,200));
 console.log(JSON.stringify(result));
 const g=modes[item.mode]??={rows:0,old:0,new:0,oldFields:0,newFields:0,newHeaders:0,oldMs:0,newMs:0,errors:0};
 g.rows+=result.rows;g.old+=result.old.full;g.new+=result.new.full;g.oldFields+=result.old.fields;g.newFields+=result.new.fields;g.newHeaders+=result.newHeaders;g.oldMs+=result.old_ms;g.newMs+=result.new_ms;g.errors+=errors.length;
}
const total=Object.values(modes).reduce((a,g)=>Object.fromEntries(Object.keys(g).map(k=>[k,(a[k]??0)+g[k]])),{});
console.log('SUMMARY '+JSON.stringify({reader,cases:expected.length,modes,total,method:'exact unique ID and all five values in same row/record; extra semantic header gate separately'}));
if(expected.length!==20||total.rows!==100)throw Error('Incomplete benchmark');
if(total.errors>0)console.log('WARNING parser errors',total.errors);
