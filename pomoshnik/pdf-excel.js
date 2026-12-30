/* PDF -> XLSX. Local text-layer extraction; no network or OCR. */
(function(root){
'use strict';
const med=a=>{const b=a.slice().sort((x,y)=>x-y);return b.length? (b[(b.length-1)>>1]+b[b.length>>1])/2:0;};
const finite=n=>Number.isFinite(n);
function layout(items, viewport, transform){
  const w=viewport.width, h=viewport.height;if(!(w>0&&h>0))throw Error('Некорректный размер страницы');
  const tokens=[];let rotated=0;
  for(const it of items){
    if(typeof it.str!=='string'||!it.str.trim())continue;
    const m=transform(viewport.transform,it.transform);
    const size=Math.max(1,Math.hypot(m[2],m[3])||Math.hypot(m[0],m[1])||10);
    if(!finite(m[4])||!finite(m[5])||!finite(it.width))throw Error('Некорректные координаты текста');
    if(Math.abs(m[1])>Math.abs(m[0])*0.25||m[0]<0)rotated++;
    tokens.push({s:it.str,x:m[4],y:m[5],w:Math.max(0,it.width*viewport.scale),h:size,low:Number.isFinite(it.conf)&&it.conf<75});
  }
  if(tokens.length>40000)throw Error('На странице слишком много фрагментов текста');
  tokens.sort((a,b)=>a.y-b.y||a.x-b.x);
  let rows=[];
  for(const t of tokens){
    let r=rows[rows.length-1];const eps=Math.min(4,Math.max(1.5,t.h*.35));
    if(!r||Math.abs(r.y-t.y)>eps){r={y:t.y,tokens:[]};rows.push(r);}
    r.tokens.push(t);
  }
  for(const r of rows){
    r.tokens.sort((a,b)=>a.x-b.x);
    r.parts=[];
    for(const t of r.tokens){
      const p=r.parts[r.parts.length-1], gap=p?t.x-p.end:Infinity;
      // Join normal word spacing; preserve genuine larger gaps as possible column separation.
      if(p&&gap<=Math.max(2,Math.min(p.h,t.h)*.65)){
        p.s+=(gap>Math.min(p.h,t.h)*.12&&!/\s$/.test(p.s)&&!/^\s/.test(t.s)?' ':'')+t.s;
        p.end=Math.max(p.end,t.x+t.w);p.low=p.low||t.low;
      } else r.parts.push({s:t.s,x:t.x,end:t.x+t.w,h:t.h,low:t.low});
    }
  }
  const counts=new Map();for(const r of rows){let n=r.parts.length;if(n>=2&&n<=40)counts.set(n,(counts.get(n)||0)+1);}
  const best=[...counts].sort((a,b)=>b[1]-a[1]||b[0]-a[0])[0];
  const cuts=[];
  if(best){const candidates=rows.filter(r=>r.parts.length===best[0]);for(let i=0;i<best[0]-1;i++){
      const c=med(candidates.map(r=>(r.parts[i].end+r.parts[i+1].x)/2))/w*100;
      if(c>0&&c<100&&(!cuts.length||c-cuts[cuts.length-1]>.1))cuts.push(Number(c.toFixed(2)));
    }}
  return {width:w,height:h,rows,cuts,rotated,tokenCount:tokens.length};
}
function parseCuts(value){
  const raw=String(value).trim();
  if(!raw)return [];
  const parts=raw.split(/[;\s]+/).filter(Boolean);
  if(parts.length>39)throw Error('Не более 39 границ');
  const result=parts.map(v=>{if(!/^\d+(?:[.,]\d+)?$/.test(v))throw Error('Введите границы числами от 0 до 100 через точку с запятой');return Number(v.replace(',','.'));});
  if(result.some((v,i)=>!finite(v)||v<=0||v>=100||(i&&v<=result[i-1])))throw Error('Границы должны возрастать и быть строго между 0 и 100');
  return result;
}
function grid(page,cuts=page.cuts){
  let collisions=0, crossing=0;const lowCells=[];
  const data=page.rows.map(r=>{
    const cells=Array(cuts.length+1).fill(''),low=Array(cuts.length+1).fill(false);
    for(const p of r.parts){
      let i=0;while(i<cuts.length&&p.x>=cuts[i]*page.width/100)i++;
      if(i<cuts.length&&p.end>cuts[i]*page.width/100+1)crossing++;
      if(cells[i]){collisions++;cells[i]+=' ';}cells[i]+=p.s;low[i]=low[i]||!!p.low;
    }
    lowCells.push(low);return cells;
  });
  return {data,collisions,crossing,lowCells};
}
function clean(s){s=String(s??'');if(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/.test(s)||/[\uD800-\uDFFF]/u.test(s))throw Error('Ячейка содержит недопустимый символ; исправьте её в предпросмотре');if(s.length>32767)throw Error('Ячейка длиннее 32767 символов');return s;}
function xml(s){return clean(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/\r/g,'&#13;');}
function excelString(s){return xml(String(s).replace(/_x[0-9a-fA-F]{4}_/g,m=>'_x005F_'+m.slice(1)));}
function col(n){let r='';do{r=String.fromCharCode(65+n%26)+r;n=Math.floor(n/26)-1;}while(n>=0);return r;}
function numeric(s){
  // Never coerce identifiers, leading zeros, scientific notation, dates or >15 digits.
  if(!/^-?(0|[1-9]\d*)(?:[.,]\d+)?$/.test(s))return null;
  if(s.replace(/[^0-9]/g,'').length>15)return null;
  const n=Number(s.replace(',','.'));return finite(n)?String(n):null;
}
function sheetXML(rows,numbers){
  const cells=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{
    const s=clean(v), ref=col(j)+(i+1), n=numbers?numeric(s):null;
    if(s==='')return '';
    // inlineStr cannot execute formulas such as = or +, nor hyperlink strings.
    return n!==null?'<c r="'+ref+'" t="n"><v>'+n+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+excelString(s)+'</t></is></c>';
  }).join('')+'</row>').join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+cells+'</sheetData></worksheet>';
}
async function workbook(Zip,pages,numbers){
  const zip=new Zip(), prefix='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',ns='http://schemas.openxmlformats.org';
  const sheets=[{name:'Проверка',data:[['Страница','Строки','Столбцы','Примечание'],...pages.map((p,i)=>[String(i+1),String(p.data.length),String(p.cuts.length+1),p.ocr?(p.data.length?'OCR; слов '+p.total+', низкая уверенность '+p.low+'; обязательно сверить.':'OCR выполнено; текст не распознан.'):(p.data.length?(p.rotated?'Есть повернутый текст. ':'')+(p.imageCheck==='raster'?'Только текстовый слой; обнаружено изображение, OCR не выполнялся. Возможен пропуск данных; сверьте с PDF.':p.imageCheck==='unknown'?'Только текстовый слой; наличие изображений не проверено. Возможен пропуск данных; сверьте с PDF.':'Только текстовый слой; сверьте с PDF.'):'Нет извлекаемого текста; OCR не выполнен.')])]},...pages.map((p,i)=>({name:'Стр '+(i+1),data:p.data}))];
  zip.file('[Content_Types].xml',prefix+'<Types xmlns="'+ns+'/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>');
  zip.file('_rels/.rels',prefix+'<Relationships xmlns="'+ns+'/package/2006/relationships"><Relationship Id="rId1" Type="'+ns+'/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file('xl/workbook.xml',prefix+'<workbook xmlns="'+ns+'/spreadsheetml/2006/main" xmlns:r="'+ns+'/officeDocument/2006/relationships"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>');
  zip.file('xl/_rels/workbook.xml.rels',prefix+'<Relationships xmlns="'+ns+'/package/2006/relationships">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+ns+'/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>');
  sheets.forEach((s,i)=>zip.file('xl/worksheets/sheet'+(i+1)+'.xml',sheetXML(s.data,i>0&&numbers)));
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}
const core={layout,parseCuts,grid,numeric,col,sheetXML,workbook};
if(typeof module==='object'&&module.exports)module.exports=core;else root.PomPdfExcel=core;
})(typeof globalThis==='object'?globalThis:this);
