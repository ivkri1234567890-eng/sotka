const fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync(require('node:path').resolve(__dirname,'../index.html'),'utf8'); const start=html.indexOf('/* Candidate only: restore is a staged import');const end=html.indexOf('/* ============ events ============ */',start);assert.ok(start>=0&&end>start);const code=html.slice(start,end);
const fixturePhoto='data:image/jpeg;base64,QQ==',other='data:image/jpeg;base64,Qg==';
const inspection=(id,photo)=>({id,rooms:[],items:{flat:{door:photo?{photos:[photo]}:{}}}});
function makeEnv({photos=[],quota=false,saveFail=false,changeWhileWriting=false}={}){
 const records=new Map(photos),DB={v:1,list:[inspection('A','P')],settings:{}},cache=new Map();
 let storage=JSON.stringify(DB),messages=[],renders=0;
 const PH={open:async()=>({transaction(){
  const pending=new Map(records);let jobs=0,ended=false,failed=false;
  const t={error:null,abort(){if(ended)return;ended=true;queueMicrotask(()=>t.onabort?.())},objectStore(){return {
   get(id){return run(()=>pending.get(id))},add(row){return run(()=>{if(quota)throw Error('quota');if(pending.has(row.id))throw Error('duplicate');pending.set(row.id,row)})}
  }}};
  function run(action){const req={};jobs++;queueMicrotask(()=>{if(ended)return;try{req.result=action();req.onsuccess?.()}catch(e){t.error=e;failed=true;t.abort()}finally{jobs--;if(!jobs&&!ended&&!failed){ended=true;records.clear();for(const [k,v] of pending)records.set(k,v);if(changeWhileWriting)DB.settings.external='new';t.oncomplete?.()}}});return req}
  return t;
 }})};
 const LS={set:(k,v)=>{if(saveFail)return false;storage=JSON.stringify(v);return true}};
 const restore=new Function('DB','PH','LS','localStorage','phCache','toast','render',code+'\nreturn restore;')(DB,PH,LS,{getItem:()=>storage},cache,x=>messages.push(x),()=>renders++);
 return{DB,records,cache,restore,storage:()=>storage,messages,get renders(){return renders}};
}
const backup=(list,photos)=>({text:async()=>JSON.stringify({app:'priemka',v:1,db:{list},photos})});
(async()=>{
 let e=makeEnv({photos:[['P',{id:'P',data:fixturePhoto}]]}),before=e.storage();
 await e.restore(backup([inspection('A','P')],{P:other}));assert.equal(e.records.get('P').data,fixturePhoto);assert.equal(e.storage(),before);assert.equal(e.renders,0);console.log('PASS duplicate object and unreferenced colliding photo ignored');
 e=makeEnv({photos:[['P',{id:'P',data:fixturePhoto}]]});before=e.storage();
 await e.restore(backup([inspection('B','P'),inspection('C','Q')],{P:other,Q:other}));assert.equal(e.records.get('P').data,fixturePhoto);assert.equal(e.records.has('Q'),false);assert.equal(JSON.stringify(e.DB),before);assert.match(e.messages.at(-1),/совпадает ID/);console.log('PASS conflicting photo rejects atomic IDB batch, unchanged original');
 e=makeEnv({photos:[['P',{id:'P',data:fixturePhoto}]],quota:true});before=e.storage();
 await e.restore(backup([inspection('B','Q')],{Q:other}));assert.equal(e.records.has('Q'),false);assert.equal(JSON.stringify(e.DB),before);assert.equal(e.storage(),before);assert.equal(e.cache.size,0);console.log('PASS simulated IDB quota leaves DB/photo/cache unchanged');
 e=makeEnv({photos:[['P',{id:'P',data:fixturePhoto}]],saveFail:true});before=e.storage();
 await e.restore(backup([inspection('B','Q')],{Q:other}));assert.equal(e.records.get('P').data,fixturePhoto);assert.equal(e.records.get('Q').data,other);assert.equal(JSON.stringify(e.DB),before);assert.equal(e.storage(),before);assert.equal(e.cache.size,0);assert.match(e.messages.at(-1),/непривязанные фото/);console.log('PASS simulated localStorage quota leaves original DB unchanged, reports orphan photo');
 e=makeEnv({photos:[['P',{id:'P',data:fixturePhoto}]]});
 await e.restore(backup([inspection('B','P'),inspection('C','Q')],{P:fixturePhoto,Q:other,unused:other}));assert.deepEqual(e.DB.list.map(x=>x.id),['A','B','C']);assert.equal(e.records.get('P').data,fixturePhoto);assert.equal(e.records.get('Q').data,other);assert.equal(e.records.has('unused'),false);assert.equal(e.renders,1);assert.equal(e.storage(),JSON.stringify(e.DB));console.log('PASS valid import, identical photo reuse, unused photo ignored');
 e=makeEnv();before=e.storage();await e.restore(backup([inspection('B','Q')],{}));assert.equal(e.records.size,0);assert.equal(JSON.stringify(e.DB),before);assert.match(e.messages.at(-1),/повреждена фотография/);console.log('PASS missing photo rejected before write');
 e=makeEnv({changeWhileWriting:true});await e.restore(backup([inspection('B','Q')],{Q:other}));assert.equal(e.DB.settings.external,'new');assert.deepEqual(e.DB.list.map(x=>x.id),['A']);assert.match(e.messages.at(-1),/изменились/);console.log('PASS concurrent in-memory edit retained; import not committed');
})().catch(e=>{console.error(e);process.exitCode=1});
