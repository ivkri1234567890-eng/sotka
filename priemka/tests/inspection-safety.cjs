const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync(require('node:path').resolve(__dirname,'../index.html'),'utf8');
const range=(start,end)=>{let a=html.indexOf(start),b=html.indexOf(end,a);assert.ok(a>=0&&b>a);return html.slice(a,b)};
const {coverage,visualCandidates,firstPending}=new Function(range('function coverage(','function newInspection(')+'return {coverage,visualCandidates,firstPending}')();
const L=[{id:'d-surf'},{id:'w-crack'},{id:'w-paper'},{id:'f-def@tile'},{id:'o-surf'},{id:'w-vert',m:'dev'},{id:'e-sock'},{id:'x-rcd',pro:1},{id:'o-seal'}];
const its={'d-surf':{st:'def',photos:['P']},'w-crack':{v:{d:12}},'w-paper':{st:'na'},'o-seal':{st:'ok'}};
assert.deepEqual(visualCandidates(L,its).map(c=>c.id),['f-def@tile','o-surf']);
assert.deepEqual(coverage(L,its),{tot:9,ok:1,def:1,na:1,done:3,pending:6});assert.equal(firstPending(L,its).id,'w-crack');console.log('PASS visual allowlist excludes existing evidence, measurements, function checks and pro; distinct coverage');
const DB={list:[{id:'synthetic',items:{flat:{door:{photos:['P'],prev:{photos:['Q']}}}}}],settings:{}};
const photo='data:image/png;base64,QQ==';let downloads=[],messages=[];const make=(get)=>new Function('DB','PH','shareText','toast',range('async function backup(){','/* Candidate only: restore')+'return backup;')(DB,{get},(...x)=>downloads.push(x),x=>messages.push(x));
(async()=>{
 let backup=make(async id=>id==='P'?{data:photo}:null);await backup();assert.equal(downloads.length,0);assert.equal(messages.length,1);console.log('PASS incomplete backup blocked without changing stored list');
 backup=make(async id=>{if(id==='P')DB.list[0].items.flat.door.photos.push('R');return{data:photo}});await backup();assert.equal(downloads.length,1);const data=JSON.parse(downloads[0][1]);assert.deepEqual(data.db.list[0].items.flat.door.photos,['P']);assert.deepEqual(Object.keys(data.photos),['P','Q']);console.log('PASS backup snapshot remains internally consistent during concurrent edit');
})().catch(e=>{console.error(e);process.exitCode=1});
