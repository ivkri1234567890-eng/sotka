const vm=require('vm'),fs=require('fs'),assert=require('node:assert/strict'),path=require('path');
const root=path.resolve(__dirname,'..'),release=fs.readFileSync(path.join(root,'sw.js'),'utf8').match(/const RELEASE = '([^']+)'/)[1],base='https://example.test/sotka/zamer/',old='zamer-media-export:'+base+':old',current='zamer-media-export:'+base+':'+release;
const cacheMap=new Map([[old,new Map()],['unrelated-app',new Map()]]),events={},calls=[];
let fail='pro-docs.js',skip=0,claim=0;
const caches={open:async k=>{if(!cacheMap.has(k))cacheMap.set(k,new Map());const c=cacheMap.get(k);return{put:async(k,v)=>c.set(k,v),match:async k=>c.get(k)}},keys:async()=>[...cacheMap.keys()],delete:async k=>cacheMap.delete(k)};
const self={registration:{scope:base},addEventListener:(event,cb)=>events[event]=cb,skipWaiting:async()=>skip++,clients:{claim:async()=>claim++}};
const fetch=async u=>{calls.push(String(u));const p=new URL(u).pathname.split('/').pop()||'index.html';if(p===fail)return new Response('old source');const f=['index.html','pro-docs.js','pro-sheets.js','engineering.js','eng-views.js','door-link.js','finger-sketch.js','voice-measure.js'].includes(p)?fs.readFileSync(path.join(root,p),'utf8'):'asset';return new Response(f)};
vm.runInNewContext(fs.readFileSync(path.join(root,'sw.js'),'utf8'),{self,caches,fetch,URL,Promise,Set,Error});
function act(k,extra={}){return new Promise((resolve,reject)=>events[k]({...extra,waitUntil:p=>p.then(resolve,reject),respondWith:p=>p.then(resolve,reject)}))}
(async()=>{
 await assert.rejects(act('install'),/Old release/);
 assert.equal(skip,0);assert(cacheMap.has(old));assert(!cacheMap.has(current));
 console.log('PASS stale CDN assets rejected, old offline cache preserved');
 fail='door-link.js';await assert.rejects(act('install'),/Old release/);assert.equal(skip,0);assert(cacheMap.has(old));assert(!cacheMap.has(current));
 console.log('PASS stale door synchronization module rejected');
 fail='';await act('install');assert.equal(skip,1);
 assert(cacheMap.has(old));assert(cacheMap.has(current));
 await act('activate');assert.equal(claim,1);assert(!cacheMap.has(old));assert(cacheMap.has('unrelated-app'));
 console.log('PASS complete new release activates, only own old caches removed');
 const r=await act('fetch',{request:{method:'GET',mode:'navigate',url:base+'?v='+release}});assert((await r.text()).includes(release));
 const a=await act('fetch',{request:{method:'GET',mode:'cors',url:base+'pro-docs.js?v='+release}});assert((await a.text()).includes(release));
 let v;events.message({data:'zamer-release',ports:[{postMessage:x=>v=x}]});assert.equal(v,release);
 console.log('PASS cached navigation, versioned script and updater handshake');
})().catch(e=>{console.error(e);process.exit(1)});
