const meetingModels = [8,12,18,33,45];
const direction = s => {
 const k=norm(s);
 if (/дилер|ссс/.test(k)) return 0;
 if (/ключев|корпоратив|ккк/.test(k)) return 1;
 if (/регион|^га\s*-\s*тп$/.test(k)) return 2;
 return -1;
};
const modelNumber = s => {
 const m=norm(s).match(/^(?:валдай\s*)?(8|12|18|33|45)(?:\s*(?:про|pro))?$/);
 return m ? Number(m[1]) : 0;
};
const sum = a => a.reduce((total,value)=>total+value,0);
function meetingLayout(sheet,month){
 const mergeEnds=new Map(children(child(sheet.root,'mergeCells'),'mergeCell').map(cell=>{
  const [start,end]=cell.attributes.ref.split(':');
  return [start,Number((end||start).match(/\d+$/)[0])];
 }));
 let dir,model,header;
 for(const row of sheet.rows){
  for(const c of row.cells.keys()){
   const label=norm(row.get(c));
   if(!isDir(label)&&label!=='модель')continue;
   const heading={c,top:row.n,bottom:mergeEnds.get(letters(c)+row.n)??row.n};
   if(label==='модель')model=heading;
   else dir=heading;
  }
  if(dir?.bottom>=row.n&&model?.bottom>=row.n){header=row;break;}
 }
 const where='На листе «'+sheet.name+'» ';
 if(!header){
  const missing=[!dir&&'«Направление»',!model&&'«Модель»'].filter(Boolean);
  if(missing.length)throw Error(where+'не '+(missing.length===1?'найден заголовок ':'найдены заголовки ')+missing.join(' и ')+'.');
  throw Error(where+'заголовки «Направление» и «Модель» должны находиться в одной строке шапки.');
 }

 // Читаем только шапку первого блока направлений, до первой строки данных.
 // В XLSX значение объединения хранится в левой верхней ячейке. Номер её
 // столбца учитывает скрытые столбцы, квартальные и промежуточные итоги.
 const top=Math.min(dir.top,model.top);
 const dataStart=sheet.rows.find(r=>r.n>header.n&&(norm(r.get(dir.c))||norm(r.get(model.c))))?.n??Infinity;
 const band=sheet.rows.filter(r=>r.n>=top&&r.n<dataStart);
 const previous=sheet.rows.find(r=>r.n===top-1);
 if(previous&&!band.some(r=>[...r.cells.keys()].some(c=>months.includes(norm(r.get(c))))))band.unshift(previous);
 const wanted=months.slice(0,month), found=new Map();
 const ytdPattern=new RegExp('^(?:(?:итого|факт|план) +)*'+month+' *(?:мес\\.?|месяцев)$');
 for(const r of band){
  for(const c of r.cells.keys()){
   const label=norm(r.get(c));
   const isYtd=ytdPattern.test(label);
   if(!isYtd&&!wanted.includes(label))continue;
   const key=isYtd?'ytd':label;
   if(found.has(key)&&found.get(key)!==c)
    throw Error(where+'неоднозначный заголовок «'+label+'» в столбцах '+letters(found.get(key))+' и '+letters(c)+'.');
   found.set(key,c);
  }
 }
 const missing=wanted.filter(m=>!found.has(m));
 if(missing.length)throw Error(where+'в шапке таблицы отсутствуют месяцы ('+missing.join(', ')+').');
 return {dirCol:dir.c,modelCol:model.c,top,dataStart,cols:wanted.map(m=>found.get(m)),cumulativeCol:found.get('ytd')};
}
async function readMeeting(data,month,year) {
 const book=await workbook(data);
 const output=[];
 for(const name of ['планы','отгрузки']){
  const meta=book.sheets.find(s=>norm(s.name)===name);
  if(!meta) throw Error('В книге нужен лист «'+cap(name)+'».');
  const sheet=await book.sheet(meta);
  const {dirCol,modelCol,top,dataStart,cols,cumulativeCol}=meetingLayout(sheet,month);
  const sourceYear=sheet.rows.filter(r=>r.n<top).map(r=>r.get(dirCol)+' '+r.get(1)).join(' ').match(/\b20\d{2}\b/);
  if(sourceYear&&+sourceYear[0]!==year)throw Error('Год на листе «'+meta.name+'» отличается от выбранного.');
  const monthly=Array.from({length:3},()=>meetingModels.map(()=>0));
  const cumulative=Array.from({length:3},()=>meetingModels.map(()=>0));
  const groupCumulative=Array.from({length:3},()=>[null,null]);
  const present=new Set(), selected=cols.at(-1);
  let d=-1, hasMonth=false;
  function read(r,c){
   const v=r.get(c).trim(), cell=r.cells.get(c);
   if(!v){
    if(child(cell,'f'))throw Error('Пересчитайте и сохраните книгу в Excel: '+meta.name+'!'+letters(c)+r.n+'.');
    return null;
   }
   if(!Number.isInteger(number(v)))throw Error('Ожидалось целое число: '+meta.name+'!'+letters(c)+r.n+'.');
   return number(v);
  }
  for(const r of sheet.rows.filter(r=>r.n>=dataStart)){
   const label=norm(r.get(dirCol)), desc=norm(r.get(modelCol));
   if(desc==='наз'||desc==='нга'||label==='наз'||label==='нга'||isDir(label)||desc==='всего')break;
   if(label){
    d=direction(label);
    if(d<0)throw Error('Неизвестное направление в '+meta.name+'!'+letters(dirCol)+r.n+' («'+r.get(dirCol)+'»).');
   }
   if(d<0||!desc)continue;
   if(cumulativeCol&&/^итого.*(?:наз|нга)$/.test(desc)){
    groupCumulative[d][desc.endsWith('нга')?1:0]=read(r,cumulativeCol);
   }
   if(/^итого/.test(desc))continue;
   const i=meetingModels.indexOf(modelNumber(desc));
   if(i<0)throw Error('Неизвестная модель в '+meta.name+'!'+letters(modelCol)+r.n+' («'+r.get(modelCol)+'»).');
   const key=d+'|'+desc.replace(/валдай|\s/g,'').replace('pro','про');
   if(present.has(key))throw Error('Модель повторяется в одном направлении в '+meta.name+'!'+letters(modelCol)+r.n+' («'+r.get(modelCol)+'»).');
   present.add(key);
   const current=read(r,selected);
   hasMonth ||= current!==null;
   monthly[d][i]+=current??0;
   cumulative[d][i]+=sum(cols.map(c=>read(r,c)??0));
  }
  if(new Set([...present].map(k=>k.split('|')[0])).size!==3||!hasMonth)
   throw Error('На листе «'+meta.name+'» нет полного набора направлений или месяц ещё не заполнен.');
  output.push({monthly,ytd:cumulative.map((row,i)=>[
   groupCumulative[i][0]??sum(row.slice(0,2)),groupCumulative[i][1]??sum(row.slice(2))
  ])});
 }
 return output;
}

/* Цвета темы книги: в ячейках они заданы ссылкой на тему, а не кодом. */
function themeColors(doc){
 const out=[];
 const cs=doc?child(child(children(doc)[0],'themeElements'),'clrScheme'):null;
 if(cs)for(const k of ['dk1','lt1','dk2','lt2','accent1','accent2','accent3','accent4','accent5','accent6','hlink','folHlink']){
  const e=child(cs,k), c=e?children(e)[0]:null, v=c&&c.attributes?(c.attributes.lastClr||c.attributes.val):'';
  out.push(v?'#'+String(v).slice(-6).toUpperCase():'');
 }
 /* Excel нумерует тему как lt1, dk1, lt2, dk2, accent1… */
 return [out[1],out[0],out[3],out[2],out[4],out[5],out[6],out[7],out[8],out[9],out[10],out[11]];
}
/* Оформление встроенной таблицы берём из самого шаблона: заливки, шрифты, рамки,
   форматы чисел, ширины столбцов, высоты строк и объединения. Тогда вид презентации
   совпадает с исходной при любом шаблоне, а не только с октябрьским. */
function tableLook(stylesDoc,sheetDoc,themeDoc){
 const root=children(stylesDoc)[0],theme=themeColors(themeDoc);
 const colorOf=node=>{const a=node?node.attributes:null;if(!a)return'';
  if(a.rgb)return '#'+String(a.rgb).slice(-6).toUpperCase();
  if(a.theme!=null)return theme[+a.theme]||'';
  return''};
 const fonts=children(child(root,'fonts'),'font').map(f=>({size:Number(((child(f,'sz')||{}).attributes||{}).val)||11,
  bold:!!child(f,'b'),color:colorOf(child(f,'color')),name:((child(f,'name')||{}).attributes||{}).val||'Arial'}));
 const fills=children(child(root,'fills'),'fill').map(f=>{const p=child(f,'patternFill');
  if(!p||((p.attributes||{}).patternType)!=='solid')return'';
  return colorOf(child(p,'fgColor'))});
 const borders=children(child(root,'borders'),'border').map(b=>{
  const s=child(b,'left')||child(b,'right')||child(b,'top')||child(b,'bottom');
  return{style:((s||{}).attributes||{}).style||'',color:colorOf(child(s,'color'))}});
 const numFmts={};
 for(const nf of children(child(root,'numFmts'),'numFmt'))numFmts[nf.attributes.numFmtId]=nf.attributes.formatCode;
 const xfs=children(child(root,'cellXfs'),'xf').map(x=>({font:Number(x.attributes.fontId)||0,
  fill:x.attributes.fillId!=null?Number(x.attributes.fillId):-1,border:Number(x.attributes.borderId)||0,
  fmt:String(x.attributes.numFmtId||0),align:Object.assign({},(child(x,'alignment')||{}).attributes)}));
 const ws=children(sheetDoc)[0],cols={},rows={},style={};
 for(const c of children(child(ws,'cols'),'col')){const a=c.attributes;
  for(let i=Number(a.min);i<=Number(a.max);i++)cols[i]=Number(a.width)||8.43}
 for(const r of children(child(ws,'sheetData'),'row')){
  rows[Number(r.attributes.r)]={ht:Number(r.attributes.ht)||0};
  for(const c of children(r,'c'))style[c.attributes.r]=Number(c.attributes.s)||0;
 }
 const merges=children(child(ws,'mergeCells'),'mergeCell').map(m=>m.attributes.ref);
 return{fonts,fills,borders,numFmts,xfs,cols,rows,style,merges};
}
const embedding = i=>'ppt/embeddings/Microsoft_Excel_Worksheet'+(i||'')+'.xlsx';
async function updateMeeting(data,source,month,year,preview) {
 const pack=await Zip.loadAsync(data);
 const [plan,fact]=source??[];
 const grids=[],looks=[];
 for(let i=0;i<3;i++){
  const path=embedding(i), original=pack.file(path);
  if(!original)throw Error('Выберите согласованный двухслайдовый шаблон к оперативному совещанию.');
  const book=await workbook(await original.async('uint8array'));
  const sheet=await book.sheet(book.sheets[0]);
  if(sheet.rows.length!==[9,26,6][i])throw Error('Структура встроенных таблиц отличается от шаблона.');
  {
   const styleFile=book.zip.file('xl/styles.xml'), themeFile=book.zip.file('xl/theme/theme1.xml');
   const sheetXml=await book.zip.file(sheet.path).async('string');
   looks.push(tableLook(XML.xml2js(styleFile?await styleFile.async('string'):'<styleSheet/>'),XML.xml2js(sheetXml),
    themeFile?XML.xml2js(await themeFile.async('string')):null));
  }
  const width=i===2?13:6;
  const values=sheet.rows.map(r=>Array.from({length:width},(_,j)=>r.get(j+1)));
  function put(r,c,v){
   const row=sheet.rows[r-1];
   let cell=row.cells.get(c);
   if(!cell){
    cell=elem('c',{r:letters(c)+r});
    row.e.elements.push(cell);
    row.cells.set(c,cell);
   }
   cell.elements=(cell.elements??[]).filter(x=>!['v','is'].includes(x.name));
   if(typeof v==='number')delete cell.attributes.t;
   else cell.attributes.t='str';
   cell.elements.push(elem('v',{},[tx(v)]));
   values[r-1][c-1]=String(v);
  }
  if(source){
   const p=plan.monthly, f=fact.monthly;
   const offsets=[2,3,5,6,7];
   if(i===0)offsets.forEach((r,j)=>{put(r,3,sum(p.map(a=>a[j])));put(r,4,sum(f.map(a=>a[j])));});
   if(i===1)p.forEach((row,d)=>offsets.forEach((r,j)=>{put(r+d*8,3,row[j]);put(r+d*8,4,f[d][j]);}));
   if(i===2)plan.ytd.forEach((row,d)=>row.forEach((v,g)=>{put(d+3,2+g*4,v);put(d+3,3+g*4,fact.ytd[d][g]);}));
   // Excel stores a shared formula only in its first cell. Followers have
   // the same si and relative references, but their cached values are old.
   const sharedFormulas=new Map();
   for(const row of sheet.rows){
    for(const [c,cell] of row.cells){
     const f=child(cell,'f');
     if(f?.attributes?.t==='shared'&&content(f))
      sharedFormulas.set(f.attributes.si,{r:row.n,c,formula:content(f)});
    }
   }
   function calculate(ref,stack=new Set()){
    if(stack.has(ref))throw Error('Цикл в формулах шаблона.');
    const r=Number(ref.match(/\d+/)[0]), c=col(ref);
    const formulaNode=child(sheet.rows[r-1].cells.get(c),'f');
    let formula=content(formulaNode);
    if(!formula&&formulaNode?.attributes?.t==='shared'){
     const origin=sharedFormulas.get(formulaNode.attributes.si);
     if(!origin)throw Error('В шаблоне отсутствует общая формула для '+ref+'.');
     formula=origin.formula.replace(/\b([A-Z]+)(\d+)\b/g,(_,column,row)=>
      letters(col(column)+c-origin.c)+(Number(row)+r-origin.r));
    }
    if(!formula)return Number(values[r-1][c-1]||0);
    const next=new Set([...stack,ref]);
    const val=k=>calculate(k,next);
    let m;
    if((m=formula.match(/^SUM\((.*)\)$/i))){
     return sum(m[1].split(',').flatMap(part=>{
      const [a,b]=part.split(':');
      if(!b)return [val(a)];
      const first=+a.match(/\d+/)[0], last=+b.match(/\d+/)[0];
      return Array.from({length:last-first+1},(_,n)=>val(letters(col(a))+(first+n)));
     }));
    }
    if((m=formula.match(/^([A-Z]+\d+)-([A-Z]+\d+)$/)))return val(m[1])-val(m[2]);
    if((m=formula.match(/^IF\(([A-Z]+\d+)=0,"[^"]*",([A-Z]+\d+)\/([A-Z]+\d+)\)$/i)))return val(m[1])===0?'—':val(m[2])/val(m[3]);
    throw Error('В шаблоне найдена неподдерживаемая формула '+formula+'.');
   }
   for(const r of sheet.rows){
    const ratios=i===2?[4,8,12]:[5];
    for(const c of ratios){
     const start=i===2?3:2;
     if(r.n<start)continue;
     const cell=r.cells.get(c);
     if(!child(cell,'f')&&i!==2) {
      put(r.n,c,'—');
      const newCell=r.cells.get(c);
      newCell.elements.unshift(elem('f',{},[tx('IF(C'+r.n+'=0,"—",D'+r.n+'/C'+r.n+')')]));
      r.e.elements.sort((a,b)=>col(a.attributes.r)-col(b.attributes.r));
     }
    }
    for(const [c,cell] of r.cells) if(child(cell,'f'))put(r.n,c,calculate(letters(c)+r.n));
   }
   book.zip.file(sheet.path,XML.js2xml(sheet.doc),{createFolders:false});
   pack.file(path,await book.zip.generateAsync({type:'uint8array',compression:'DEFLATE'}),{createFolders:false});
  }
  grids.push(values);
 }
 const totals=[...grids[0].at(-1).slice(2,4),...grids[2].at(-1).slice(9,11)].map(Number);
 if(!source)return {totals,bytes:data};
 // Обновляем встроенные Excel-таблицы вместо генерации PNG-превью
 for(let i=0;i<3;i++){
  const path=embedding(i);
  const book=await workbook(await pack.file(path).async('uint8array'));
  const sheet=await book.sheet(book.sheets[0]);
  
  // Применяем форматирование согласно требованиям
  const width=i===2?13:6;
  const values=grids[i];
  
  function put(r,c,v){
   const row=sheet.rows[r-1];
   let cell=row.cells.get(c);
   if(!cell){
    cell=elem('c',{r:letters(c)+r});
    row.e.elements.push(cell);
    row.cells.set(c,cell);
   }
   cell.elements=(cell.elements??[]).filter(x=>!['v','is'].includes(x.name));
   if(typeof v==='number')delete cell.attributes.t;
   else cell.attributes.t='str';
   cell.elements.push(elem('v',{},[tx(v)]));
   values[r-1][c-1]=String(v);
  }
  
  // Применяем структуру и форматирование таблиц
  if(i===0){ // Слайд 1, левая таблица
   put(1,1,'Продукт'); put(1,2,'');
   put(2,1,'НАЗ'); put(3,1,''); put(4,1,'');
   put(5,1,'НГА'); put(6,1,''); put(7,1,''); put(8,1,'');
   put(9,1,'ВСЕГО'); put(9,2,'');
   put(2,2,'Валдай 8'); put(3,2,'Валдай 12'); put(4,2,'Итого НАЗ');
   put(5,2,'Валдай 18'); put(6,2,'Валдай 33'); put(7,2,'Валдай 45'); put(8,2,'Итого НГА');
  }
  else if(i===1){ // Слайд 1, правая таблица
   put(1,1,'Направление продаж'); put(1,2,'');
   put(2,1,'CCC HDT'); for(let r=3;r<=8;r++)put(r,1,'');
   put(9,1,'Корпоративные продажи'); for(let r=10;r<=16;r++)put(r,1,'');
   put(17,1,'Региональные прямые продажи'); for(let r=18;r<=24;r++)put(r,1,'');
   put(25,1,'Всего'); put(25,2,'');
   
   const products=['Валдай 8','Валдай 12','ИТОГО НАЗ','Валдай 18','Валдай 33','Валдай 45','ИТОГО НГА','Итого'];
   for(let block=0;block<3;block++){
    const startRow=2+block*8;
    for(let j=0;j<8;j++){
     put(startRow+j,2,products[j]);
    }
   }
  }
  
  book.zip.file(sheet.path,XML.js2xml(sheet.doc),{createFolders:false});
  pack.file(path,await book.zip.generateAsync({type:'uint8array',compression:'DEFLATE'}),{createFolders:false});
 }
 const monthTitle=months[month-1];
 // Период в шаблоне может быть за прошлый месяц и записан по-разному: отдельным
 // прогоном («октябрь»), числом месяцев («10 месяцев») или сокращением («10 мес.»).
 // Меняем любой месяц и любой год, иначе презентация за прошлый период остаётся
 // с прежней подписью, хотя таблицы уже пересчитаны на выбранный период.
 const monthRun=new RegExp('^(\\s*)(?:'+months.join('|')+')(\\s*)$','i');
 const yearRun=/^(\s*)20\d{2}(\s*)$/;
 const anyMonth=new RegExp('('+months.join('|')+')','i');
 const phrase=new RegExp('^([\\s\\S]*?Исполнение плановых показателей\\s+за\\s+)(?:[а-яё]+|\\d+)\\s*(месяцев|месяца|месяц|мес\\.?)(\\s+)20\\d{2}(\\s+г(?:ода|од|\\.)[\\s\\S]*)$','i');
 const monthWord=n=>{const t=n%100,d=t%10;return t>10&&t<20?'месяцев':d===1?'месяц':d>=2&&d<=4?'месяца':'месяцев'};
 const retitle=xml=>xml.replace(/(<(?:a:)?t)((?:\s[^>]*)?>)([\s\S]*?)(<\/(?:a:)?t>)/g,(all,open,gt,text,close)=>{
  let done=null;
  if(monthRun.test(text))done=text.replace(monthRun,(m,a,b)=>a+monthTitle+b);
  else if(yearRun.test(text))done=text.replace(yearRun,(m,a,b)=>a+year+b);
  else{
   const p=text.match(phrase);
   if(p)done=p[1]+month+' '+(/^мес\.?$/i.test(p[2])?'мес.':monthWord(month))+p[3]+year+p[4];
   else if(/20\d{2}/.test(text)&&anyMonth.test(text))done=text.replace(anyMonth,monthTitle).replace(/20\d{2}/,String(year));
  }
  return done==null?all:open+gt+done+close});
 for(const slide of [1,2]){
  const path='ppt/slides/slide'+slide+'.xml';
  let xml=await pack.file(path).async('string');
  xml=retitle(xml);
  pack.file(path,xml,{createFolders:false});
 }
 return {totals,bytes:await pack.generateAsync({type:'uint8array',compression:'DEFLATE'})};
}
