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
run("DB.settings=fixture.settings;var mk=(id,w,h)=>({id,name:id,walls:[{len:w,t:0},{len:h,t:90},{len:w,t:90},{len:h,t:90}],h:2.7,closed:true,ops:[],points:[],fin:{}});var obj=(gap=0,dy=0,h=3)=>({id:'test',name:'test',rooms:[mk('A',4,3),mk('B',2,h)],layout:{A:{x:0,y:0,rot:0,status:'confirmed'},B:{x:4+gap,y:dy,rot:0,status:'confirmed'}},links:[],doorLinks:[]});var groups=p=>ProDocs.floorModels(p)[0];var c=p=>groups(p).common;");
const cases=[
 ['unknown',"obj()",1],
 ['partial',"obj(0,1,1)",1],
 ['near-separate',"obj(.12)",0],
 ['known',"(()=>{let p=obj(.12);p.links=[{type:'wall',a:{room:'A',kind:'wall',i:1},b:{room:'B',kind:'wall',i:3},gap:120}];WallThickness.write(p.rooms[0],1,{mm:120});return p})()",1],
 ['door',"(()=>{let p=obj();p.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:1,hinge:'a',swing:'in'}];let z=DoorLink.mirrorOpening(p,'A',0,'B',4,1.2,{reverse:true});if(!z.ok)throw Error(z.error);return p})()",1],
 ['opening-conflict',"(()=>{let p=obj();p.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:1,hinge:'a',swing:'in'}];DoorLink.mirrorOpening(p,'A',0,'B',4,.9);return p})()",0],
 ['passage',"(()=>{let p=obj();p.rooms[0].ops=[{type:'door',passage:true,wall:2,w:.8,h:2,offset:1}];DoorLink.mirrorOpening(p,'A',0,'B',4,1.2);return p})()",1],
 ['one-sided-passage',"(()=>{let p=obj();p.rooms[1].ops=[{type:'door',passage:true,wall:4,w:.8,h:2,offset:1.2}];return p})()",1],
 ['one-sided-door',"(()=>{let p=obj();p.rooms[1].ops=[{type:'door',wall:4,w:.8,h:2,offset:1.2,hinge:'a',swing:'in'}];return p})()",1],
 ['one-sided-partial',"(()=>{let p=obj(0,1,1);p.rooms[0].ops=[{type:'door',passage:true,wall:2,w:.8,h:2,offset:1.1}];return p})()",1],
 ['one-sided-near-separate',"(()=>{let p=obj(.12);p.rooms[0].ops=[{type:'door',passage:true,wall:2,w:.8,h:2,offset:1}];return p})()",0],
 ['one-sided-measured',"(()=>{let p=obj(.12);p.links=[{type:'wall',a:{room:'A',kind:'wall',i:1},b:{room:'B',kind:'wall',i:3},gap:120}];WallThickness.write(p.rooms[0],1,{mm:120});p.rooms[0].ops=[{type:'door',passage:true,wall:2,w:.8,h:2,offset:1}];return p})()",1],
 ['one-sided-wrong-link',"(()=>{let p=obj();p.rooms.push(mk('C',2,3));p.layout.C={x:8,y:0,rot:0,status:'confirmed'};p.rooms[0].ops=[{type:'door',passage:true,wall:2,w:.8,h:2,offset:1}];DoorLink.mirrorOpening(p,'A',0,'C',4,1.2);return p})()",0],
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
 if(name.startsWith('one-sided-')&&count===1)check(name+' one observed aperture, no false warning',run('c(test)[0].openings.length===1&&c(test)[0].openings[0].oneSided&&groups(test).commonWarnings.length===0'));
 if(name==='one-sided-wrong-link')check('wrong link requires explicit correction',run("groups(test).commonWarnings.some(s=>s.includes('связан с другой стеной'))"));
 if(name==='one-sided-near-separate'||name==='one-sided-wrong-link')check(name+' requires verification',run('groups(test).commonWarnings.length>0'));
 const derived=run("Array.from(ProDocs.derivedOpeningMap(test).values()).flat()");
 check(name+' derived aperture only for proven one-sided joint',derived.length===(name.startsWith('one-sided-')&&count===1?1:0));
 if(derived.length){check(name+' derived aperture dimensions',Math.abs(derived[0].w-.8)<1e-8&&derived[0].h===2);
  check(name+' receiving aperture leaves stored room untouched',run("(()=>{const m=ProDocs.derivedOpeningMap(test);return [...m].every(([id,ops])=>test.rooms.find(r=>r.id===id).ops.length===0&&ProDocs.renderOpenings(test,test.rooms.find(r=>r.id===id),m).length===ops.length)})()"));
 }
 const pages=run('ProDocs.proPages(test)');const overall=pages.find(p=>p.meta.kind==='overall');
 if(name.startsWith('one-sided-')&&count===1)check(name+' drawing identifies one-side measurement',overall.items.some(i=>i.s?.includes('по одному замеру')));
 if(name==='one-sided-wrong-link')check('warnings only in private checklist',pages.every(p=>p.meta.kind!=='measurement-checklist')&&run('ProDocs.measurementReportPages(test).length>0'));
 if(name==='unknown')check('PDF legend explicitly unknown',overall.items.some(i=>i.s==='толщина не измерена'));
 if(name==='door')check('PDF door arc only once',overall.items.filter(i=>i.t==='poly'&&i.layer==='OPENINGS'&&i.pts.length===25).length===1);
 if(name==='passage')check('PDF open passage has no leaf/arc',overall.items.every(i=>!(i.t==='poly'&&i.layer==='OPENINGS'&&i.pts.length===25))&&pages.some(p=>p.items.some(i=>i.s==='проём')));
 save(name+'.pdf',await run('ProDocs.proPdfBytes(test)'));save(name+'.dxf',run('planDXF(test)'));save(name+'.json',before);
 check(name+' export does not mutate model',before===run('JSON.stringify(test)'));
}
check('shared wall and corner contacts are not overlapping interiors',run("(()=>{const A=[[0,0],[4,0],[4,3],[0,3]],B=[[4,0],[6,0],[6,3],[4,3]],C=[[4,3],[6,3],[6,4],[4,4]];return !polyOverlap(A,B)&&!polyOverlap(A,C)&&!polyOverlap(A,B.slice().reverse())})()"));
check('rotated and floating-point wall contacts not overlapping',run("(()=>{const A=[[0,0],[4,0],[4,3],[0,3]],B=[[4+1e-15,0],[6,0],[6,3],[4-1e-15,3]],r=rotFn(37);return !polyOverlap(A.map(r),B.map(r))})()"));
check('overlap still detected for identical, contained, crossing, aligned rooms',run("(()=>{const A=[[0,0],[4,0],[4,3],[0,3]],B=[[2,0],[6,0],[6,3],[2,3]],C=[[1,1],[2,1],[2,2],[1,2]],D=[[1,-1],[2,-1],[2,4],[1,4]];return [A,A.slice().reverse(),B,C,D].every(p=>polyOverlap(A,p))})()"));
check('confirmed manual joint clears false unlinked warning without changing saved flags',run("(()=>{const p=obj();p.layout.B.unlinked=1;return layoutReport(p).length===0&&p.layout.B.unlinked===1&&apartmentPlan(p).includes('План подтверждён')&&!apartmentPlan(p).includes('B ✓ ⚠')})()"));
check('separate confirmed rooms still require a link',run("layoutReport(obj(1)).some(v=>v.kind==='unlinked')"));
check('real conflict displayed in plan report',run("(()=>{const p=obj();p.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:1}];DoorLink.mirrorOpening(p,'A',0,'B',4,.9);return layoutReport(p).some(v=>v.kind==='common'&&v.msg.includes('Требует привязки'))})()"));
run(`var wronglyLinked=()=>{let p=obj();p.rooms.push(mk('C',4,3),mk('D',2,3));p.layout.C={x:6,y:0,rot:0,status:'confirmed'};p.layout.D={x:10,y:0,rot:0,status:'confirmed'};p.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:1}];let link=DoorLink.mirrorOpening(p,'A',0,'C',2,1);if(!link.ok)throw Error(link.error);return p};`);
check('wrong link safely excluded only when both doors have different proven neighbours',run(`(()=>{let p=wronglyLinked(),before=JSON.stringify(p),v=groups(p);return v.doorCorrections.length===1&&v.doorCorrections[0].a.neighbor==='B'&&v.doorCorrections[0].b.neighbor==='D'&&v.common.length===3&&v.commonWarnings.length===0&&layoutReport(p).length===0&&JSON.stringify(p)===before})()`));
check('automatic output exactly matches manually unlinked DXF and sheet primitives',run(`(()=>{let p=wronglyLinked(),q=JSON.parse(JSON.stringify(p));q.doorLinks=[];return JSON.stringify(ProDocs.proPages(p))===JSON.stringify(ProDocs.proPages(q))&&String(planDXF(p))===String(planDXF(q))&&ProDocs.estimateCSV(p)===ProDocs.estimateCSV(q)})()`));
check('unconfirmed placement cannot authorize automatic unlink',run(`(()=>{let p=wronglyLinked();p.layout.D.status='draft';return groups(p).doorCorrections.length===0&&groups(p).commonWarnings.length>0})()`));
check('nearby but not joined wall cannot authorize automatic unlink',run(`(()=>{let p=wronglyLinked();p.layout.D.x+=.12;return groups(p).doorCorrections.length===0})()`));
check('competing neighbours prohibit automatic correction',run(`(()=>{let p=wronglyLinked();p.rooms.push(mk('E',2,3));p.layout.E={...p.layout.D};return groups(p).doorCorrections.length===0})()`));
check('correct link remains linked',run(`(()=>{let p=obj();p.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:1}];DoorLink.mirrorOpening(p,'A',0,'B',4,1.2);return groups(p).doorCorrections.length===0&&groups(p).common.length===1})()`));
check('confirmation saves only the link correction and keeps a reversible audit record',run(`(()=>{let p=wronglyLinked();DB.projects=[p];R.pid=p.id;DoorLink.ensureUids(p);WallThickness.ensureUids(p);let r=JSON.stringify(p.rooms),layout=JSON.stringify(p.layout),link=JSON.stringify(p.doorLinks[0]);let fixed=saveCheckedPlan(p,true);return fixed?.length===1&&p.doorLinks.length===0&&JSON.stringify(p.doorLinkCorrections[0].link)===link&&JSON.stringify(p.rooms)===r&&JSON.stringify(p.layout)===layout&&saveCheckedPlan(p).length===0})()`));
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
check('no diagnostics on drawings, private actionable checklist',run("(()=>{let p=ProDocs.proPages(doseP),q=ProDocs.measurementReportPages(doseP);return !p[0].items.some(i=>i.s?.includes('Предварительный обмер'))&&p[0].items.some(i=>i.s?.includes('0,9–1,2 м'))&&!p.some(s=>s.meta.kind==='measurement-checklist'||s.items.some(i=>i.s?.includes('прибор выходит за границы стены')))&&q.at(-1).items.some(i=>i.s?.includes('прибор выходит за границы стены'))})()"));
check('checklist does not modify original JSON',run("JSON.stringify(doseP)===doseBefore"));
check('fully measured equipment omits checklist',run("(()=>{let p=JSON.parse(doseBefore);p.engineering=[Eng.normalizeFixtureAnchor({...p.engineering[0],offsetRef:'edge',edgeOffset:0})];return !ProDocs.measurementReportPages(p).length})()"));
check('pinned plan has all selectable walls and highlights selected one',run("(()=>{const s=Eng.roomPlanPreview({...baseDose,wallIndex:1,surface:'Стена',end:false},doseP.rooms[0]);return s.includes('Стена 2 · от угла 2')&&s.includes('aria-pressed=\"true\"')&&(s.match(/data-eng-wall=/g)||[]).length===4})()"));
check('pinned plan for missing room has actionable hint',run("Eng.roomPlanPreview({},null).includes('Выберите помещение')"));
check('measureGuide switches to nearest edge',run("Eng.measureGuide({...baseDose,wallIndex:0,offsetRef:'edge'},doseP.rooms[0]).includes('ближнего края прибора')"));
check('many unfinished elements paginate checklist without loss',run("(()=>{let p=JSON.parse(doseBefore);p.engineering=Array.from({length:35},(_,i)=>({...baseDose,id:'d'+i,markNo:i+1,width:null}));let sheets=ProDocs.measurementReportPages(p);return sheets.length>1&&sheets.flatMap(s=>s.items).filter(i=>i.s?.includes('измерьте ширину вдоль стены')).length===35})()"));
run(`var boxProject=(()=>{let p=obj(),r=p.rooms[0];r.hv=[2680,2745,2700,2710];r.walls.forEach((w,i)=>w.engKey='boxwall'+i);let mkBox=(id,type,i,mode,position,edge,width,depth,h,height)=>({id,markNo:Number(id.slice(1)),room:r.id,group:'other',type,surface:'Стена',wallKey:'boxwall'+i,boxMode:mode,boxPosition:position,offsetRef:'edge',edgeOffset:edge,width,depth,sizeH:h,height});p.engineering=[mkBox('b1','Короб вертикальный',0,'full','corner',0,.4,.3,null,null),mkBox('b2','Короб горизонтальный',1,'ceiling','offset',.5,1.8,.25,.25,null),mkBox('b3','Фальшкороб вертикальный',2,'full','offset',.2,.3,.2,null,null),mkBox('b4','Фальшкороб горизонтальный',3,'measured','offset',.2,1.2,.25,.7,.1)];r.ops=[{type:'door',wall:1,w:.9,h:2,offset:1}];return p})();`);
check('3D both wall faces have an actual 800mm opening with lintel',run(`(()=>{let p=obj();p.rooms[0].ops=[{type:'door',passage:true,wall:2,w:.8,h:2,offset:1}];UI.v3fin=true;const grp=new THREE.Group();build3d27(THREE,p,grp);const walls=grp.children.filter(m=>m.geometry?.type==='BoxGeometry'&&Math.abs(m.geometry.parameters.depth-.1)<1e-9&&Math.abs(m.position.x-4)<.051);return [-.05,.05].every(dx=>walls.some(m=>Math.abs(m.position.x-4-dx)<1e-6&&Math.abs(m.position.z-1.4)<1e-6&&Math.abs(m.geometry.parameters.width-.8)<1e-6&&Math.abs(m.position.y-m.geometry.parameters.height/2-2)<1e-6)&&!walls.some(m=>Math.abs(m.position.x-4-dx)<1e-6&&Math.abs(m.position.z-1.4)<m.geometry.parameters.width/2-1e-6&&m.position.y-m.geometry.parameters.height/2<1.99))})()`));
check('IFC derives both voids but no extra door',run(`(()=>{let p=obj();p.rooms[0].ops=[{type:'door',wall:2,w:.8,h:2,offset:1}];let s=new TextDecoder().decode(planIFC(p));return (s.match(/=IFCOPENINGELEMENT[(]/g)||[]).length===2&&(s.match(/=IFCDOOR[(]/g)||[]).length===1})()`));
check('four box presets and explanatory edge diagram',run(`Eng.pipeButtons.filter(e=>Eng.isBox(e)).length===4&&Eng.measureGuide({...boxProject.engineering[0],wallIndex:0},boxProject.rooms[0]).includes('1 = 0')`));
check('box width limit uses selected wall length minus offset',run(`(()=>{let e=boxProject.engineering[1],r=boxProject.rooms[0],l=Eng.boxLimits(e,r,1);return l.length===3000&&l.max===2500&&l.remaining===700&&Eng.boxLimits({...e,width:2.6},r,1).remaining===-100})()`));
check('box drag from either corner constrained to available wall',run(`(()=>{let e=boxProject.engineering[1],r=boxProject.rooms[0];return Eng.boxDragWidth(e,r,1,2200)===1700&&Eng.boxDragWidth(e,r,1,4000)===2500&&Eng.boxDragWidth({...e,end:true},r,1,800)===1700&&Eng.boxDragWidth({...e,end:true},r,1,-100)===2500})()`));
check('box plan has resize handle, exact max and ceiling guide',run(`(()=>{let e={...boxProject.engineering[1],wallIndex:1},r=boxProject.rooms[0];return Eng.roomPlanPreview(e,r).includes('data-box-resize')&&Eng.measureGuide(e,r).includes('введите 300, не 2400')&&Eng.measureGuide({...e,boxMode:'measured'},r).includes('Верх получится 700')})()`));
check('corner, offset, ceiling and false boxes valid without guessed dimensions',run(`boxProject.engineering.every(e=>Eng.measurementTasks(boxProject,e).length===0&&Eng.boxFootprint(boxProject,e)?.length===4)`));
check('corner starts exactly at origin; second edge offset accounts for width',run(`(()=>{let p=boxProject,e=p.engineering[0],q=Eng.boxFootprint(p,e),v=Eng.normalizeForRoom(e,p.rooms[0]);return Math.abs(v.offset-.2)<1e-9&&Math.hypot(...q[0])<1e-9&&Math.abs(v.sizeH-2.68)<1e-9})()`));
check('end corner is mirrored, not moved',run(`(()=>{let p=boxProject,e={...p.engineering[0],end:true},q=Eng.boxFootprint(p,e);return q&&Math.abs(q[1][0]-4)<1e-9&&Math.abs(q[0][0]-3.6)<1e-9})()`));
check('box going beyond the room produces an explicit measurement task',run(`(()=>{let e={...boxProject.engineering[0],depth:4};return Eng.boxFootprint(boxProject,e)===null&&Eng.measurementTasks(boxProject,e).some(t=>t.field==='depth')})()`));
check('pipe edge, bottom and wall clearance preserve measured values',run(`(()=>{let e=Eng.normalizeFixtureAnchor({group:'water',type:'ХВС',surface:'Стена',offsetRef:'edge',edgeOffset:.23,heightEdge:.1,diameter:.04});let v=Eng.normalizeFixtureAnchor({...e,route:'vertical',pipeEdge:.02});return Math.abs(e.offset-.25)<1e-9&&Math.abs(e.height-.12)<1e-9&&Math.abs(v.pipeAxis-.04)<1e-9&&e.edgeOffset===.23})()`));
check('unknown outside diameter never invents an axis',run(`Eng.normalizeFixtureAnchor({group:'gas',type:'Труба',surface:'Стена',offsetRef:'edge',edgeOffset:.23,pipeEdge:.02}).offset===null`));
check('old stored centre coordinates remain unchanged',run(`(()=>{let e={group:'water',type:'ХВС',surface:'Стена',offset:.25,height:.12,diameter:.04};return JSON.stringify(Eng.normalizeFixtureAnchor(e))===JSON.stringify(e)})()`));
check('door leaf input is separate from aperture and optional',run(`(()=>{let r=boxProject.rooms[0],sel={src:'op',i:0};return fields28(r,sel).some(x=>x[0]==='leafW')&&val28(r,sel,'leafW')===null&&set28(r,sel,'leafW',.8)&&val28(r,sel,'leafW')===.8&&r.ops[0].w===.9&&!set28(r,sel,'leafW',1)})()`));
check('box export uses floor/ceiling geometry, overhead dashed lines, opening leaf table',run(`(()=>{let p=boxProject,m=ProDocs.proRoomInput(p.rooms[0],p),pages=ProDocs.proPages(p);return m.points.filter(ProSheets.isBox).length===4&&m.points.every(e=>e.boxValid)&&pages.some(s=>s.items.some(i=>i.layer==='ENGINEERING'&&i.dash))&&pages.some(s=>s.items.some(i=>i.s==='Полотно'))&&!ProDocs.diagnostics(p).measurements.length})()`));
const boxBefore=run('JSON.stringify(boxProject)');save('boxes.pdf',await run('ProDocs.combinedPdfBytes(boxProject)'));save('boxes.dxf',run('planDXF(boxProject)'));save('boxes.json',boxBefore);save('boxes.csv',run('ProDocs.engineeringCSV(boxProject)'));check('box and edge export non-mutating',run('JSON.stringify(boxProject)')===boxBefore);
save('boxes.ifc',run('planIFC(boxProject)'));
check('IFC contains four surveyed boxes and door leaf metadata',run("(()=>{let s=new TextDecoder().decode(planIFC(boxProject));return s.split('IFCBUILDINGELEMENTPROXY(').length===5&&s.includes('MeasuredLeafWidth')})()"));
})().catch(e=>{console.error(e);process.exit(1)});
