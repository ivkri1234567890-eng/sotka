for(const mode of ['batch','rating','meeting','gibdd','opisi','obrazec','sales']){
 el(mode+'Mode').onclick=()=>{
  for(const other of ['batch','rating','meeting','gibdd','opisi','obrazec','sales']){
   el(other+'View').hidden=other!==mode;
   el(other+'Mode').setAttribute('aria-pressed',String(other===mode));
  }
  el('app').classList.toggle('wide',mode==='sales');
 };
}
months.forEach((m,i)=>el('meetingMonth').add(new Option(cap(m),i+1)));
el('meetingMonth').value=prev.getMonth()+1;
el('meetingYear').value=prev.getFullYear();
let meetingOutput, meetingName;
function resetMeeting(){
 meetingOutput=null;
 el('meetingResult').hidden=true;
 el('meetingStatus').textContent='';
}
el('meetingForm').oninput=resetMeeting;
el('meetingForm').onsubmit=e=>{e.preventDefault();runMeeting(false);};
el('meetingDemo').onclick=()=>runMeeting(true);
async function runMeeting(demo){
 resetMeeting();
 const buildButton=el('meetingBuild'), demoButton=el('meetingDemo');
 buildButton.disabled=demoButton.disabled=true;
 el('meetingStatus').textContent='Читаю файлы…';
 try{
  const template=el('meetingTemplate').files[0], source=el('meetingSource').files[0];
  if(!template||!/\.pptx$/i.test(template.name))throw Error('Выберите шаблон в формате PPTX.');
  if(!demo&&(!source||!/\.xlsx$/i.test(source.name)))throw Error('Выберите исходник в формате XLSX.');
  if(template.size>30*1024*1024||(!demo&&source.size>30*1024*1024))throw Error('Размер каждого файла должен быть до 30 МБ.');
  const month=+el('meetingMonth').value, year=+el('meetingYear').value;
  const data=demo?null:await readMeeting(await source.arrayBuffer(),month,year);
  meetingOutput=await updateMeeting(await template.arrayBuffer(),data,month,year,renderMeetingTable);
  meetingName=demo?template.name:'Оперативное_совещание_'+cap(months[month-1])+'_'+year+'.pptx';
  const [p,f,py,fy]=meetingOutput.totals;
  const pct=(a,b)=>a?' · '+Math.round(100*b/a)+'%':'';
  el('meetingTotals').textContent='Месяц: '+p+' / '+f+pct(p,f)+' | С начала года: '+py+' / '+fy+pct(py,fy);
  el('meetingStatus').textContent=demo?'Показаны цифры из встроенных таблиц шаблона.':'Презентация готова. Проверьте итоги перед скачиванием.';
  el('meetingResult').hidden=false;
 }catch(e){el('meetingStatus').textContent=e.message||String(e);}
 finally{buildButton.disabled=demoButton.disabled=false;}
}
el('meetingSave').onclick=()=>{
 if(!meetingOutput)return;
 saveFile(meetingName,meetingOutput.bytes,'application/vnd.openxmlformats-officedocument.presentationml.presentation');
};

/* Число по формату ячейки из шаблона: 0, 0%, +0/-0, General. */
function builtinFmt(id){
 return({0:'General',1:'0',2:'0.00',9:'0%',10:'0.00%',49:'@'})[String(id)]||'0';
}
function fmtCell(value,fmtId,look){
 const raw=String(value??'');
 if(raw==='')return'';
 if(!/^-?\d+(?:[.,]\d+)?$/.test(raw))return raw;      /* «—», названия, прочерки */
 const n=Number(raw.replace(',','.'));
 if(!Number.isFinite(n))return raw;
 const code=(look&&look.numFmts&&look.numFmts[fmtId])||builtinFmt(fmtId);
 if(code==='General'||code==='@')return raw;
 const parts=String(code).split(';'),first=parts[0]||'0';
 if(/%/.test(first))return (n<0?'-':'')+Math.round(Math.abs(n)*100)+'%';
 if(parts.length>2&&parts[2].trim()===''&&n===0)return'';
 const dec=((first.split('.')[1]||'').match(/0/g)||[]).length;
 const plus=/^\\?\+/.test(first);
 return (n<0?'-':(plus&&n>0?'+':''))+Math.abs(n).toFixed(dec);
}
async function renderMeetingTable(grid,index,look){
 const canvas=document.createElement('canvas');
 canvas.width=index===2?1800:1200;
 canvas.height=Math.round(canvas.width*[3192462/5356225,5622925/6537325,2285938/9845121][index]);
 const ctx=canvas.getContext('2d');
 // Доля кадра, занятая таблицей в трёх EMF согласованного шаблона.
 // Прозрачные поля справа и снизу оставляют место соседним объектам слайда.
 const boxW=canvas.width*[.875,.90,.932][index],boxH=canvas.height*[.945,1,.695][index];
 const rows=grid.length,cols=grid[0].length;
 const F=(look&&look.fonts)||[],FI=(look&&look.fills)||[],BD=(look&&look.borders)||[],XF=(look&&look.xfs)||[];
 const xf=(r,c)=>{const ref=letters(c+1)+(r+1),s=look&&look.style?look.style[ref]:0;return XF[s]!=null?XF[s]:{font:0,fill:-1,border:0,fmt:'0',align:{}}};
 const natW=[],natH=[];
 for(let c=0;c<cols;c++)natW.push((((look&&look.cols&&look.cols[c+1])||8.43))*7+5);
 for(let r=0;r<rows;r++)natH.push(((look&&look.rows&&look.rows[r+1]&&look.rows[r+1].ht))||15);
 const total=a=>a.reduce((x,y)=>x+y,0);
 const kx=boxW/total(natW),ky=boxH/total(natH);
 const X=[0],Y=[0];
 for(let c=0;c<cols;c++)X.push(X[c]+natW[c]*kx);
 for(let r=0;r<rows;r++)Y.push(Y[r]+natH[r]*ky);
 const cover={},merges=[];
 for(const ref of (look&&look.merges)||[]){
  const m=/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(ref);if(!m)continue;
  const r1=+m[2],c1=col(m[1]),r2=+m[4],c2=col(m[3]);
  merges.push({r1,c1,r2,c2});
  for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++)if(r!==r1||c!==c1)cover[r+','+c]=1;
 }
 /* заливки ячеек */
 for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
  if(cover[r+','+c])continue;
  const fl=FI[xf(r,c).fill]||'#FFFFFF';
  ctx.fillStyle=fl;ctx.fillRect(X[c],Y[r],X[c+1]-X[c],Y[r+1]-Y[r]);
 }
 /* сетка; у объединённых ячеек внутренние линии не рисуем */
 const lw=Math.max(1,Math.round(canvas.height/420));
 const line=(x1,y1,x2,y2,col)=>{ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.strokeStyle=col;ctx.lineWidth=lw;ctx.stroke()};
 for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
  if(cover[r+','+c])continue;
  const bd=BD[xf(r,c).border];
  if(!bd||!bd.style)continue;
  const col=bd.color||'#71828A';
  line(X[c],Y[r],X[c+1],Y[r],col);line(X[c],Y[r+1],X[c+1],Y[r+1],col);
  line(X[c],Y[r],X[c],Y[r+1],col);line(X[c+1],Y[r],X[c+1],Y[r+1],col);
 }
 for(const m of merges){
  const bd=BD[xf(m.r1-1,m.c1-1).border];if(!bd||!bd.style)continue;
  const col=bd.color||'#71828A';
  line(X[m.c1-1],Y[m.r1-1],X[m.c2],Y[m.r1-1],col);line(X[m.c1-1],Y[m.r2],X[m.c2],Y[m.r2],col);
  line(X[m.c1-1],Y[m.r1-1],X[m.c1-1],Y[m.r2],col);line(X[m.c2],Y[m.r1-1],X[m.c2],Y[m.r2],col);
 }
 /* текст по шрифтам и форматам шаблона */
 for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
  if(cover[r+','+c])continue;
  const val=grid[r][c];if(val==null||val==='')continue;
  const s=xf(r,c),f=F[s.font]||{size:11,bold:false,color:'#14232B',name:'Arial'};
  const txt=fmtCell(val,s.fmt,look);if(!txt)continue;
  const m=merges.find(q=>q.r1===r+1&&q.c1===c+1);
  const r2=m?m.r2:r+1,c2=m?m.c2:c+1;
  const h=Y[r2]-Y[r],box=X[c2]-X[c];
  const size=Math.max(5,Math.min(f.size*96/72*ky,h*.62,box*.9));
  ctx.font=(f.bold?'bold ':'')+size.toFixed(1)+'px '+(f.name||'Arial')+', Arial, sans-serif';
  ctx.fillStyle=f.color||'#14232B';
  const left=s.align.horizontal==='left';
  ctx.textAlign=left?'left':'center';ctx.textBaseline='middle';
  const lines=String(txt).split(/\r?\n/),tx=left?X[c]+size*.4:(X[c]+X[c2])/2;
  lines.forEach((t,i)=>ctx.fillText(t,tx,Y[r]+h/2+(i-(lines.length-1)/2)*size*1.15,Math.max(4,box-size*.5)));
 }
 return new Uint8Array(await (await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))).arrayBuffer());
}
