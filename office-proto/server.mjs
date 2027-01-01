// Local-only QA server. This is not a payment provider; no customer files or money.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync,realpathSync,lstatSync,readFileSync,openSync,writeFileSync,fsyncSync,closeSync,renameSync,unlinkSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {randomBytes,timingSafeEqual} from 'node:crypto';
const ROOT=fileURLToPath(new URL('../',import.meta.url));
const PORT=Number(process.env.PORT||8791);
const URL_BASE='http://127.0.0.1:'+PORT;
const staticFiles={
 '/':'office-proto/index.html','/style.css':'office-proto/style.css','/core.js':'office-proto/core.js','/app.js':'office-proto/app.js','/business.js':'office-proto/business.js','/business-pdf.js':'office-proto/business-pdf.js',
 '/vendor/fontkit.js':'office-proto/node_modules/@pdf-lib/fontkit/dist/fontkit.umd.min.js','/vendor/dejavu-sans.ttf':'office-proto/node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf','/vendor/dejavu-license.txt':'office-proto/node_modules/dejavu-fonts-ttf/LICENSE','/spreadsheet-worker.js':'office-proto/spreadsheet-worker.js',
 '/vendor/jszip.js':'otchety/jszip.min.js','/vendor/xlsx.js':'otchety/xlsx.full.min.js',
 '/vendor/format.js':'pomoshnik/format.js','/vendor/pdf.js':'pomoshnik/pdf.min.js',
 '/vendor/pdf.worker.min.js':'pomoshnik/pdf.worker.min.js','/vendor/pdf-excel.js':'pomoshnik/pdf-excel.js',
 '/vendor/obrazec-read.js':'otchety/obrazec-read.js',
 '/vendor/pdf-ocr.js':'pomoshnik/pdf-ocr.js',
 '/vendor/pptxgen.js':'office-proto/node_modules/pptxgenjs/dist/pptxgen.bundle.js','/pptx-worker.js':'office-proto/pptx-worker.js',
 '/vendor/pdf-lib.js':'office-proto/node_modules/pdf-lib/dist/pdf-lib.min.js','/pdf-page-worker.js':'office-proto/pdf-page-worker.js',
 ...Object.fromEntries(['tesseract.min.js','worker.min.js','tesseract-core-lstm.wasm.js','rus.traineddata.gz','eng.traineddata.gz'].map(n=>['/ocr-vendor/'+n,'pomoshnik/ocr-vendor/'+n]))
};
const kinds={word:299,merge:299,reconcile:299,batch:299,pdf:0};
const jobs=new Map(),intents=new Map(),sha=/^[a-f0-9]{64}$/,tokenPattern=/^[a-f0-9]{48}$/;const MAX_PENDING=32,MAX_TEST_RECORDS=1000;
const token=()=>randomBytes(24).toString('hex');
const eq=(a,b)=>typeof a==='string'&&typeof b==='string'&&tokenPattern.test(a)&&tokenPattern.test(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const send=(res,status,payload)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(payload));};
async function readJson(req){let buf='';for await(const chunk of req){buf+=chunk;if(buf.length>4096)throw Error('payload too large')}return JSON.parse(buf);}
function purge(){const now=Date.now();for(const [id,j] of jobs)if(j.expires<=now){jobs.delete(id);intents.delete(j.intent)}}

const STATE_DIR=process.env.OFFICE_QA_STATE_DIR||'';
let statePath=null;
function exactKeys(o,expected){return o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===expected.slice().sort().join(',')}
const jobFields=['intent','secret','kind','inputHash','outputHash','price','state','expires'];
function loadState(){
 if(!STATE_DIR)return;
 if(!path.isAbsolute(STATE_DIR))throw Error('QA state directory must be absolute.');
 const dir=realpathSync(STATE_DIR);if(!lstatSync(dir).isDirectory())throw Error('QA state directory not valid.');
 statePath=path.join(dir,'office-test-orders-'+PORT+'.json');
 if(!existsSync(statePath))return;
 const st=lstatSync(statePath);if(!st.isFile()||st.size>1024*1024)throw Error('Invalid TEST state file.');
 const obj=JSON.parse(readFileSync(statePath,'utf8'));
 if(!exactKeys(obj,['version','mode','records'])||obj.version!==1||obj.mode!=='TEST_ONLY'||!Array.isArray(obj.records)||obj.records.length>MAX_TEST_RECORDS)throw Error('Invalid TEST state.');
 const now=Date.now(),ids=new Set(),seen=new Set();
 for(const entry of obj.records){
  if(!Array.isArray(entry)||entry.length!==2)throw Error('Invalid TEST record.');
  const [id,j]=entry;
  if(typeof id!=='string'||!tokenPattern.test(id)||ids.has(id)||!exactKeys(j,j?.state==='paid'?[...jobFields,'receipt']:jobFields))throw Error('Invalid TEST record.');
  if(typeof j.intent!=='string'||!tokenPattern.test(j.intent)||seen.has(j.intent)||typeof j.secret!=='string'||!tokenPattern.test(j.secret)||!Object.hasOwn(kinds,j.kind)||j.price!==kinds[j.kind]||typeof j.inputHash!=='string'||!sha.test(j.inputHash)||typeof j.outputHash!=='string'||!sha.test(j.outputHash)||!['prepared','paid','cancelled'].includes(j.state)||!Number.isSafeInteger(j.expires)||j.expires<=0||j.expires>now+16*60*1000||j.state==='paid'&&(typeof j.receipt!=='string'||!tokenPattern.test(j.receipt)))throw Error('Invalid TEST record.');
  ids.add(id);seen.add(j.intent);
  if(j.expires>now){jobs.set(id,j);intents.set(j.intent,id);}
 }
 if([...jobs.values()].filter(j=>j.state==='prepared').length>MAX_PENDING)throw Error('Invalid pending TEST count.');
}
function persist(next){
 if(!statePath)return;
 const data=JSON.stringify({version:1,mode:'TEST_ONLY',records:[...next]});
 if(Buffer.byteLength(data)>1024*1024)throw Error('TEST state limit exceeded.');
 const tmp=statePath+'.'+process.pid+'.'+token()+'.tmp';let fd=null;
 try{
  fd=openSync(tmp,'wx',0o600);writeFileSync(fd,data,'utf8');fsyncSync(fd);closeSync(fd);fd=null;
  renameSync(tmp,statePath);
 }catch(e){if(fd!==null)try{closeSync(fd)}catch{};try{unlinkSync(tmp)}catch{};throw e;}
}
// Only after the complete state is written and renamed do we change in-memory state or reply success.
// A failed write keeps the prior job and its intent; same process/port has a single synchronous commit.
function commitJob(id,j){
 const next=new Map(jobs);next.set(id,j);
 try{persist(next)}catch(e){return false;}
 jobs.set(id,j);intents.set(j.intent,id);return true;
}
try{loadState()}catch{console.error('QA TEST state invalid or inaccessible. Server refused startup.');process.exit(2);}

const s=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
 if(req.headers.host!==('127.0.0.1:'+PORT)&&req.headers.host!==('localhost:'+PORT))return send(res,403,{error:'Localhost only'});
 const u=new URL(req.url,URL_BASE);
 if(req.method==='GET'&&Object.hasOwn(staticFiles,u.pathname)&&!u.search){
  try{let b=await readFile(path.join(ROOT,staticFiles[u.pathname]));let typ=u.pathname==='/'?'text/html; charset=utf-8':u.pathname.endsWith('.css')?'text/css; charset=utf-8':u.pathname.endsWith('.gz')?'application/gzip':u.pathname.endsWith('.ttf')?'font/ttf':u.pathname.endsWith('.txt')?'text/plain; charset=utf-8':'application/javascript; charset=utf-8';res.writeHead(200,{'Content-Type':typ,'Cache-Control':'no-store'});return res.end(b)}catch{return send(res,404,{error:'Файл не найден'})}
 }
 if(req.method!=='POST'||!['/api/prepare','/api/pay','/api/cancel'].includes(u.pathname))return send(res,404,{error:'Нет такого маршрута'});
 if(!['http://127.0.0.1:'+PORT,'http://localhost:'+PORT].includes(req.headers.origin)||!String(req.headers['content-type']).startsWith('application/json'))return send(res,403,{error:'Только тестовая страница на localhost'});
 try{
 const b=await readJson(req);purge();
 if(u.pathname==='/api/prepare'){
  if(typeof b.kind!=='string'||!Object.hasOwn(kinds,b.kind)||typeof b.intent!=='string'||!tokenPattern.test(b.intent)||typeof b.inputHash!=='string'||!sha.test(b.inputHash)||typeof b.outputHash!=='string'||!sha.test(b.outputHash)||b.reviewed!==true||b.price!==kinds[b.kind])return send(res,400,{error:'Сценарий, контрольные суммы, цена или проверка не совпали'});
  const priorId=intents.get(b.intent),prior=jobs.get(priorId);
  if(prior){
   if(prior.kind!==b.kind||prior.inputHash!==b.inputHash||prior.outputHash!==b.outputHash||prior.price!==b.price)return send(res,409,{error:'Нельзя использовать ID запроса с другим файлом или ценой'});
   if(prior.state==='cancelled')return send(res,409,{error:'Тестовый заказ был отменён'});
   return send(res,200,{id:priorId,secret:prior.secret,price:prior.price,mode:'TEST_ONLY',state:prior.state});
  }
  if(jobs.size>=MAX_TEST_RECORDS||[...jobs.values()].filter(j=>j.state==='prepared').length>=MAX_PENDING)return send(res,429,{error:'Лимит незавершённых или сохранённых TEST-заказов. Попробуйте после истечения'});
  const id=token(), secret=token();
  if(!commitJob(id,{intent:b.intent,secret,kind:b.kind,inputHash:b.inputHash,outputHash:b.outputHash,price:kinds[b.kind],state:'prepared',expires:Date.now()+15*60*1000}))return send(res,503,{error:'TEST-заказ не записан; повторите тот же запрос.'});
  return send(res,201,{id,secret,price:kinds[b.kind],mode:'TEST_ONLY',state:'prepared'});
 }
 let j=jobs.get(b.id);
 if(!j||!eq(b.secret,j.secret))return send(res,404,{error:'Заказ не найден или истёк'});
 if(u.pathname==='/api/cancel'){
  if(j.state==='paid')return send(res,409,{error:'Подтверждённый тестовый заказ нельзя отменить таким способом'});
  if(j.state!=='cancelled'&&!commitJob(b.id,{...j,state:'cancelled'}))return send(res,503,{error:'Отмена TEST-заказа не записана; повторите запрос.'});return send(res,200,{state:'cancelled'});
 }
 if(j.state==='cancelled')return send(res,409,{error:'Заказ отменён'});
 if(b.intent!==j.intent||b.reviewed!==true||b.kind!==j.kind||b.inputHash!==j.inputHash||b.outputHash!==j.outputHash||b.price!==j.price)return send(res,409,{error:'Файл, результат или цена изменились'});
 if(j.state==='prepared'){const next={...j,state:'paid',receipt:token()};if(!commitJob(b.id,next))return send(res,503,{error:'TEST-подтверждение не записано; повторите тот же запрос.'});j=next;}
 return send(res,200,{state:j.state,mode:'TEST_ONLY',receipt:j.receipt,kind:j.kind,inputHash:j.inputHash,outputHash:j.outputHash,price:j.price});
 }catch{return send(res,400,{error:'Некорректный тестовый запрос'})}
});
s.listen(PORT,'127.0.0.1',()=>console.log('QA ONLY '+URL_BASE+'; '+(statePath?'local durable TEST state':'memory TEST state')));
