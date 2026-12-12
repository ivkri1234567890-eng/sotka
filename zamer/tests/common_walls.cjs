const fs=require('fs'),vm=require('vm'),path=require('path'),crypto=require('crypto');
const root=process.env.ZAMER_REPO||path.resolve(__dirname,'../..'),out=process.env.ZAMER_QA_OUT||path.join(__dirname,'common-out');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'examples/cad-stress.json')));
const stub=()=>({addEventListener(){},removeEventListener(){},appendChild(){},prepend(){},remove(){},querySelector(){return null},querySelectorAll(){return []},style:{},dataset:{},classList:{add(){},remove(){}},getBoundingClientRect(){return {width:390,height:844}},focus(){},click(){},setAttribute(){},getAttribute(){return null}});
const onReady=[];const elements=new Map();const get=id=>{if(!elements.has(id))elements.set(id,stub());return elements.get(id)};
const store=new Map();const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)};
const ctx=vm.createContext({console,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,Blob,URL, crypto:crypto.webcrypto,atob,btoa,fetch:async p=>{let b=fs.readFileSync(path.join(root,'zamer',p));return {ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}},location:{protocol:'http:'},navigator:{},localStorage:storage,sessionStorage:storage,confirm:()=>true,alert:console.log,setTimeout,clearTimeout,document:{readyState:'loading',addEventListener(type,cb){if(type==='DOMContentLoaded')onReady.push(cb)},getElementById:get,querySelector:get,querySelectorAll:()=>[],createElement:stub,body:stub(),head:stub(),activeElement:null},addEventListener(){},removeEventListener(){},fixture});
ctx.window=ctx;ctx.self=ctx;
const run=s=>vm.runInContext(s,ctx);
for(const f of ['jszip.min.js','media-zip.js','engineering.js','door-link.js','wall-thickness.js','eng-views.js','drawing-reader.js','drawing-project.js','drawing-dialog.js','pro-pdf.js','pro-sheets.js','pro-docs.js']){try{run(fs.readFileSync(path.join(root,'zamer',f),'utf8'))}catch(e){console.error('module',f,e);throw e}}
const html=fs.readFileSync(path.join(root,'zamer/index.html'),'utf8');
const main=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('function loadDB'));
run(main.replace(/\ngate28\(\);/,'\n/* gate omitted in VM */'));
const save=(name,data)=>fs.writeFileSync(path.join(out,name),typeof data==='string'?data:Buffer.from(data));

const assert=require('node:assert/strict');
const check=(name,v)=>{assert.ok(v,name);console.log('PASS '+name)};
(async()=>{
fs.mkdirSync(out,{recursive:true});
run("DB.settings=fixture.settings;var mk=(id,w,h)=>({id,name:id,walls:[{len:w,t:0},{len:h,t:90},{len:w,t:90},{len:h,t:90}],h:2.7,closed:true,ops:[],points:[],fin:{}});var obj=(gap=0,dy=0,h=3)=>({id:'test',name:'test',rooms:[mk('A',4,3),mk('B',2,h)],layout:{A:{x:0,y:0,rot:0,status:'confirmed'},B:{x:4+gap,y:dy,rot:0,status:'confirmed'}},links:[],doorLinks:[]});var groups=p=>ProDocs.floorModels(p)[0];var c=p=>groups(p).common;");
const cases=[
 ['unknown',"obj()",1],
 ['partial',"obj(0,1,1)",1],
 ['near-separate',"obj(.12)",0],
 ['known',"(()=>{let p=obj(.12);p.links=[{type:'wall',a:{room:'A',kind:'wall',i:1},b:{room:'B',kind:'wall',i:3},gap:120}];WallThickness.write(p.rooms[0],1,{mm:120});return p})()",1],
 ['door',"(()=>{let p=obj();p.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:1,hinge:'a',swing:'in'}];let z=DoorLink.mirrorOpening(p,'A',0,'B',4,1.2,{reverse:true});if(!z.ok)throw Error(z.error);return p})()",1],
 ['opening-conflict',"(()=>{let p=obj();p.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:1,hinge:'a',swing:'in'}];DoorLink.mirrorOpening(p,'A',0,'B',4,.9);return p})()",0],
 ['passage',"(()=>{let p=obj();p.rooms[0].ops=[{type:'door',passage:true,wall:2,w:.8,h:2,offset:1}];DoorLink.mirrorOpening(p,'A',0,'B',4,1.2);return p})()",1],
 ['ambiguous',"(()=>{let p=obj();p.rooms.push(mk('C',2,3));p.layout.C={...p.layout.B};return p})()",0]
];
for(const [name,expression,count] of cases){
 run('var test='+expression);const before=run('JSON.stringify(test)');
 check(name+' exact common count',run('c(test).length')===count);
 if(name==='partial')check('partial only overlapping 1000 mm',Math.abs(run('c(test)[0].hi-c(test)[0].lo')-1)<1e-8);
 if(name==='unknown')check('unknown thickness is null',run('c(test)[0].th===null'));
 if(name==='known')check('measured 120 mm, no fallback',run('c(test)[0].th===120&&Math.abs(c(test)[0].gap-.12)<1e-8'));
 if(name==='near-separate'||name==='opening-conflict'||name==='ambiguous')check(name+' warning',run('groups(test).commonWarnings.length>0'));
 if(name==='door'||name==='passage'){check(name+' linked aperture once',run('c(test)[0].openings.length===1'));check(name+' original dimensions and receiving offset',run('test.rooms[0].ops[0].w===.8&&test.rooms[1].ops[0].offset===1.2&&test.rooms[1].ops[0].w===.8'));}
 const pages=run('ProDocs.proPages(test)');const overall=pages.find(p=>p.meta.kind==='overall');
 if(name==='unknown')check('PDF legend explicitly unknown',overall.items.some(i=>i.s==='толщина не измерена'));
 if(name==='door')check('PDF door arc only once',overall.items.filter(i=>i.t==='poly'&&i.layer==='OPENINGS'&&i.pts.length===25).length===1);
 if(name==='passage')check('PDF open passage has no leaf/arc',overall.items.every(i=>!(i.t==='poly'&&i.layer==='OPENINGS'&&i.pts.length===25))&&pages.some(p=>p.items.some(i=>i.s==='проём')));
 save(name+'.pdf',await run('ProDocs.proPdfBytes(test)'));save(name+'.dxf',run('planDXF(test)'));save(name+'.json',before);
 check(name+' export does not mutate model',before===run('JSON.stringify(test)'));
}
run("var p2=obj();p2.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:1,hinge:'a',swing:'in'}];var result=DoorLink.mirrorOpening(p2,'A',0,'B',4,1.2,{reverse:true});");
check('mirror hinge and swing reversed',run("result.ok&&result.opening.hinge==='b'&&result.opening.swing==='out'"));
check('same door cannot be transferred twice',run("!DoorLink.mirrorOpening(p2,'A',0,'B',4,1.2).ok&&p2.rooms[1].ops.length===1"));
check('mirror assembly uses link',run("(()=>{delete p2.layout;autoAssemble(p2);return c(p2).length===1})()"));
check('reject out of bounds without creating any opening',run("(()=>{let p=obj();p.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:1}];return !DoorLink.mirrorOpening(p,'A',0,'B',4,2.9).ok&&p.rooms[1].ops.length===0})()"));
check('reject invalid source position without changing receiving room',run("(()=>{let p=obj();p.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:2.8}];return !DoorLink.mirrorOpening(p,'A',0,'B',4,1.2).ok&&p.rooms[1].ops.length===0})()"));
check('reject overlapping receiving opening without overwriting',run("(()=>{let p=obj();p.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:1}];p.rooms[1].ops=[{type:'door',wall:4,w:.8,h:2,offset:1.1}];return !DoorLink.mirrorOpening(p,'A',0,'B',4,1.2).ok&&p.rooms[1].ops.length===1&&p.rooms[1].ops[0].offset===1.1})()"));
check('diagonal input full-width layout class and short meter button',run("(()=>{let h=diagCard28(mk('D',6,7));return h.includes('diag-fields')&&h.includes('diag-input-row')&&h.includes('📏 Замер')&&!h.includes('← дальномер')})()"));
check('actual app has mobile CSS grid rule',html.includes('@media(max-width:600px){.diag-fields{grid-template-columns:minmax(0,1fr)}}')&&html.includes('grid-template-columns:minmax(0,1fr) auto'));
check('engineering guides fixture and pipe distinct',run("(()=>{let r=mk('A',4,3),a=Eng.measureGuide({type:'Ванна',group:'sanitary',surface:'Стена',wallIndex:1},r),b=Eng.measureGuide({type:'Труба',group:'gas',surface:'Стена',wallIndex:1},r);return a.includes('нижнего края')&&a.includes('D</text>')&&b.includes('стояк')&&b.includes('Ø')})()"));

run(`var doseP=obj();doseP.rooms[0].walls[0].engKey='w1';doseP.engineering=[{id:'dose1',markNo:1,room:'A',wallKey:'w1',surface:'Стена',group:'sanitary',type:'Ванна',offset:0,width:.8,depth:.6,sizeH:.6,height:.5}];var baseDose=doseP.engineering[0];`);
check('legacy centre at zero is flagged with exact corner and no mutation',run("Eng.measurementTasks(doseP,baseDose).some(t=>t.field==='offset'&&t.text.includes('угла 1'))&&baseDose.offset===0"));
check('edge zero with width 800 mm is a valid centre at 400 mm',run("(()=>{let e=Eng.normalizeFixtureAnchor({...baseDose,offsetRef:'edge',edgeOffset:0});return e.offset===.4&&e.edgeOffset===0&&Eng.measurementTasks(doseP,e).length===0})()"));
check('edge mode with missing width preserves raw observation and no invented centre',run("(()=>{let e=Eng.normalizeFixtureAnchor({...baseDose,offsetRef:'edge',edgeOffset:.2,width:null});return e.offset===null&&e.edgeOffset===.2&&Eng.measurementTasks(doseP,e).map(t=>t.field).join(',')==='width'})()"));
check('right corner edge mode translates to global centre correctly',run("(()=>{let e=Eng.normalizeFixtureAnchor({...baseDose,end:true,offsetRef:'edge',edgeOffset:0});let a=Eng.anchor(doseP,e);return Math.abs(a.offset-3.6)<1e-9})()"));
check('missing anchor is reported even before element can be rendered',run("(()=>{let e={...baseDose,offset:null,width:null,wallKey:'missing'};doseP.engineering=[e];let q=ProDocs.diagnostics(doseP);return q.measurements.length===1&&q.measurements[0].tasks.some(t=>t.field==='wallIndex')&&q.measurements[0].tasks.some(t=>t.field==='width')})()"));
run("doseP.engineering=[baseDose];var doseBefore=JSON.stringify(doseP)");
check('title directs to full measurement checklist',run("(()=>{let p=ProDocs.proPages(doseP);return p[0].items.some(i=>i.s?.includes('ЧТО ДОЗАМЕРИТЬ'))&&p.at(-1).meta.kind==='measurement-checklist'&&p.at(-1).items.some(i=>i.s?.includes('прибор выходит за границы стены'))})()"));
check('checklist does not modify original JSON',run("JSON.stringify(doseP)===doseBefore"));
check('fully measured equipment omits checklist',run("(()=>{let p=JSON.parse(doseBefore);p.engineering=[Eng.normalizeFixtureAnchor({...p.engineering[0],offsetRef:'edge',edgeOffset:0})];return !ProDocs.proPages(p).some(x=>x.meta.kind==='measurement-checklist')})()"));
check('measureGuide switches to nearest edge',run("Eng.measureGuide({...baseDose,wallIndex:0,offsetRef:'edge'},doseP.rooms[0]).includes('ближнего края прибора')"));
check('many unfinished elements paginate checklist without loss',run("(()=>{let p=JSON.parse(doseBefore);p.engineering=Array.from({length:35},(_,i)=>({...baseDose,id:'d'+i,markNo:i+1,width:null}));let sheets=ProDocs.proPages(p).filter(x=>x.meta.kind==='measurement-checklist');return sheets.length>1&&sheets.flatMap(s=>s.items).filter(i=>i.s?.includes('измерьте ширину вдоль стены')).length===35})()"));
})().catch(e=>{console.error(e);process.exit(1)});
