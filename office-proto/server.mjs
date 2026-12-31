// Local-only QA server. This is not a payment provider; no customer files or money.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {randomBytes,timingSafeEqual} from 'node:crypto';
const ROOT=fileURLToPath(new URL('../',import.meta.url));
const PORT=Number(process.env.PORT||8791);
const URL_BASE='http://127.0.0.1:'+PORT;
const staticFiles={
 '/':'office-proto/index.html','/style.css':'office-proto/style.css','/core.js':'office-proto/core.js','/app.js':'office-proto/app.js','/spreadsheet-worker.js':'office-proto/spreadsheet-worker.js',
 '/vendor/jszip.js':'otchety/jszip.min.js','/vendor/xlsx.js':'otchety/xlsx.full.min.js',
 '/vendor/format.js':'pomoshnik/format.js','/vendor/pdf.js':'pomoshnik/pdf.min.js',
 '/vendor/pdf.worker.min.js':'pomoshnik/pdf.worker.min.js','/vendor/pdf-excel.js':'pomoshnik/pdf-excel.js',
 '/vendor/obrazec-read.js':'otchety/obrazec-read.js'
};
const kinds={word:299,merge:299,reconcile:299,pdf:0};
const jobs=new Map(),sha=/^[a-f0-9]{64}$/;
const token=()=>randomBytes(24).toString('hex');
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const send=(res,status,payload)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(payload));};
async function readJson(req){let buf='';for await(const chunk of req){buf+=chunk;if(buf.length>4096)throw Error('payload too large')}return JSON.parse(buf);}
function purge(){const now=Date.now();for(const [id,j] of jobs)if(j.expires<=now)jobs.delete(id)}
const s=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
 if(req.headers.host!==('127.0.0.1:'+PORT)&&req.headers.host!==('localhost:'+PORT))return send(res,403,{error:'Localhost only'});
 const u=new URL(req.url,URL_BASE);
 if(req.method==='GET'&&Object.hasOwn(staticFiles,u.pathname)&&!u.search){
  try{let b=await readFile(path.join(ROOT,staticFiles[u.pathname]));let typ=u.pathname==='/'?'text/html; charset=utf-8':u.pathname.endsWith('.css')?'text/css; charset=utf-8':'application/javascript; charset=utf-8';res.writeHead(200,{'Content-Type':typ,'Cache-Control':'no-store'});return res.end(b)}catch{return send(res,404,{error:'Файл не найден'})}
 }
 if(req.method!=='POST'||!['/api/prepare','/api/pay','/api/cancel'].includes(u.pathname))return send(res,404,{error:'Нет такого маршрута'});
 if(!['http://127.0.0.1:'+PORT,'http://localhost:'+PORT].includes(req.headers.origin)||!String(req.headers['content-type']).startsWith('application/json'))return send(res,403,{error:'Только тестовая страница на localhost'});
 try{
 const b=await readJson(req);purge();
 if(u.pathname==='/api/prepare'){
  if(!Object.hasOwn(kinds,b.kind)||!sha.test(b.inputHash)||!sha.test(b.outputHash)||b.reviewed!==true||b.price!==kinds[b.kind])return send(res,400,{error:'Сценарий, контрольные суммы, цена или проверка не совпали'});
  if(jobs.size>=100)return send(res,429,{error:'Лимит тестовых заказов. Попробуйте после истечения'});
  const id=token(), secret=token();
  jobs.set(id,{secret,kind:b.kind,inputHash:b.inputHash,outputHash:b.outputHash,price:kinds[b.kind],state:'prepared',expires:Date.now()+15*60*1000});
  return send(res,201,{id,secret,price:kinds[b.kind],mode:'TEST_ONLY'});
 }
 const j=jobs.get(b.id);
 if(!j||!eq(b.secret,j.secret))return send(res,404,{error:'Заказ не найден или истёк'});
 if(u.pathname==='/api/cancel'){
  if(j.state==='paid')return send(res,409,{error:'Подтверждённый тестовый заказ нельзя отменить таким способом'});
  j.state='cancelled';return send(res,200,{state:'cancelled'});
 }
 if(j.state==='cancelled')return send(res,409,{error:'Заказ отменён'});
 if(b.kind!==j.kind||b.inputHash!==j.inputHash||b.outputHash!==j.outputHash||b.price!==j.price)return send(res,409,{error:'Файл, результат или цена изменились'});
 if(j.state==='prepared'){j.state='paid';j.receipt=token()}
 return send(res,200,{state:j.state,mode:'TEST_ONLY',receipt:j.receipt,kind:j.kind,inputHash:j.inputHash,outputHash:j.outputHash,price:j.price});
 }catch{return send(res,400,{error:'Некорректный тестовый запрос'})}
});
s.listen(PORT,'127.0.0.1',()=>console.log('QA ONLY '+URL_BASE));
