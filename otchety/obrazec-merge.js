/* «По образцу» → «Объединить файлы»: несколько файлов одной формы → один файл в оформлении первого.
   Два способа: «сложить» (одинаковые строки суммируются — формы филиалов) и
   «друг под другом» (строки всех файлов подряд — списки менеджеров). */
(function(){
'use strict';
const R=window.ObrazecRead,L=window.ObrazecLearn,W=window.ObrazecWrite;
const {norm,normH,toNum,vkey,filled,DV}=R;
const colS=n=>XLSX.utils.encode_col(n);
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const unesc=s=>s.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&#(\d+);/g,(m,d)=>String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi,(m,h)=>String.fromCodePoint(parseInt(h,16))).replace(/&amp;/g,'&');
const AVG_RE=/%|процент|доля|средн|цена|курс|ставк|коэф|рентаб|маржин/i;

function tablesOf(book){
 const out=[];
 for(const sh of book.sheets){
  R.detectTables(sh).forEach((tb,bi)=>{const prof=R.profile(sh,tb);out.push({sh,tb,prof,key:sh.name+'#'+bi,heads:new Set(tb.cols.map(c=>normH(c.name)))});});
 }
 return out;
}
function jacc(a,b){let i=0;for(const x of a)if(b.has(x))i++;return i/Math.max(1,a.size+b.size-i);}
function mapCols(rt,ot){
 const m=new Map();const used=new Set();
 for(const c of rt.tb.cols){
  let hit=ot.tb.cols.find(x=>!used.has(x.c)&&normH(x.name)===normH(c.name));
  if(!hit){let best=null;for(const x of ot.tb.cols){if(used.has(x.c))continue;const s=L.nameSim(c.name,x.name);if(s>=0.7&&(!best||s>best.s))best={x,s};}hit=best&&best.x;}
  if(hit){m.set(c.c,hit.c);used.add(hit.c);}
 }
 return m;
}
const rowsOf=(t,kinds)=>t.tb.rows.filter(x=>kinds.includes(x.kind));
const val=(t,r,c)=>c==null?null:(t.sh.grid[r]||[])[c];
function rowKey(t,r,cols,cm){
 return cols.map(c=>{const v=val(t,r,cm?cm.get(c):c);return filled(v)?vkey(v):'';}).join('\u0001');
}
/** Ключи строк с номером повтора: «в том числе» встречается несколько раз. */
function keyed(t,rows,cols,cm){
 const seen=new Map();
 return rows.map(x=>{const k=rowKey(t,x.r,cols,cm);const n=(seen.get(k)||0)+1;seen.set(k,n);return {r:x.r,kind:x.kind,key:k+'#'+n};});
}
/** Общая часть имён файлов: «Форма1_Пермь», «Форма1_Казань» → отличающиеся слова. */
function nameTokens(names){
 const toks=names.map(n=>n.replace(/\.[^.]+$/,'').split(/[_\s.,()-]+/).filter(Boolean));
 return toks.map((t,i)=>t.filter(w=>w.length>=3&&toks.every((o,j)=>j===i||!o.includes(w))));
}

function contactColumns(sheet){
 if(normH(sheet.name)!=='для заполнения')return null;
 for(const [r,row] of sheet.grid.slice(0,60).entries()){
  if(!row)continue;
  const heads=Array.from(row,v=>normH(v||''));
  const cols=[heads.indexOf('должность'),heads.findIndex(v=>v.replace(/ /g,'')==='фио'),heads.findIndex(v=>/^(номер )?телефон(а)?$/.test(v))];
  const vin=heads.findIndex(v=>v==='вин'||v==='vin'||v==='vin номер');
  const recipient=heads.findIndex(v=>/^(грузополучатель|получатель(?: ам| автомобиля)?|контрагент|клиент|покупатель)$/.test(v));
  if(cols.filter(c=>c>=0).length>=2&&(vin>=0||recipient>=0))return {r,cols,vin,recipient};
 }
 return null;
}

const contactHeaders=['Получатель','ВИН','Должность','ФИО','Телефон'];

function collectionHeader(sheet){
 for(const [r,row] of sheet.grid.slice(0,60).entries()){
  if(!row)continue;
  const names=Array.from(row,value=>filled(value)?String(value):'');
  const keys=names.map(name=>{
   const key=normH(name);
   if(/^(получатель(?: ам| автомобиля)?|грузополучатель|контрагент|клиент)$/.test(key))return 'получатель';
   if(/^(вин|vin|vin номер|vin код)$/.test(key))return 'вин';
   if(/^(должность|должность контакта)$/.test(key))return 'должность';
   if(key.replace(/ /g,'')==='фио'||/^(фио контакта|имя контакта|контактное лицо)$/.test(key))return 'фио';
   if(/^(номер телефона|телефон(?: контакта| мобильный)?|мобильный телефон|тел)$/.test(key))return 'телефон';
   return key;
  });
  const contacts=keys.map((key,i)=>['должность','фио','телефон'].includes(key)?i:-1).filter(i=>i>=0);
  if(contacts.length&&(contacts.length>=2||keys.includes('получатель')||keys.includes('вин')))
   return {r,names,keys,contacts};
 }
 return null;
}

function collectionSheets(book){
 return book.sheets.map(sheet=>({sheet,header:collectionHeader(sheet)})).filter(x=>x.header);
}

async function collectContacts(an,opt){
 const headers=new Map(contactHeaders.map(name=>[normH(name),name]));
 const records=[],issues=[...(opt.readWarnings||[])],counts=[];
 for(const file of an.files){
  const matches=collectionSheets(file.book);
  if(!matches.length){
   issues.push({level:'warn',text:'«'+file.name+'»: не найдена таблица с колонками контактов.'});
   counts.push([file.name,'',0,0,'Шапка не распознана']);
   continue;
  }
  for(const {sheet,header} of matches){
   const columns=header.keys.slice();
   const seen=new Set();
   columns.forEach((key,c)=>{
    if(!key)return;
    let unique=key;
    for(let i=2;seen.has(unique);i++)unique=key+' ('+i+')';
    seen.add(unique);columns[c]=unique;
    if(!headers.has(unique))headers.set(unique,unique===key?header.names[c]:header.names[c]+unique.slice(key.length));
   });
   let taken=0,blank=0;
   for(let r=header.r+1;r<sheet.grid.length;r++){
    const row=sheet.grid[r];
    if(!row?.some(filled))continue;
    if(!header.contacts.some(c=>filled(row[c]))){blank++;continue;}
    const values=new Map();
    columns.forEach((key,c)=>{
     if(key&&filled(row[c]))values.set(key,key==='телефон'||key==='вин'?String(row[c]):row[c]);
    });
    records.push({values,source:[file.name,sheet.name,r+1]});
    taken++;
   }
   counts.push([file.name,sheet.name,taken,blank,taken?'':'Нет заполненных контактов']);
  }
 }
 if(!records.length)throw Error('Во всех распознанных таблицах поля контактов пусты.');
 const keys=[...headers.keys()];
 const zip=W.blankBook();
 const table=(head,data,S,widths)=>({widths,freeze:1,filter:'A1:'+colS(head.length-1)+(data.length+1),
  rows:[{cells:head.map(v=>({v,s:S.head}))},...data.map(row=>({cells:row.map(v=>({v}))}))]});
 await W.putSheet(zip,'Контакты',S=>table([...headers.values(),'Исходный файл','Исходный лист','Исходная строка'],
  records.map(record=>[...keys.map(k=>record.values.get(k)),...record.source]),S,
  [...keys.map(()=>22),32,22,18]));
 await W.putSheet(zip,'Сверка',S=>table(['Файл','Лист','Перенесено','Без контактов','Примечание'],
  counts,S,[35,22,15,17,28]));
 const bytes=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
 await validateWorkbook(bytes);
 const partial=issues.length>0;
 return {name:partial?'Контакты_частичный_свод.xlsx':'Контакты_свод.xlsx',bytes,issues,partial,rows:records.length};
}

function contactRows(sheet,header,useVin,useRecipient){
 const keys=new Map();
 const rows=[];
 for(let r=header.r+1;r<sheet.grid.length;r++){
  const cells=sheet.grid[r]||[];
  const vin=useVin?norm(cells[header.vin]):'';
  const recipient=useRecipient?norm(cells[header.recipient]):'';
  const key=vin||recipient?JSON.stringify([vin,recipient]):null;
  const row={r,cells,key};
  rows.push(row);
  if(key){
   if(!keys.has(key))keys.set(key,[]);
   keys.get(key).push(row);
  }
 }
 return {rows,keys};
}

function contactEdits(files,refIdx,base,header,issues){
 const edits=new Map();
 const conflicts=new Set();
 const origins=new Map();
 const warn=text=>issues.push({level:'warn',text});
 for(const [i,file] of files.entries()){
  if(i===refIdx)continue;
  const source=file.book.sheets.find(sh=>normH(sh.name)===normH(base.name));
  const h=source&&contactColumns(source);
  if(!h){
   warn('«'+file.name+'»: лист «'+base.name+'» отсутствует или в нём не распознаны ключ и контакты.');
   continue;
  }
  const useVin=header.vin>=0&&h.vin>=0;
  const useRecipient=header.recipient>=0&&h.recipient>=0;
  const target=contactRows(base,header,useVin,useRecipient);
  const input=contactRows(source,h,useVin,useRecipient);
  let matched=0,skipped=0;
  for(const row of input.rows){
   if(!h.cols.some(c=>filled(row.cells[c])))continue;
   const location='«'+file.name+'», «'+source.name+'», строка '+(row.r+1);
   const candidates=target.keys.get(row.key)||[];
   if(!row.key||input.keys.get(row.key).length!==1||candidates.length!==1){
    skipped++;
    warn(location+': '+(!row.key?'пустой или несовместимый ключ':!candidates.length?'строки с таким ключом нет в основе':'ключ повторяется')+'.');
    continue;
   }
   const dest=candidates[0], r=dest.r+1;
   matched++;
   const pending=edits.get(r)||new Map();
   const refs=origins.get(r)||new Map();
   header.cols.forEach((c,k)=>{
    const v=row.cells[h.cols[k]];
    if(c<0||!filled(v))return;
    const current=filled(dest.cells[c])?dest.cells[c]:pending.get(c);
    if(filled(current)&&norm(current)===norm(v))return;
    if(filled(current)||base.formulas[dest.r]?.[c]){
     conflicts.add(r);
     warn(location+': конфликт в '+colS(c)+' строки '+r+' основы'+(refs.has(c)?' с '+refs.get(c):'')+'.');
     return;
    }
    pending.set(c,String(v));
    refs.set(c,location);
   });
   if(pending.size){edits.set(r,pending);origins.set(r,refs);}
  }
  issues.push({level:'info',text:'«'+file.name+'»: строк с контактами сопоставлено '+matched+', без однозначной пары '+skipped+'.'});
 }
 for(const r of conflicts)edits.delete(r);
 if(conflicts.size)issues.push({level:'info',text:'Строк основы с конфликтами: '+conflicts.size+'. В этих строках сохранены поля основы.'});
 return edits;
}

/** Разбор: какая таблица с какой совпадает, способ объединения, колонки. */
function analyze(items,refIdx){
 refIdx=refIdx||0;
 const files=items.map(it=>({name:it.name,book:it.book,tables:tablesOf(it.book)}));
 const ref=files[refIdx];
 if(!ref||(!ref.tables.length&&!files.some(f=>collectionSheets(f.book).length)))throw Error('В первом файле не нашлось таблицы.');
 const groups=[];const notes=[];
 const contact=ref.book.kind==='xlsx'&&ref.book.sheets.find(contactColumns);
 if(contact)notes.push({level:'info',text:'Лист «'+contact.name+'»: контакты переносятся из копий той же формы. Остальные листы берутся из книги-основы. Расхождения указываются в сверке.'});
 for(const rt of ref.tables){
  if(contact)break;
  const parts=[{f:refIdx,t:rt,cm:new Map(rt.tb.cols.map(c=>[c.c,c.c]))}];
  files.forEach((f,i)=>{
   if(i===refIdx)return;
   let best=null;
   for(const ot of f.tables){const s=jacc(rt.heads,ot.heads)+(ot.key===rt.key?0.15:0);if(!best||s>best.s)best={ot,s};}
   if(!best||best.s<0.5){notes.push({level:'warn',text:'«'+f.name+'»: не нашёл таблицу как «'+rt.sh.name+'» в первом файле — файл пропущен.'});return;}
   const cm=mapCols(rt,best.ot);
   const miss=rt.tb.cols.filter(c=>!cm.has(c.c)).map(c=>c.name);
   if(miss.length)notes.push({level:'warn',text:'«'+f.name+'»: нет колонок '+miss.map(x=>'«'+x+'»').join(', ')+' — они останутся пустыми.'});
   parts.push({f:i,t:best.ot,cm});
  });
  // ключевые колонки: текст; числа, одинаковые во всех файлах (коды строк), тоже ключ
  const textCols=rt.prof.cols.filter(c=>c.type==='text'||c.type==='date').map(c=>c.c);
  const numCols=rt.prof.cols.filter(c=>c.type==='number').map(c=>c.c);
  const rows0=rowsOf(rt,['data','sub','total']);
  const k0=keyed(rt,rows0,textCols);
  const set0=new Set(k0.map(x=>x.key));
  let ov=0,cnt=0;
  for(const p of parts.slice(1)){const kk=keyed(p.t,rowsOf(p.t,['data','sub','total']),textCols,p.cm);let h=0;for(const x of kk)if(set0.has(x.key))h++;ov+=kk.length?h/kk.length:0;cnt++;}
  const overlap=cnt?ov/cnt:0;
  const auto=cnt&&overlap>=0.7?'sum':'stack';
  const keyNums=numCols.filter(c=>{
   if(/^(код|№|номер|n|no|строка|код строки)$/i.test(normH(rt.tb.cols.find(x=>x.c===c).name)))return true;
   // одинаковы во всех файлах по ключу
   const ref1=new Map(k0.map(x=>[x.key,toNum(val(rt,x.r,c))]));let same=0,tot=0;
   for(const p of parts.slice(1)){for(const x of keyed(p.t,rowsOf(p.t,['data','sub','total']),textCols,p.cm)){if(!ref1.has(x.key))continue;const a=ref1.get(x.key),b=toNum(val(p.t,x.r,p.cm.get(c)));if(a==null&&b==null)continue;tot++;if(a===b)same++;}}
   return tot>=3&&same===tot;
  });
  const meas=numCols.filter(c=>!keyNums.includes(c)).map(c=>{const col=rt.prof.cols.find(x=>x.c===c);return {c,name:col.name,how:col.formula?'formula':AVG_RE.test(col.name)?'avg':'sum'};});
  groups.push({rt,parts,mode:auto,auto,overlap,textCols,keyNums,meas,title:rt.sh.name+(rt.tb.block?' (таблица '+rt.tb.block+')':'')});
 }
 const toks=nameTokens(files.map(f=>f.name));
 return {files,refIdx,groups,notes,tokens:toks,contact,canCollect:files.some(f=>collectionSheets(f.book).length)};
}

/* ---------- сложение «в ячейки» первого файла ---------- */
function parseRowsXml(sd){
 const rows=[];const re=/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;let m;
 while((m=re.exec(sd))){const r=+/\br="(\d+)"/.exec(m[1])[1];const cells=[];const cre=/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;let c;
  while((c=cre.exec(m[2]||''))){const ref=/\br="([A-Z]+)(\d+)"/.exec(c[1]);cells.push({col:XLSX.utils.decode_col(ref[1]),attrs:c[1],inner:c[2]||'',raw:c[0]});}
  rows.push({r,attrs:m[1],cells,raw:m[0]});}
 return rows;
}
function patchedCell(ref,style,v){
 const attrs=' r="'+ref+'"'+(style?' s="'+style[1]+'"':'');
 if(v==null)return '<c'+attrs+'/>';
 if(typeof v==='string')return '<c'+attrs+' t="inlineStr"><is><t xml:space="preserve">'+esc(v)+'</t></is></c>';
 return '<c'+attrs+'><v>'+(+v.toFixed(10))+'</v></c>';
}
function patchValues(xml,edits,recalculate){
 return xml.replace(/(<sheetData\b[^>]*>)([\s\S]*?)(<\/sheetData>)/,(m,a,sd,b)=>{
  const rows=parseRowsXml(sd);
  const out=rows.map(row=>{
   const e=new Map(edits.get(row.r));
   const cells=row.cells.map(c=>{
    let x=c.raw;
    if(recalculate&&/<f\b/.test(c.inner))x=x.replace(/<v>[\s\S]*?<\/v>/,''); // формулы пересчитает Excel
    if(e&&e.has(c.col)&&!/<f\b/.test(c.inner)){const v=e.get(c.col);const st=/\bs="(\d+)"/.exec(c.attrs);x=patchedCell(colS(c.col)+row.r,st,v);e.delete(c.col);}
    return {col:c.col,x};
   });
   if(e)for(const [col,v] of e){if(v==null)continue;cells.push({col,x:patchedCell(colS(col)+row.r,null,v)});}
   cells.sort((p,q)=>p.col-q.col);
   return '<row'+row.attrs.replace(/\s*spans="[^"]*"/,'')+(cells.length?'>'+cells.map(c=>c.x).join('')+'</row>':'/>');
  });
  return a+out.join('')+b;
 });
}

/** Итог по файлу для листа «Сверка». */
function fileTotals(t,cm,meas){
 const rows=rowsOf(t,['data']);
 return meas.map(m=>{let s=0,n=0;for(const x of rows){const v=toNum(val(t,x.r,cm.get(m.c)));if(v!=null){s+=v;n++;}}return n?s:null;});
}

async function build(an,opt){
 opt=opt||{};
 if(opt.collectContacts)return collectContacts(an,opt);
 const ref=an.files[an.refIdx];
 const refTok=an.tokens[an.refIdx]||[];
 const label=i=>{const t=an.tokens[i];return t&&t.length?t.join(' '):an.files[i].name.replace(/\.[^.]+$/,'');};
 const issues=an.notes.slice();
 const plan=[];const sumEdits=new Map();
 if(an.contact){
  const header=contactColumns(an.contact);
  const edits=contactEdits(an.files,an.refIdx,an.contact,header,issues);
  if(edits.size)sumEdits.set(an.contact.name,edits);
  issues.push({level:'info',text:'«'+an.contact.name+'»: заполнено ячеек — '+[...edits.values()].reduce((n,row)=>n+row.size,0)+'.'});
 }
 const check=[];
 for(const g of an.groups){
  const {rt}=g;
  if(g.mode==='sum'){
   const rows0=keyed(rt,rowsOf(rt,['data','sub','total']),g.textCols.concat(g.keyNums));
   const byKey=g.parts.map(p=>new Map(keyed(p.t,rowsOf(p.t,['data','sub','total']),g.textCols.concat(g.keyNums),p.cm).map(x=>[x.key,x.r])));
   const ed=sumEdits.get(rt.sh.name)||new Map();sumEdits.set(rt.sh.name,ed);
   for(const x of rows0){
    for(const m of g.meas){
     if(m.how==='formula'||m.how==='keep')continue;
     if((rt.sh.formulas[x.r]||[])[m.c])continue;
     let s=0,n=0;
     g.parts.forEach((p,i)=>{const r=byKey[i].get(x.key);if(r==null)return;const v=toNum(val(p.t,r,p.cm.get(m.c)));if(v!=null){s+=v;n++;}});
     const v=m.how==='clear'?null:!n?null:m.how==='avg'?s/n:s;
     if(!ed.has(x.r+1))ed.set(x.r+1,new Map());ed.get(x.r+1).set(m.c,v);
    }
   }
   g.parts.slice(1).forEach((p,i)=>{const miss=[...byKey[i+1].keys()].filter(k=>!rows0.some(x=>x.key===k));if(miss.length)issues.push({level:'warn',text:'«'+an.files[p.f].name+'»: '+miss.length+' строк нет в форме первого файла — они не вошли в свод.'});});
   const avg=g.meas.filter(m=>m.how==='avg').map(m=>'«'+m.name+'»');
   if(avg.length)issues.push({level:'info',text:'Колонки '+avg.join(', ')+' не складываются — взято среднее по файлам. Если нужно иначе, выберите способ для колонки.'});
  }else{
   // друг под другом: строки всех файлов подряд, итог пересчитывается
   const prof=rt.prof;
   const firstData=rt.tb.rows.find(x=>x.kind==='data');
   let lastRow=rt.tb.rows[0].r;for(const x of rt.tb.rows)if(x.kind!=='total')lastRow=x.r;
   const totalR=rt.tb.rows.find(x=>x.kind==='total');
   const cols=prof.cols.map(col=>{
    if(col.formula)return {c:col.c,name:col.name,role:'formula',tpl:(rt.sh.formulas[firstData.r]||[])[col.c]||'',tplRow:firstData.r+1};
    if(col.type==='number'&&(/^(номер строки|номер по порядку|по порядку|п п|номер п п|no)$/.test(normH(col.name))||/^\s*№\s*$/.test(col.name))){let k=0;col.vals.forEach((v,j)=>{if(toNum(v)===j+1)k++;});if(prof.n>=2&&k>=0.9*prof.n)return {c:col.c,name:col.name,role:'rownum'};}
    return {c:col.c,name:col.name,role:'dim'};
   });
   const srcC=opt.sourceCol?rt.tb.c1+1:null;
   if(srcC!=null)cols.push({c:srcC,name:'Источник',role:'dim'});
   const out=[];
   g.parts.forEach(p=>{
    const rows=rowsOf(p.t,['data']);const lab=label(p.f);const start=out.length;
    for(const x of rows){const vals={};for(const col of cols){if(col.c===srcC){vals[col.c]=lab;continue;}if(col.role!=='dim')continue;const v=val(p.t,x.r,p.cm.get(col.c));vals[col.c]=v==null?null:v;}out.push({kind:'data',vals,key:''});}
    if(opt.perFile&&rows.length){const sub={kind:'sub',vals:{}};const tc=cols.find(c=>c.role==='dim'&&rt.prof.cols.find(x=>x.c===c.c&&x.type==='text'))||cols[0];sub.vals[tc.c]='Итого: '+lab;for(const col of cols){const pc=rt.prof.cols.find(x=>x.c===col.c);if(pc&&pc.type==='number'&&col.role==='dim'){let s=0;for(let k=start;k<out.length;k++)s+=toNum(out[k].vals[col.c])||0;sub.vals[col.c]=s;}}out.push(sub);}
   });
   let total=null,totalRow=null;
   if(totalR){
    const tcols={};const f=rt.sh.formulas[totalR.r]||[];const row=rt.sh.grid[totalR.r]||[];
    totalRow={kind:'total',vals:{}};
    for(const col of cols){if(f[col.c]){tcols[col.c]='formula';continue;}const v=row[col.c];if(typeof v==='number'){tcols[col.c]='sum';let s=0;for(const r of out)if(r.kind==='data')s+=toNum(r.vals[col.c])||0;totalRow.vals[col.c]=s;}else tcols[col.c]=filled(v)?'label':'blank';}
    total={row:totalR.r+1,cols:tcols};
   }
   const rc={sheet:rt.sh.name,block:rt.tb.block||0,c0:rt.tb.c0,c1:srcC!=null?srcC:rt.tb.c1,headerRow:rt.tb.headerRow+1,firstRow:rt.tb.rows[0].r+1,lastRow:lastRow+1,dataStyleRow:firstData.r+1,totalRow:totalR?totalR.r+1:null,cols,total,subtotal:null,
    extraHead:srcC!=null?[{r:rt.tb.headerRow+1,c:srcC,text:'Источник',styleCol:rt.tb.c1}]:null,styleFrom:srcC!=null?{[srcC]:rt.tb.c1}:null};
   plan.push({rc,res:{rows:out,totalRow,issues:[]}});
  }
  // сверка
  const meas=g.mode==='sum'?g.meas.filter(m=>m.how!=='formula'):rt.prof.cols.filter(c=>c.type==='number'&&!c.formula).map(c=>({c:c.c,name:c.name}));
  check.push({g,meas,rows:g.parts.map(p=>({file:an.files[p.f].name,rows:rowsOf(p.t,['data']).length,tot:fileTotals(p.t,p.cm,meas)}))});
 }
 let bytes;
 const usedNames=new Set(ref.book.sheets.map(sh=>norm(sh.name)));
 let checkName='Сверка';
 for(let i=2;usedNames.has(norm(checkName));i++)checkName='Сверка '+i;
 const partial=issues.some(i=>i.level==='warn');
 const extraSheets=opt.check===false&&!partial?[]:[{name:checkName,build:S=>checkSheet(check,an,issues,S)}];
 if(ref.book.kind==='xlsx'){
  let tpl=ref.book.bytes;
  if(sumEdits.size){
   const zip=await JSZip.loadAsync(tpl);
   const wb=await zip.file('xl/workbook.xml').async('string');const rels=await zip.file('xl/_rels/workbook.xml.rels').async('string');
   for(const [name,ed] of sumEdits){
    const m=new RegExp('<sheet\\b[^>]*?name="'+esc(name).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'"[^>]*?r:id="([^"]+)"').exec(wb);if(!m)throw Error('Не удалось найти лист «'+name+'» в выходной книге.');
    const t=new RegExp('<Relationship\\b[^>]*Id="'+m[1]+'"[^>]*>').exec(rels);const p='xl/'+/Target="([^"]+)"/.exec(t[0])[1].replace(/^\/?xl\//,'');
    let x=await zip.file(p).async('string');x=patchValues(x,ed,name!==an.contact?.name);
    zip.file(p,x);
   }
   tpl=await zip.generateAsync({type:'uint8array'});
  }
  bytes=await W.build(tpl,'xlsx',plan,{extraSheets});
 }else{
  // образец не .xlsx: сложение выводим строками
  for(const g of an.groups)if(g.mode==='sum'){
   const rt=g.rt;const rows=keyed(rt,rowsOf(rt,['data','sub','total']),g.textCols.concat(g.keyNums));const ed=sumEdits.get(rt.sh.name)||new Map();
   const cols=rt.prof.cols.map(c=>({c:c.c,name:c.name,role:'dim'}));
   plan.push({rc:{sheet:rt.sh.name,block:0,cols},res:{rows:rows.map(x=>{const vals={};for(const c of cols){const e=ed.get(x.r+1);vals[c.c]=e&&e.has(c.c)?e.get(c.c):val(rt,x.r,c.c);}return {kind:x.kind==='data'?'data':'sub',vals};}),totalRow:null}});
  }
  bytes=await W.build(null,ref.book.kind,plan,{extraSheets});
 }
 await validateWorkbook(bytes);
 const contactPlan=an.contact&&sumEdits.get(an.contact.name);
 if(contactPlan){
  const actual=XLSX.read(bytes,{type:'array',sheets:[an.contact.name]}).Sheets[an.contact.name];
  for(const [r,cols] of contactPlan)for(const [c,v] of cols){
   const ref=colS(c)+r;
   if(actual?.[ref]?.v!==v)throw Error('Ошибка сверки XLSX: не перенесена ячейка '+ref+' листа «'+an.contact.name+'».');
  }
 }
 let name=ref.name.replace(/\.(xls|csv)$/i,'.xlsx');for(const t of refTok)name=name.split(t).join('Свод');
 if(name===ref.name.replace(/\.(xls|csv)$/i,'.xlsx'))name='Свод — '+name;
 if(!/\.xlsx$/i.test(name))name+='.xlsx';
 name=name.replace(/[\\/:*?"<>|]+/g,' ');
 const rowsTotal=check.reduce((a,c)=>a+(c.g.mode==='sum'?rowsOf(c.g.rt,['data']).length:c.rows.reduce((x,y)=>x+y.rows,0)),0);
 return {name,bytes,issues,check,partial,rows:an.contact?contactRows(an.contact,contactColumns(an.contact),true,true).keys.size:rowsTotal};
}
async function validateWorkbook(bytes){
 const zip=await JSZip.loadAsync(bytes);
 const parser=new DOMParser();
 const read=async path=>{
  const file=zip.file(path);
  if(!file)throw Error('Ошибка проверки XLSX: отсутствует '+path+'.');
  const doc=parser.parseFromString(await file.async('string'),'application/xml');
  if(doc.getElementsByTagNameNS('http://www.mozilla.org/newlayout/xml/parsererror.xml','parsererror').length)
   throw Error('Ошибка проверки XLSX: повреждён XML в '+path+'. Свод недоступен для скачивания.');
  return doc;
 };
 const shared=zip.file('xl/sharedStrings.xml');
 const stringCount=shared?(await read(shared.name)).documentElement.getElementsByTagNameNS('*','si').length:0;
 for(const path of Object.keys(zip.files)){
  if(!/\.(xml|rels)$/i.test(path)||path===shared?.name)continue;
  const doc=await read(path);
  if(doc.documentElement.localName!=='worksheet')continue;
  const cells=new Set();
  for(const c of doc.getElementsByTagNameNS('*','c')){
   const ref=c.getAttribute('r');
   if(cells.has(ref))throw Error('Ошибка проверки XLSX: повтор ячейки '+ref+' в '+path+'.');
   cells.add(ref);
   if(c.getAttribute('t')!=='s')continue;
   const value=c.getElementsByTagNameNS('*','v')[0]?.textContent.trim();
   if(!/^\d+$/.test(value??'')||Number(value)>=stringCount)
    throw Error('Ошибка проверки XLSX: неверная ссылка на текст в '+path+', ячейка '+ref+'.');
  }
 }
}

function checkSheet(check,an,issues,S){
 const rows=[];const C=(v,s)=>({v,s});
 rows.push({cells:[C(issues.some(i=>i.level==='warn')?'Сверка объединения — частичный свод':'Сверка объединения',S.title)]});
 rows.push({cells:[C('Файлов: '+an.files.length+'. Основа оформления: «'+an.files[an.refIdx].name+'».',null)]});
 rows.push({cells:[]});
 let w=[34,12];
 for(const c of check){
  rows.push({cells:[C(c.g.title+' — '+(c.g.mode==='sum'?'сложено построчно':'строки друг под другом'),S.bold)]});
  rows.push({cells:[C('Файл',S.head),C('Строк',S.head)].concat(c.meas.map(m=>C(m.name,S.head)))});
  const tot=c.meas.map(()=>0),cnt=c.meas.map(()=>0);
  for(const r of c.rows){rows.push({cells:[C(r.file,null),C(r.rows,S.int)].concat(r.tot.map((v,i)=>{if(v!=null){tot[i]+=v;cnt[i]++;}return C(v,Number.isInteger(v)?S.int:S.dec);}))});}
  rows.push({cells:[C('Всего',S.bold),C(c.rows.reduce((a,r)=>a+r.rows,0),S.boldInt)].concat(tot.map((v,i)=>c.meas[i].how==='avg'?C(cnt[i]?v/cnt[i]:null,S.dec):C(v,S.boldInt)))});
  if(c.meas.some(m=>m.how==='avg'))rows.push({cells:[C('Для колонок со средним в строке «Всего» — среднее по файлам.',null)]});
  rows.push({cells:[]});
  w=w.concat(c.meas.map(()=>16));
 }
 if(issues.length){rows.push({cells:[C('Замечания',S.bold)]});for(const i of issues)rows.push({cells:[C(i.text,null)]});}
 return {rows,widths:w.slice(0,30)};
}

/* ---------- интерфейс ---------- */
// Каждый результат относится только к текущей конфигурации, включая изменения при расчёте.
function resultGuard(){let revision=0;return {invalidate:()=>++revision,current:()=>revision,accept:token=>token===revision};}
function uniqueInputName(name,names){
 const used=new Set(names.map(s=>s.toLocaleLowerCase('ru')));
 if(!used.has(name.toLocaleLowerCase('ru')))return name;
 const dot=name.lastIndexOf('.'),stem=dot>0?name.slice(0,dot):name,ext=dot>0?name.slice(dot):'';
 let i=2,candidate;
 do{candidate=stem+' ('+(i++)+')'+ext;}while(used.has(candidate.toLocaleLowerCase('ru')));
 return candidate;
}
function ui(){
 const $=id=>document.getElementById(id);
 if(!$('mgView'))return;
 let items=[],an=null,res=null,refIdx=0,collectContactsMode=true,running=false,reading=0,uploadSeq=0;
 let readQueue=Promise.resolve();
 const guard=resultGuard();
 const updateRun=()=>{const busy=running||reading>0;$('mgRun').disabled=!an||busy;$('mgReset').hidden=!items.length&&!readWarnings.size&& !reading;$('mgReset').disabled=busy;};
 const invalidate=(notice=true)=>{const had=!!res||running;guard.invalidate();res=null;$('mgResult').hidden=true;if(notice&&had)$('mgStatus').textContent='Настройки изменились. Нажмите «Объединить» ещё раз.';};
 const readWarnings=new Map();
 const appendBook=(original,book,sourceLabel)=>{const name=uniqueInputName(original,items.map(x=>x.name));items.push({name,book,original,sourceLabel});};
 const view=$('obrazecView');
 const setMode=m=>{view.classList.toggle('mg-mode',m==='merge');$('segObrazec').setAttribute('aria-pressed',m!=='merge');$('segMerge').setAttribute('aria-pressed',m==='merge');};
 $('segObrazec').onclick=()=>setMode('obrazec');$('segMerge').onclick=()=>setMode('merge');
 async function add(list){
  if(!list.length)return;
  reading++;invalidate(false);updateRun();
  $('mgStatus').textContent='Читаю файлы…';
  // Preserve input order, including the first (formatting-base) file, across rapid uploads.
  const readBatch=async()=>{
  for(const f of list){
   const upload=++uploadSeq;
   let issue=0;
   const warn=(label,message)=>readWarnings.set(upload+':'+(++issue),{level:'warn',text:'«'+label+'» (загрузка №'+upload+'): '+message});
   try{
    if(/\.zip$/i.test(f.name)){
     const z=await JSZip.loadAsync(await f.arrayBuffer());
     let eligible=0;
     for(const e of Object.values(z.files)){
      if(e.dir||!/\.(xlsx|xlsm|xls|csv)$/i.test(e.name)||/(^|\/)(~\$|__MACOSX)/.test(e.name))continue;
      eligible++;
      const n=e.name.split('/').pop(),label=f.name+' / '+e.name;
      try{appendBook(n,R.readBook(n,await e.async('arraybuffer')),label);}
      catch(err){warn(label,err.message||String(err));}
     }
     if(!eligible)warn(f.name,'В архиве нет подходящих файлов Excel или CSV.');
    }
    else{appendBook(f.name,R.readBook(f.name,await f.arrayBuffer()),f.name);}
   }catch(e){warn(f.name,e.message||String(e));}
   await new Promise(r=>setTimeout(r));
  }
  };
  const pending=readQueue.then(readBatch);
  readQueue=pending.catch(()=>{});
  try{await pending;}finally{
   reading--;
   if(!reading){refIdx=Math.min(refIdx,Math.max(0,items.length-1));reanalyze();}
   else updateRun();
  }
 }
 function reanalyze(){
  invalidate(false);
  if(items.length<2){an=null;render();$('mgStatus').textContent=[items.length?'Добавьте ещё файлы той же формы.':'',...[...readWarnings.values()].map(i=>i.text)].filter(Boolean).join('\n');return;}
  try{an=analyze(items,refIdx);$('mgStatus').textContent='';}catch(e){an=null;$('mgStatus').textContent=e.message||String(e);}
  render();
 }
 function render(){
  const ul=$('mgList');ul.replaceChildren();
  items.forEach((it,i)=>{
   const li=document.createElement('li');li.className=i===refIdx?'role-sample':'role-both';
   const d=document.createElement('div');const b=document.createElement('b');b.textContent=it.name;const sm=document.createElement('small');
   const g=an&&an.groups[0];const part=g&&g.parts.find(p=>p.f===i);
   sm.textContent=(i===refIdx?'основа оформления · ':'')+(part?'строк: '+rowsOf(part.t,['data']).length:an?.contact?'· проверка по ключу при сборке':an?'не подходит к форме':'');
   d.append(b,sm);
   if(it.sourceLabel&&it.sourceLabel!==it.name){const detail=document.createElement('small');detail.textContent=(it.original!==it.name?'Имя совпало с другим файлом — оба сохранены. ':'')+it.sourceLabel;d.append(detail);}
   const r=document.createElement('div');r.style.cssText='display:flex;gap:6px';
   if(i!==refIdx){const m=document.createElement('button');m.type='button';m.className='mini secondary';m.textContent='Сделать основой';m.onclick=()=>{refIdx=i;reanalyze();};r.append(m);}
   const x=document.createElement('button');x.type='button';x.className='mini secondary';x.textContent='✕';x.setAttribute('aria-label','Убрать файл');x.onclick=()=>{items.splice(i,1);if(refIdx>=items.length)refIdx=0;else if(i<refIdx)refIdx--;reanalyze();};r.append(x);
   li.append(d,r);ul.append(li);
  });
  const box=$('mgGroups');box.replaceChildren();
  $('mgOptions').hidden=!an;updateRun();
  if(!an)return;
  if(an.canCollect){
   const mode=document.createElement('select');
   mode.setAttribute('aria-label','Способ сборки контактов');
   mode.add(new Option('Собрать заполненные контакты в список','collect'));
   mode.add(new Option('Использовать форму книги-основы','base'));
   mode.value=collectContactsMode?'collect':'base';
   mode.onchange=()=>{collectContactsMode=mode.value==='collect';invalidate();render();};
   box.append(mode);
  }
  const collecting=an.canCollect&&collectContactsMode;
  for(const g of collecting?[]:an.groups){
   const p=document.createElement('div');p.style.marginTop='10px';
   const h=document.createElement('b');h.textContent=g.title;p.append(h);
   const sel=document.createElement('select');sel.setAttribute('aria-label','Способ объединения для '+g.title);
   sel.add(new Option('Сложить: одинаковые строки суммируются'+(g.auto==='sum'?' (подходит)':''),'sum'));
   sel.add(new Option('Друг под другом: строки всех файлов подряд'+(g.auto==='stack'?' (подходит)':''),'stack'));
   sel.value=g.mode;sel.onchange=()=>{g.mode=sel.value;invalidate();render();};p.append(sel);
   const t=document.createElement('p');t.className='tip';
   t.textContent=g.mode==='sum'?'Строки совпадают с первым файлом на '+Math.round(g.overlap*100)+'%. Числа складываются в ячейки формы, формулы пересчитаются при открытии.':'Строки из всех файлов идут подряд, итог пересчитывается.';
   p.append(t);
   if(g.mode==='sum')for(const m of g.meas){
    if(m.how==='formula')continue;
    const row=document.createElement('div');row.className='rcol';const nb=document.createElement('span');nb.textContent=m.name;
    const s2=document.createElement('select');s2.setAttribute('aria-label','Как объединять «'+m.name+'»');
    [['sum','сложить'],['avg','среднее по файлам'],['keep','как в первом файле'],['clear','оставить пустым']].forEach(([v,l])=>s2.add(new Option(l,v)));
    s2.value=m.how;s2.onchange=()=>{m.how=s2.value;invalidate();};row.append(nb,s2);p.append(row);
   }
   box.append(p);
  }
  const stack=!collecting&&an.groups.some(g=>g.mode==='stack');
  $('mgSrcBox').hidden=!stack;$('mgPerBox').hidden=!stack;
  const notes=(collecting?[]:an.notes).concat([...readWarnings.values()]);
  $('mgNotes').textContent=notes.map(x=>(x.level==='warn'?'⚠️ ':'')+x.text).join('\n');
 }
 ['mgSrc','mgPer','mgCheck'].forEach(id=>$(id).addEventListener('change',()=>invalidate()));
 $('mgReset').onclick=()=>{
  if(running||reading||(!items.length&&!readWarnings.size))return;
  if(!window.confirm('Начать новый свод? Список файлов и замечания будут очищены. Исходные файлы не изменятся.'))return;
  items=[];readWarnings.clear();refIdx=0;uploadSeq=0;collectContactsMode=true;reanalyze();
 };
 $('mgFiles').onchange=()=>{const fs=[...$('mgFiles').files];$('mgFiles').value='';add(fs);};
 const drop=$('mgDrop');
 ['dragenter','dragover'].forEach(e=>drop.addEventListener(e,ev=>{ev.preventDefault();drop.classList.add('over');}));
 ['dragleave','drop'].forEach(e=>drop.addEventListener(e,ev=>{ev.preventDefault();drop.classList.remove('over');}));
 drop.addEventListener('drop',ev=>add([...ev.dataTransfer.files]));
 $('mgRun').onclick=async()=>{
  if(!an||running||reading)return;invalidate(false);running=true;updateRun();const token=guard.current();$('mgStatus').textContent='Объединяю…';
  await new Promise(r=>setTimeout(r,20));
  try{
   if(!guard.accept(token))return;
   const built=await build({...an,notes:an.notes.concat([...readWarnings.values()])},{collectContacts:an.canCollect&&collectContactsMode,readWarnings:[...readWarnings.values()],sourceCol:$('mgSrc').checked,perFile:$('mgPer').checked,check:$('mgCheck').checked});
   if(!guard.accept(token))return;
   res=built;$('mgResult').hidden=false;$('mgStatus').textContent='';
   $('mgSum').textContent=(res.partial?'Частичный свод: «':'Свод проверен: «')+res.name+'». Файлов: '+an.files.length+', строк: '+res.rows+'.'+(res.issues.length?'\n'+res.issues.map(i=>'• '+i.text).join('\n'):'');
   $('mgSave').textContent=(res.partial?'Скачать частичный свод «':'Скачать «')+res.name+'»';
   $('mgResult').scrollIntoView({behavior:'smooth',block:'nearest'});
  }catch(e){if(guard.accept(token)){$('mgStatus').textContent=e.message||String(e);console.error(e);}}
  finally{running=false;updateRun();}
 };
 $('mgSave').onclick=()=>{if(res)saveFile(res.name,res.bytes,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');};
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ui);else ui();
window.ObrazecMerge={analyze,build};
})();
