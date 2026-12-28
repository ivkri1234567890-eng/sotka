const fs=require('fs'),vm=require('vm'),path=require('path'),crypto=require('crypto');
const root=process.env.ZAMER_REPO||path.resolve(__dirname,'../..'),out=process.env.ZAMER_QA_OUT||path.join(__dirname,'common-out');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'examples/cad-stress.json')));
const stub=()=>({addEventListener(){},removeEventListener(){},appendChild(){},prepend(){},remove(){},querySelector(){return null},querySelectorAll(){return []},style:{},dataset:{},classList:{add(){},remove(){}},getBoundingClientRect(){return {width:390,height:844}},focus(){},click(){},setAttribute(){},getAttribute(){return null}});
const onReady=[];const elements=new Map();const get=id=>{if(!elements.has(id))elements.set(id,stub());return elements.get(id)};
const store=new Map();const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
const ctx=vm.createContext({console,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,Blob,URL, crypto:crypto.webcrypto,atob,btoa,fetch:async p=>{let b=fs.readFileSync(path.join(root,'zamer',p));return {ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}},location:{protocol:'http:'},navigator:{},localStorage:storage,sessionStorage:storage,confirm:()=>true,alert:console.log,setTimeout,clearTimeout,document:{readyState:'loading',addEventListener(type,cb){if(type==='DOMContentLoaded')onReady.push(cb)},getElementById:get,querySelector:get,querySelectorAll:()=>[],createElement:stub,body:stub(),head:stub(),activeElement:null},addEventListener(){},removeEventListener(){},fixture});
ctx.window=ctx;ctx.self=ctx;
const run=s=>vm.runInContext(s,ctx);
for(const f of ['three.min.js','jszip.min.js','media-zip.js','finger-sketch.js','engineering.js','door-link.js','wall-thickness.js','eng-views.js','drawing-reader.js','drawing-project.js','drawing-dialog.js','pro-pdf.js','pro-sheets.js','pro-docs.js']){try{run(fs.readFileSync(path.join(root,'zamer',f),'utf8'))}catch(e){console.error('module',f,e);throw e}}
const html=fs.readFileSync(path.join(root,'zamer/index.html'),'utf8');
const main=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('function loadDB'));
run(main.replace(/\ngate28\(\);/,'\n/* gate omitted in VM */'));
const save=(name,data)=>fs.writeFileSync(path.join(out,name),typeof data==='string'?data:Buffer.from(data));

const assert=require('node:assert/strict');
const check=(name,v)=>{assert.ok(v,name);console.log('PASS '+name)};

(async()=>{
fs.mkdirSync(out,{recursive:true});
run(`DB.settings=fixture.settings;UI.v3fin=true;
var room={id:'loggia',name:'Лоджия',walls:[{len:4,t:0,engKey:'w1'},{len:3,t:90,engKey:'w2'},{len:4,t:90},{len:3,t:90}],h:2.7,closed:true,ops:[{type:'window',panoramic:true,wall:1,w:3.6,h:2.45,sill:0,offset:.2,comment:'Стеклопакет в пол'}],rads:[{id:'rad1',wall:2,offset:1.5,w:1,h:.5,y:.1,depth:.1,comment:'Подача слева'}],points:[],fin:{},comment:'Проверить уровень пола лоджии'};
var test={id:'new_features',name:'Тест 3.8.4',surveyComment:'Проверить чистовой пол',rooms:[room],layout:{loggia:{x:0,y:0,rot:0,status:'confirmed'}},links:[],doorLinks:[],engineering:[{id:'pipe1',markNo:1,group:'heat',type:Eng.horizontalType,route:'horizontal',surface:'Стена',room:'loggia',wallKey:'w2',end:false,offsetRef:'edge',edgeOffset:.2,width:1.3,heightEdge:.15,pipeEdge:.03,diameter:.025,comment:'Подводка от стояка к радиатору'}]};
var make=(id,type,left,bottom,w,h)=>({id,type,label:'',offset:0,height:0,wall:3,frameRef:'edge',posts:1,edgeLeft:left,bottom,frameW:w,frameH:h,comment:'Замер '+id});
room.points=[make('radio','radio',.3,.4,.08,.08),make('intercom','intercom',1.5,1.35,.09,.21),make('fire','fire_button',2.6,1.1,.09,.09),{id:'ceiling',label:'',type:'fire_detector',x:2,y:1.5,height:2.7}];
var m=()=>ProDocs.proRoomInput(room,test),pipe=test.engineering[0];`);
check('new types in room wizard',run("catCard28(room,'socket').includes('Радиорозетка')&&catCard28(room,'socket').includes('Трубка домофона')&&catCard28(room,'light').includes('Пожарный извещатель')"));
check('panoramic UI and floor sill',run("catCard28(room,'window').includes('Панорамное остекление в пол')&&m().openings[0].sill===0"));
check('new edge-based frames',run("m().points.slice(0,3).every(p=>p.electric.ok&&!p.electric.legacy)"));
check('pipe measured length, diameter, height and edge',run("(()=>{const a=Eng.horizontalSegment(test,pipe);return a&&Math.abs(Math.hypot(a.b[0]-a.a[0],a.b[1]-a.a[1])-1.3)<1e-8&&Math.abs(a.height-.1625)<1e-8&&a.diameter===.025})()"));
check('pipe end reference reverses without changing dimensions',run("(()=>{const a=Eng.horizontalSegment(test,{...pipe,end:true});return a&&Math.abs(Math.hypot(a.b[0]-a.a[0],a.b[1]-a.a[1])-1.3)<1e-8})()"));
check('invalid missing and too long pipe not built',run("!Eng.horizontalSegment(test,{...pipe,diameter:null})&&!Eng.horizontalSegment(test,{...pipe,width:3})"));
check('pipe plan and elevation geometry',run("(()=>{const a=m(),pt=a.points.find(x=>x.id==='pipe1'),pl=[],el=[];ProSheets.equipmentPlan(a,pt,q=>q.map(x=>x*1000),pl,{unit:40});ProSheets.equipmentElevation(a,pt,0,0,1,el,{unit:40});return pl.some(x=>x.t==='poly'&&x.close)&&el.some(x=>x.horizontal&&Math.abs(x.w-1300)<1e-7&&Math.abs(x.h-25)<1e-7&&Math.abs(x.y+175)<1e-7)})()"));
check('pipe 3D true cylinder',run("(()=>{const scene=new THREE.Group();build3d27(THREE,test,scene);const a=scene.children.find(x=>x.userData.horizontalPipe==='pipe1');return a&&Math.abs(a.geometry.parameters.height-1.3)<1e-7&&a.geometry.parameters.radiusTop===.0125})()"));
check('valid backup and no diagnostics',run("(()=>{validateBackup({projects:[test],settings:{}});return !ProDocs.diagnostics(test).errors.length})()"));
check('incomplete pipe refuses export',run("(()=>{let p=JSON.parse(JSON.stringify(test));p.engineering[0].width=null;return ProDocs.diagnostics(p).errors.some(x=>x.includes('длину трубы'))})()"));
const pages=run('ProDocs.proPages(test)'),all=pages.flatMap(p=>p.items.map(i=>i.s||'')).join(' ');
check('separate PDF notes all present',pages.some(p=>p.meta.kind==='comments')&&all.includes('Стеклопакет в пол')&&all.includes('Подача слева')&&all.includes('Подводка от стояка к радиатору')&&all.includes('Проверить чистовой пол'));
check('all names and panorama in PDF',all.includes('Радиорозетка')&&all.includes('Трубка домофона')&&all.includes('Пожарный извещатель')&&all.includes('Панорамное остекление в пол'));
check('new electrical types in electrical sheet',pages.filter(p=>p.meta.discipline==='electric').length>0&&pages.some(p=>p.meta.discipline==='electric'&&p.items.some(i=>i.s?.includes('Пожарный извещатель'))));
const b=run('JSON.stringify(test)');save('extended.pdf',await run('ProDocs.proPdfBytes(test)'));save('extended-plan.dxf',run('ProDocs.modelDXF(test,room.id)'));save('extended-elev.dxf',run('ProDocs.elevationDXF(test,room)'));save('extended.json',b);
check('export retains raw input',b===run('JSON.stringify(test)'));
check('comments in CSV',run("ProDocs.engineeringCSV(test).includes('Подводка от стояка к радиатору')"));
})().catch(e=>{console.error(e);process.exitCode=1});
