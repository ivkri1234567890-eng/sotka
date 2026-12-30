/* Browser OCR adapter: Tesseract.js 6.0.1, local worker; only downloadable public resources. */
(function(root){
'use strict';
const CORE='ocr-vendor/tesseract-core-lstm.wasm.js';
const LANG='ocr-vendor';
const MAX_PIXELS=3500000, MAX_SIDE=2200, TARGET_WIDTH=1600;
function fit(w,h,upscale){
  if(!(w>0&&h>0&&Number.isFinite(w)&&Number.isFinite(h)))throw Error('Неверные размеры изображения');
  const factor=Math.min(upscale?Math.max(1,TARGET_WIDTH/w):1,MAX_SIDE/Math.max(w,h),Math.sqrt(MAX_PIXELS/(w*h)));
  return {width:Math.max(1,Math.floor(w*factor)),height:Math.max(1,Math.floor(h*factor)),scale:factor};
}
function fromTSV(tsv,width,height){
  if(typeof tsv!=='string')throw Error('Не получены координаты распознанного текста');
  const rows=tsv.replace(/^\uFEFF/,'').trimEnd().split(/\r?\n/);if(rows[0]?.startsWith('level\t'))rows.shift();else if(rows[0]&&!/^[1-5]\t/.test(rows[0]))throw Error('Неизвестный формат координат OCR');
  const scale=600/width, items=[];let low=0,total=0,confidence=0;
  for(const line of rows){
    const f=line.split('\t');if(f.length<12||f[0]!=='5')continue;
    const x=Number(f[6]),y=Number(f[7]),w=Number(f[8]),h=Number(f[9]),c=Number(f[10]),s=f.slice(11).join('\t').trim();
    if(!s)continue;if(![x,y,w,h,c].every(Number.isFinite)||w<=0||h<=0||x<0||y<0||x+w>width+2||y+h>height+2)throw Error('Повреждены координаты OCR');
    total++;confidence+=Math.max(0,Math.min(100,c));if(c<75)low++;
    items.push({str:s,conf:c,width:w*scale,transform:[h*scale,0,0,-h*scale,x*scale,(y+h/2)*scale]});
  }
  return {items,viewport:{width:width*scale,height:height*scale,scale:1,transform:[1,0,0,1,0,0]},transform:(_,m)=>m,low,total,confidence:total?Math.round(confidence/total):null};
}
function kind(bytes){
  if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return 'png';
  if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'jpg';
  if(bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'webp';
  if(new TextDecoder().decode(bytes.slice(0,1024)).includes('%PDF-'))return 'pdf';
  return '';
}
let loader;
function load(){
  if(root.Tesseract)return Promise.resolve(root.Tesseract);
  if(loader)return loader;
  loader=new Promise((resolve,reject)=>{
    const s=document.createElement('script');const timeout=setTimeout(()=>{s.remove();loader=null;reject(Error('Не загрузился модуль OCR'));},30000);
    s.src=new URL('ocr-vendor/tesseract.min.js',document.baseURI).href;
    s.onload=()=>{clearTimeout(timeout);root.Tesseract?resolve(root.Tesseract):(loader=null,reject(Error('Не загрузился модуль OCR')));};
    s.onerror=()=>{clearTimeout(timeout);s.remove();loader=null;reject(Error('Не загрузился модуль OCR'));};document.head.append(s);
  });
  return loader;
}
function session(lang,log){
  if(!['rus+eng','rus','eng'].includes(lang))throw Error('Неизвестный язык OCR');
  let worker=null,cancelled=false,pending=null,rejectActive=null;
  function cancel(){cancelled=true;if(rejectActive)rejectActive(Error('Отменено'));if(worker){const w=worker;worker=null;Promise.resolve(w.terminate()).catch(()=>{});}}
  function guarded(p,ms,message){
    return new Promise((resolve,reject)=>{
      let settled=false;const finish=(fn,v)=>{if(settled)return;settled=true;clearTimeout(timer);if(rejectActive===stop)rejectActive=null;fn(v);};
      const stop=e=>finish(reject,e),timer=setTimeout(()=>{stop(Error(message));cancel();},ms);rejectActive=stop;
      Promise.resolve(p).then(v=>finish(resolve,v),e=>finish(reject,e));if(cancelled)stop(Error('Отменено'));
    });
  }
  async function get(){
    if(cancelled)throw Error('Отменено');
    if(!pending){
      pending=load().then(T=>{
        if(cancelled)throw Error('Отменено');
        return T.createWorker(lang,1,{workerPath:new URL('ocr-vendor/worker.min.js',document.baseURI).href,workerBlobURL:false,corePath:new URL(CORE,document.baseURI).href,langPath:new URL(LANG,document.baseURI).href,gzip:true,cacheMethod:'write',cachePath:'pom-ocr-fast-87416418-local',logger:m=>{if(!cancelled)log(m);},errorHandler:e=>{if(rejectActive)rejectActive(Error(String(e)));cancel();}});
      }).then(w=>{if(cancelled){Promise.resolve(w.terminate()).catch(()=>{});throw Error('Отменено');}worker=w;return w;});
    }
    return guarded(pending,150000,'OCR не загрузился за 150 секунд. Проверьте интернет и попробуйте снова.');
  }
  return {async recognize(canvas){const w=await get();if(cancelled)throw Error('Отменено');const out=await guarded(w.recognize(canvas,{}, {text:true,tsv:true}),150000,'Распознавание заняло слишком много времени. Уменьшите изображение.');if(cancelled)throw Error('Отменено');return fromTSV(!out.data.tsv&&!out.data.text?.trim()?'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext':out.data.tsv,canvas.width,canvas.height);},cancel};
}
function newCanvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;}
async function imageCanvas(file){
  let src,url;
  try{
    if(typeof createImageBitmap==='function'){try{src=await createImageBitmap(file,{imageOrientation:'from-image'});}catch(e){}}
    if(!src){url=URL.createObjectURL(file);src=await new Promise((ok,fail)=>{const im=new Image();im.onload=()=>ok(im);im.onerror=()=>fail(Error('Не удалось открыть фото'));im.src=url;});}
    const d=fit(src.width,src.height,true),c=newCanvas(d.width,d.height),ctx=c.getContext('2d',{alpha:false});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(src,0,0,c.width,c.height);return c;
  }finally{if(url)URL.revokeObjectURL(url);if(src&&typeof src.close==='function')src.close();}
}
async function pdfCanvas(page,onRender){
  const base=page.getViewport({scale:1}),d=fit(base.width,base.height,true),viewport=page.getViewport({scale:d.scale}),c=newCanvas(Math.floor(viewport.width),Math.floor(viewport.height));
  const ctx=c.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
  const task=page.render({canvasContext:ctx,viewport,background:'rgb(255,255,255)'});onRender(task);await task.promise;return c;
}
function thumb(canvas){const d=fit(canvas.width,canvas.height,false),scale=Math.min(1,850/Math.max(d.width,d.height)),c=newCanvas(Math.max(1,Math.round(d.width*scale)),Math.max(1,Math.round(d.height*scale)));c.getContext('2d').drawImage(canvas,0,0,c.width,c.height);const s=c.toDataURL('image/jpeg',.72);c.width=c.height=1;return s;}
const api={fit,fromTSV,kind,session,imageCanvas,pdfCanvas,thumb};
if(typeof module==='object'&&module.exports)module.exports=api;else root.PomPdfOcr=api;
})(typeof globalThis==='object'?globalThis:this);
