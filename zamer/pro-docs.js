/* Обмерная документация «Замер»: вкладка «Документация», высоты по углам, экспорт PDF/DXF/IFC/SVG/JSON/CSV/ZIP.
   Надстраивается над приложением отдельным файлом, index.html почти не меняется.
   Важно: состояние приложения объявлено через const/let, поэтому обращаемся к нему по именам,
   а не через window (иначе получаем undefined). Доступ проверяем через typeof. */
(function () {
  'use strict';
  const RELEASE='3.8.9-web-20261230.1';
  // The recorded room schema has no survey-line height. Do not claim a norm or a measured value.
  const MEASURE_SCOPE_NOTES=['Площади рассчитаны по нанесённым контурам.','Высота линии замера в проекте не указана.'];
  const has = n => { try { return typeof eval(n) !== 'undefined'; } catch (e) { return false; } };
  const call = (n, ...a) => { try { return typeof eval(n) === 'function' ? eval(n)(...a) : null; } catch (e) { return null; } };

  const app = () => call('P');
  const curRoom = () => call('RM');
  const state = () => (has('R') ? eval('R') : {});
  const ui = () => (has('UI') ? eval('UI') : {});
  const settings = () => (has('DB') && DB.settings ? DB.settings : {});
  const doSave = () => call('save');
  const doRender = () => call('render');
  const doToast = m => call('toast', m);
  const doEsc = s => { const v = call('esc', s); return v == null ? String(s == null ? '' : s) : v; };
  const doGeo = r => call('geo', r) || { closed: false, floor: 0, perim: 0 };
  const doPlanPts = r => call('planPts', r) || { pts: [], segments: [] };

  /* Углы помещения: planPts отдаёт на одну точку больше (замыкающую), поэтому берём ровно
     столько, сколько стенных сегментов. */
  function corners(r) {
    const shape = doPlanPts(r), segs = shape.segments || [];
    const n = segs.length || (r.walls || []).length || Math.max(0, (shape.pts || []).length - 1);
    return { pts: (shape.pts || []).slice(0, n), segments: segs.slice(0, n), n };
  }

  /* ---------- высоты по углам ---------- */
  function proHeights(r) { return measuredCornerHeights(r); }
  function proSetHeights(r,arr) {
    if(!arr.length||arr.some(v=>!Number.isFinite(Number(v))||Number(v)<500||Number(v)>15000))throw Error('Высоты должны быть 500–15000 мм');
    r.hv=arr.map(v=>Math.round(Number(v)));r.hpts=r.hpts||{};r.hv.forEach((v,i)=>r.hpts['c'+(i+1)]=v/1000);
    if(r.hv.length)r.h=r.hv.reduce((a,b)=>a+b,0)/r.hv.length/1000;return r.hv;
  }
  function proGeometry(r) {
    const pts=corners(r).pts,diagonals=[];
    for(const [key,value] of Object.entries(r.diag||{})){const [a,b]=key.split('-').map(x=>Number(x)-1);
      if(!pts[a]||!pts[b]||!Number.isFinite(Number(value)))continue;
      const residual=Math.abs(Math.hypot(pts[a][0]-pts[b][0],pts[a][1]-pts[b][1])-Number(value));
      diagonals.push({a,b,value:Number(value),residual,conflict:residual>DIAG_TOL});
    }
    const gap=Math.round(Math.max(0,...diagonals.map(d=>d.residual))*1000);return {ok:!diagonals.some(d=>d.conflict),gap,diagonals};
  }
  // Derived lengths are not observations and must never be written to r.diag.
  function drawingDiagonals(r) {
    const measured=proGeometry(r).diagonals, pts=corners(r).pts;
    if(!doGeo(r).closed)return measured;
    const plan=diagPlan(r);
    for(const [a1,b1] of [...plan.need,...plan.check]){
      const a=a1-1,b=b1-1;
      if(!pts[a]||!pts[b]||measured.some(d=>d.a===a&&d.b===b||d.a===b&&d.b===a))continue;
      measured.push({a,b,value:Math.hypot(pts[a][0]-pts[b][0],pts[a][1]-pts[b][1]),calculated:true,conflict:false,residual:0});
    }
    return measured;
  }
  function proRoomInput(r,p) {
    const m=calculateRoomMetrics(r),shape=corners(r),pts=shape.pts;
    const measured=v=>v==null||v===''||!Number.isFinite(Number(v))?null:Number(v);
    const edges=shape.segments.map((e,i)=>{const th=WallThickness.read(r,i);return {...e,len:e.length,thickness:th?.mm>0?th.mm/1000:.2,measured:!!(th?.mm>0)}});
    // Radiators are wall objects in the original schema, not room.points.
    // Keep actual offset, length, height and floor clearance; unknown depth is schematic.
    const radiators=(Array.isArray(r.rads)?r.rads:[]).map((rd,i)=>{
      const edge=Number(rd.wall)-1,w=measured(rd.w),h=measured(rd.h),offset=measured(rd.offset),bottom=measured(rd.y),depth=measured(rd.depth);
      const e=edges[edge],valid=!!(e&&w>0&&offset!=null&&offset>=0&&offset+w<=e.len+.001);
      const hv=proHeights(r),hAt=t=>(hv[edge]+(hv[(edge+1)%hv.length]-hv[edge])*t)/1000,topOk=valid&&bottom!=null&&bottom>=0&&h>0&&bottom+h<=Math.min(hAt(offset/e.len),hAt((offset+w)/e.len))+.002;
      return {id:rd.id,mark:'Р-'+(i+1),edge,w,h,offset,bottom,depth:depth>0?depth:.09,depthMeasured:depth>0,valid,topOk};
    });
    const lis=m.signedArea>0,reveals=SurveyDetail.blocks(r.ops,edges,lis);
    const points=(r.points||[]).map((pt,i)=>{const edge=pt.wall==null?null:Number(pt.wall)-1,v=SurveyDetail.isElectric(pt)?SurveyDetail.electric(pt,edges[edge]?.len||0,lis,Math.min(...proHeights(r))/1000):null;
      return {...pt,mark:'Т-'+(i+1),edge,x:measured(pt.x),y:measured(pt.y),offset:v&&!v.legacy?(v.ok?v.center:null):measured(pt.offset),height:v&&!v.legacy?(v.ok?v.centerHeight:null):measured(pt.height??pt.h),electric:v};});
    for(const raw of p?.engineering||[]){
      if(raw.room!==r.id)continue;
      const e=Eng.normalizeForRoom(raw,r,undefined,p);
      if(Eng.isBox(e))e.boxValid=!!Eng.boxFootprint(p,e);if(Eng.isHorizontal(e))e.pipeValid=!!Eng.horizontalSegment(p,e);
      const wi=(r.walls||[]).findIndex(w=>w.engKey&&w.engKey===e.wallKey),seg=edges[wi];
      if(e.surface==='Стена'&&seg&&e.offset!=null)points.push({...e,mark:'И-'+String(e.markNo||e.id).padStart(3,'0'),edge:wi,offset:e.end?seg.len-e.offset:Number(e.offset),riserOffset:measured(e.riserOffset)==null?null:e.end?seg.len-e.riserOffset:Number(e.riserOffset),height:measured(e.height)});
      else if(e.x!=null&&e.y!=null)points.push({...e,mark:'И-'+String(e.markNo||e.id).padStart(3,'0'),edge:null,x:Number(e.x),y:Number(e.y),height:measured(e.height)});
    }
    return {id:r.id,name:r.name||'Помещение',number:(p?.rooms||[]).indexOf(r)+1,pts,edges,sign:Math.sign(m.signedArea)||1,metrics:{area:m.area,perimeter:m.perimeter},heights:proHeights(r),levels:ProSheets.levelSurvey(r),hM:Number(r.h)||2.7,floorZmm:r.floorZmm,
      diagonals:drawingDiagonals(r),columns:r.columns||[],radiators,reveals,openings:(r.ops||[]).map((o,i)=>{const edge=Number(o.wall)-1,v=reveals.find(v=>v.grp===o.grp),member=v?.ok?v.members.find(x=>x.type===o.type):null,w=member?.w??measured(o.w),L=edges[edge]?.len;return {...o,index:i,edge,w,h:measured(o.h),offset:member?.offset??measured(o.offset)??(L-w)/2,sill:measured(o.sill)}}).filter(o=>!reveals.some(v=>v.grp===o.grp&&!v.ok)),points};
  }
  const proProject = p => ({
    name: p.name || 'Объект', client: p.client || '', date: p.date || '',
    master: settings().master || '', company: settings().company || '',
  });
  const proRooms = p => (p.rooms || []).filter(r => doGeo(r).closed);

  /* Work on a snapshot: export never changes saved placements. */
  function floorModels(p){
    const q=JSON.parse(JSON.stringify(p));
    // Include a uniquely aligned draft pair as drawing evidence only. Raw
    // doorLinks retain their independent legacy repair semantics.
    if(typeof aptVisibleLinks==='function'){
      const known=new Set(aptExplicitLinks(p).map(aptLinkKey));
      q.links=[...(q.links||[]),...aptVisibleLinks(p).filter(l=>!known.has(aptLinkKey(l))&&(p.layout?.[l.a.room]?.status!=='confirmed'||p.layout?.[l.b.room]?.status!=='confirmed'))];
    }
    // roomGlobal uses the same draft placement as the editor for an unplaced room.
    // Never run assembly here: it can replace existing confirmed transforms.
    return roomsByFloor(q).map(g=>{
      const entries=g.rooms.filter(r=>doGeo(r).closed).map(r=>({r,room:proRoomInput(r,q),G:roomGlobal(q,r)}));
      for(const a of entries){
        a.parts=a.room.edges.map(()=>[]);a.skip=new Set();
        for(let i=0;i<a.room.edges.length;i++){
          const e=a.room.edges[i];if(e.curve)continue;
          const A=a.G(e.at(0)),B=a.G(e.at(1)),L=e.len,u=[(B[0]-A[0])/L,(B[1]-A[1])/L],n=[u[1]*a.room.sign,-u[0]*a.room.sign];
          for(const b of entries){if(a===b)continue;for(const f of b.room.edges){if(f.curve)continue;
            const C=b.G(f.at(0)),D=b.G(f.at(1)),v=[(D[0]-C[0])/f.len,(D[1]-C[1])/f.len];
            const gap=(C[0]-A[0])*n[0]+(C[1]-A[1])*n[1];if(u[0]*v[0]+u[1]*v[1]>-.999||gap<.035||gap>.6)continue;
            const t=P=>((P[0]-A[0])*u[0]+(P[1]-A[1])*u[1])/L,lo=Math.max(0,Math.min(t(C),t(D))),hi=Math.min(1,Math.max(t(C),t(D)));
            if(hi-lo>.01)a.parts[i].push({lo,hi,gap});
          }}
        }
        for(const link of q.links||[])if(link.type==='door'&&link.b?.room===a.r.id&&entries.some(b=>b.r.id===link.a?.room))a.skip.add(link.b.i);
        a.options={thickness:(i,t)=>{const shared=a.parts[i].find(z=>t>z.lo-1e-8&&t<z.hi+1e-8);return shared?shared.gap/2:a.room.edges[i].thickness},breaks:i=>a.parts[i].flatMap(z=>[z.lo,z.hi]),skipDoor:o=>a.skip.has(o.index)};
      }
      return resolveDoorLinks({entries,name:g.f?.name||'Этаж',draft:entries.some(a=>q.layout[a.r.id]?.status!=='confirmed')},q);
    }).filter(g=>g.entries.length);
  }
  /* A confirmed layout can disprove a door relationship without changing the
     survey. Suppress it only if BOTH measured apertures independently belong
     to unique accepted joints with DIFFERENT neighbouring rooms. A missing
     offset, width/position conflict on the same wall, draft or competing
     neighbour is never an automatic repair. */
  function resolveDoorLinks(group,p){
    const links=p.doorLinks||[], corrections=[];
    let current=commonWalls(group,p),active=links.slice();
    current.doorCorrections=corrections;
    if(group.draft||!links.length)return current;
    const entries=group.entries,ids=new Set(entries.map(e=>e.r.id));
    if(entries.some((a,i)=>entries.slice(i+1).some(b=>polyOverlap(roomWorldPts(p,a.r),roomWorldPts(p,b.r)))))return current;
    const targets=(model,ref)=>model.common.flatMap(j=>j.openings.flatMap(o=>{
      const a=j.a.a.r.id,b=j.b.a.r.id;
      return o.oneSided
        ? ((o.sourceRid===ref.room.id&&o.o.index===ref.i)?[o.sourceRid===a?j.b:j.a]:[])
        : a===ref.room.id&&(o.aIndex??o.o.index)===ref.i?[j.b]:b===ref.room.id&&(o.bIndex??o.other?.index)===ref.i?[j.a]:[];
    }));
    const proof=(model,a,b)=>{
      const A=targets(model,a),B=targets(model,b);
      return A.length===1&&B.length===1&&A[0].a.r.id!==b.room.id&&B[0].a.r.id!==a.room.id
        ? {a:{room:a.room.name,wall:a.op.wall,neighbor:A[0].a.r.name},b:{room:b.room.name,wall:b.op.wall,neighbor:B[0].a.r.name}}:null;
    };
    // Each trial retains every other link. Revalidate all accepted repairs
    // together in the last model, so one removal cannot invalidate another.
    for(const link of links){
      const a=DoorLink.findOpening(p,link.a),b=DoorLink.findOpening(p,link.b);
      if(!link.id||!a||!b||!ids.has(a.room.id)||!ids.has(b.room.id)||a.room.id===b.room.id)continue;
      if(targets(current,a).some(s=>s.a.r.id===b.room.id)&&targets(current,b).some(s=>s.a.r.id===a.room.id))continue;
      const trial=active.filter(l=>l!==link);
      current=commonWalls(group,{...p,doorLinks:trial});
      const valid=proof(current,a,b);
      if(valid&&corrections.every(c=>proof(current,DoorLink.findOpening(p,c.link.a),DoorLink.findOpening(p,c.link.b)))){
        active=trial;corrections.push({link,...valid});
      }else current=commonWalls(group,{...p,doorLinks:active});
    }
    current.doorCorrections=corrections;
    return current;
  }
  const automaticDoorCorrections=p=>floorModels(p).flatMap(g=>g.doorCorrections||[]);
  /* Overall plan only. Resolve straight common faces in world coordinates.
     Nonzero gaps need a real relationship, never a distance-only inference.
     A unique exact coincident boundary is geometric evidence, not a thickness.
     Keep input placements and measurements untouched. */
  function commonWalls(group,p){
    const E=.001, TOL=.002, S=ProSheets, sides=[],warnings=[],flags=[],pairs=[],evidence=new Map(),usedEvidence=new Set();
    const dot=(a,b)=>a[0]*b[0]+a[1]*b[1],sub=(a,b)=>[a[0]-b[0],a[1]-b[1]],add=(a,b,t)=>[a[0]+b[0]*t,a[1]+b[1]*t];
    const key=(rid,i)=>rid+'|'+i, pairKey=(a,b)=>[a,b].sort().join('~');
    const warn=s=>{if(!warnings.includes(s))warnings.push(s)};
    const openingPartners=new Map();
    const refKey=(rid,i)=>rid+'|'+i;
    const mark=(a,b,door)=>{if(!a||!b||a===b)return;const k=pairKey(a,b),v=evidence.get(k)||{doors:[]};if(door){
      v.doors.push(door);
      for(const [x,y] of [[door.a,b],[door.b,a]]){const ref=refKey(x.rid,x.i),set=openingPartners.get(ref)||new Set();set.add(y);openingPartners.set(ref,set);}
    }evidence.set(k,v)};
    const linkedElsewhere=(side,o,other)=>{const partners=openingPartners.get(refKey(side.a.r.id,o.index));return !!partners&&([...partners].some(k=>k!==other.k));};
    const opName=(side,o)=>side.a.r.name+' · '+(o.type==='window'?'окно':o.passage?'проём':'дверь')+' №'+(o.index+1)+' ('+Math.round(o.w*1000)+'×'+Math.round(o.h*1000)+' мм)';
    const wallKey=(rid,i)=>key(rid,i);
    const opKey=(rid,i)=>{const r=p.rooms.find(r=>r.id===rid),o=r?.ops?.[i];return o?key(rid,Number(o.wall)-1):null};
    for(const l of p.links||[]){const a=l.a,b=l.b;if(!a||!b)continue;
      const op=l.type==='door'||l.type==='balcony';
      mark(op?opKey(a.room,a.i):wallKey(a.room,a.i),op?opKey(b.room,b.i):wallKey(b.room,b.i),op?{a:{rid:a.room,i:a.i},b:{rid:b.room,i:b.i},balcony:l.type==='balcony'}:null);}
    for(const l of p.doorLinks||[]){const a=DoorLink.findOpening(p,l.a),b=DoorLink.findOpening(p,l.b);if(a&&b)mark(opKey(a.room.id,a.i),opKey(b.room.id,b.i),{a:{rid:a.room.id,i:a.i},b:{rid:b.room.id,i:b.i}});}
    for(const l of p.wallShares||[]){const a=WallThickness.findWall(p,l.a),b=WallThickness.findWall(p,l.b);if(a&&b)mark(key(a.room.id,a.i),key(b.room.id,b.i));}
    for(const a of group.entries){
      a.common=a.room.edges.map(()=>[]);a.near=a.room.edges.map(()=>[]);
      for(const [i,e] of a.room.edges.entries()){
        if(e.curve||e.len<E)continue;
        const A=a.G(e.at(0)),B=a.G(e.at(1)),L=Math.hypot(...sub(B,A)),u=sub(B,A).map(v=>v/L),n=[u[1]*a.room.sign,-u[0]*a.room.sign];
        sides.push({a,i,A,B,L,u,n,k:key(a.r.id,i),th:WallThickness.read(a.r,i).mm,ops:S.openingIntervals(a.room,i)});
      }
    }
    const cut=(s,lo,hi)=>s.a.near[s.i].push([lo/s.L,hi/s.L]);
    for(let i=0;i<sides.length;i++)for(let j=i+1;j<sides.length;j++){
      const a=sides[i],b=sides[j];if(a.a===b.a)continue;
      const k=pairKey(a.k,b.k),ev=evidence.get(k),along=q=>dot(sub(q,a.A),a.u),back=q=>dot(sub(q,b.A),b.u);
      const gap=dot(sub(b.A,a.A),a.n),g2=dot(sub(b.B,a.A),a.n);
      if(dot(a.n,b.n)>-.999999||Math.abs(gap-g2)>E)continue;
      const lo=Math.max(0,Math.min(along(b.A),along(b.B))),hi=Math.min(a.L,Math.max(along(b.A),along(b.B)));
      if(hi-lo<E||gap< -E||gap>1.001)continue;
      const pt=t=>add(a.A,a.u,t),blo=Math.max(0,Math.min(back(pt(lo)),back(pt(hi)))),bhi=Math.min(b.L,Math.max(back(pt(lo)),back(pt(hi))));
      if(gap<=.4||ev){cut(a,lo,hi);cut(b,blo,bhi);}
      const label=a.a.r.name+' (стена '+(a.i+1)+') / '+b.a.r.name+' (стена '+(b.i+1)+')';
      const flag=reason=>{warn(label+': '+reason+'Требует привязки');flags.push({q:add(pt((lo+hi)/2),a.n,gap/2),label});};
      // Near but separate: do not unite without a link or exact incidence.
      if(!ev&&Math.abs(gap)>E){if(gap<=.4)flag('');continue;}
      if(ev)usedEvidence.add(k);
      const m=[a.th,b.th].filter(x=>x!=null);
      if(m.length===2&&Math.abs(m[0]-m[1])>1||m.length&&Math.abs(gap*1000-m[0])>2){
        flag('конфликт толщины / положения; ');continue;}
      const ap=a.ops.filter(o=>o.t1*a.L>lo+E&&o.t0*a.L<hi-E);
      const bp=b.ops.filter(o=>{const x=along(add(b.A,b.u,o.t0*b.L)),y=along(add(b.A,b.u,o.t1*b.L));return Math.max(x,y)>lo+E&&Math.min(x,y)<hi-E});
      const openings=[],seen=new Set();let bad=false;
      // A unique coincident boundary plus a measured aperture on one face is
      // not a contradiction. Derive the gap for the overall drawing ONLY.
      // Never create a room opening in saved data, infer thickness, or
      // override a link to a different wall. Noncoincident faces still need
      // positive placement evidence; measured faces need the observed gap.
      const oneSided=ap.length!==0&&bp.length===0||bp.length!==0&&ap.length===0;
      if(oneSided&&(Math.abs(gap)<=E||ev&&m.length&&Math.abs(gap*1000-m[0])<=2)){
        const source=ap.length?a:b,other=source===a?b:a,ops=ap.length?ap:bp;
        let reason='';
        for(const o of ops){
          const x=along(add(source.A,source.u,o.t0*source.L)),y=along(add(source.A,source.u,o.t1*source.L)),st=Math.min(x,y),en=Math.max(x,y);
          if(linkedElsewhere(source,o,other)){reason=opName(source,o)+' связан с другой стеной; проверьте связь в общем плане; ';break;}
          if((ev?.doors||[]).some(l=>[l.a,l.b].some(z=>z.rid===source.a.r.id&&z.i===o.index))){reason=opName(source,o)+' — связанный проём не совпадает со стыком; проверьте привязку; ';break;}
          if(source.a.r.ops[o.index]?.offset==null||st<lo-E||en>hi+E){reason=opName(source,o)+' — уточните положение начала и конца проёма на общей стене; ';break;}
          const reverse=dot(source.u,a.u)<0;
          openings.push({lo:Math.max(lo,st),hi:Math.min(hi,en),o:reverse?{...o,hinge:o.hinge==='b'?'a':'b',swing:o.swing==='out'?'in':'out'}:o,oneSided:true,sourceRid:source.a.r.id});
        }
        if(reason){flag(reason);continue;}
        pairs.push({a,b,lo,hi,blo,bhi,gap,th:m[0]??null,openings,label});
        continue;
      }
      const pairing=(o,v)=>{
        const exact=(l)=>l.a.rid===a.a.r.id&&l.a.i===o.index&&l.b.rid===b.a.r.id&&l.b.i===v.index||l.b.rid===a.a.r.id&&l.b.i===o.index&&l.a.rid===b.a.r.id&&l.a.i===v.index;
        const groupMate=l=>{
          if(!l.balcony||!o.grp||!v.grp||o.type!=='window'||v.type!=='window')return false;
          const ar=l.a.rid===a.a.r.id?l.a:l.b,br=ar===l.a?l.b:l.a;
          return ar.rid===a.a.r.id&&br.rid===b.a.r.id&&a.a.r.ops[ar.i]?.grp===o.grp&&b.a.r.ops[br.i]?.grp===v.grp;
        };
        return (ev?.doors||[]).find(l=>exact(l)||groupMate(l));
      };
      for(const o of ap){
        const st=o.t0*a.L,en=o.t1*a.L;
        const candidates=bp.flatMap(v=>{
          const x=along(add(b.A,b.u,v.t0*b.L)),y=along(add(b.A,b.u,v.t1*b.L)),vl=Math.min(x,y),vr=Math.max(x,y),linked=pairing(o,v);
          if(linkedElsewhere(a,o,b)||linkedElsewhere(b,v,a))return [];
          const same=v.type===o.type&&!!v.passage===!!o.passage&&!!v.arch===!!o.arch;
          const exact=same&&Math.abs(vl-st)<=TOL&&Math.abs(vr-en)<=TOL&&Math.abs(v.h-o.h)<=.005;
          const visible=Math.min(en,vr)-Math.max(st,vl);
          const widthA=en-st,widthB=vr-vl,difference=Math.abs(widthA-widthB);
          // Both ends must overlap substantially and one actual pair or its
          // uniquely paired balcony member must identify the same aperture.
          const taper=linked&&(v.type===o.type||linked.balcony)&&visible>Math.max(widthA,widthB)*.6&&
            Math.abs((st+en-vl-vr)/2)<=Math.min(.15,difference/2+.005);
          const canUnlinked=!ev?.doors.length&&(Math.abs(gap)<=E||p.layout?.[a.a.r.id]?.status==='confirmed'&&p.layout?.[b.a.r.id]?.status==='confirmed');
          const within=st>=lo-E&&en<=hi+E&&vl>=lo-E&&vr<=hi+E;
          const atCorner=taper&&Math.min(hi,en,vr)-Math.max(lo,st,vl)>Math.max(widthA,widthB)*.6&&Math.max(0,lo-st,lo-vl,en-hi,vr-hi)<=difference+.006;
          return ((!!linked&&exact)||taper||canUnlinked&&exact)&&(within||atCorner)?[{v,vl,vr,taper:taper&&!exact}]:[];
        });
        if(candidates.length!==1||seen.has(candidates[0]?.v.index)||a.a.r.ops[o.index]?.offset==null||b.a.r.ops[candidates[0]?.v.index]?.offset==null){bad=true;break}
        const {v,vl,vr,taper}=candidates[0];seen.add(v.index);
        let symbol=o,sy0=st,sy1=en;
        if(o.type==='window'&&v.type==='door'){
          const reverse=dot(b.u,a.u)<0;symbol=reverse?{...v,hinge:v.hinge==='b'?'a':'b',swing:v.swing==='out'?'in':'out'}:v;sy0=vl;sy1=vr;
        }
        openings.push({lo:Math.max(lo,Math.min(st,vl)),hi:Math.min(hi,Math.max(en,vr)),o:symbol,other:v,aIndex:o.index,bIndex:v.index,symbolLo:sy0,symbolHi:sy1,
          ...(taper?{transition:{aLo:st,aHi:en,bLo:vl,bHi:vr,hA:o.h,hB:v.h}}:{})});
      }
      if(bad||seen.size!==bp.length){flag('сверьте ширину, высоту и отступ проёмов от углов; ');continue;}
      pairs.push({a,b,lo,hi,blo,bhi,gap,th:m[0]??null,openings,label});
    }
    // Reject all competing overlaps (not merely the last candidate).
    const interval=(v,s)=>v.a===s?[v.lo,v.hi]:v.b===s?[v.blo,v.bhi]:null;
    const conflicts=new Set();
    for(let i=0;i<pairs.length;i++)for(let j=i+1;j<pairs.length;j++)for(const side of [pairs[i].a,pairs[i].b]){
      const a=interval(pairs[i],side),b=interval(pairs[j],side);
      if(b&&Math.min(a[1],b[1])-Math.max(a[0],b[0])>E){conflicts.add(pairs[i]);conflicts.add(pairs[j]);}
    }
    const accepted=pairs.filter(v=>{if(conflicts.has(v)){warn(v.label+': неоднозначный стык; Требует привязки');flags.push({q:add(add(v.a.A,v.a.u,(v.lo+v.hi)/2),v.a.n,v.gap/2),label:v.label});return false}return true});
    for(const [k,ev] of evidence)if(!usedEvidence.has(k)&&k.split('~').every(x=>sides.some(s=>s.k===x))){
      const [a,b]=k.split('~').map(x=>sides.find(s=>s.k===x));const label=a.a.r.name+' (стена '+(a.i+1)+') / '+b.a.r.name+' (стена '+(b.i+1)+')';
      warn(label+': '+(ev.doors.length?'связанные проёмы находятся на несмежных стенах; проверьте или исправьте связь на общем плане; ':'проверьте положение смежных стен; ')+'Требует привязки');flags.push({q:add(a.A,a.u,a.L/2),label});}
    for(const v of accepted){
      v.a.a.common[v.a.i].push({lo:v.lo/v.a.L,hi:v.hi/v.a.L});
      v.b.a.common[v.b.i].push({lo:v.blo/v.b.L,hi:v.bhi/v.b.L});
    }
    for(const a of group.entries){
      const contains=(list,t)=>list.some(v=>t>v.lo-1e-8&&t<v.hi+1e-8);
      // Unknown outer walls keep their former appearance except near a possible
      // neighbour, where an assumed band would cross its measured boundary.
      a.overallOptions={butt:true,
        thickness:(i,t)=>!a.room.edges[i].measured&&a.near[i].some(v=>t>v[0]-1e-8&&t<v[1]+1e-8)?0:a.room.edges[i].thickness,
        breaks:i=>[...a.near[i].flat(),...a.common[i].flatMap(v=>[v.lo,v.hi])],
        omitSegment:(i,t)=>contains(a.common[i],t),
        omitOpening:(i,o)=>a.common[i].some(v=>o.t0>=v.lo-1e-6&&o.t1<=v.hi+1e-6)
      };
    }
    group.common=accepted;group.commonWarnings=warnings;group.commonFlags=flags;
    return group;
  }
  // A view-only aperture on the opposite face, based exclusively on an
  // accepted common-wall interval. Never persist it or count it in estimates.
  function derivedOpeningMap(p,groups=floorModels(p)){
    const map=new Map();
    for(const g of groups)for(const j of g.common||[])for(const v of j.openings){
      if(!v.oneSided)continue;
      const target=v.sourceRid===j.a.a.r.id?j.b:j.a;
      const proj=d=>((j.a.A[0]+j.a.u[0]*d-target.A[0])*target.u[0]+(j.a.A[1]+j.a.u[1]*d-target.A[1])*target.u[1]);
      const x=proj(v.lo),y=proj(v.hi),a=Math.max(0,Math.min(x,y)),b=Math.min(target.L,Math.max(x,y));
      if(b-a<=.001)continue;
      const o=v.o,reverse=j.a.u[0]*target.u[0]+j.a.u[1]*target.u[1]<0;
      const op={type:o.type,passage:!!o.passage,arch:!!o.arch,archRise:o.archRise,wall:target.i+1,offset:a,w:b-a,h:o.h,sill:o.sill,leafW:o.leafW,hinge:reverse?(o.hinge==='b'?'a':'b'):o.hinge,swing:reverse?(o.swing==='out'?'in':'out'):o.swing,derived:true,sourceRid:v.sourceRid,sourceIndex:o.index};
      const list=map.get(target.a.r.id)||[];list.push(op);map.set(target.a.r.id,list);
    }
    return map;
  }
  const renderOpenings=(p,r,map)=>[...(r.ops||[]),...(p&&p.rooms?.some(x=>x.id===r.id)?(map||derivedOpeningMap(p)).get(r.id)||[]:[])];
  function addDerivedOpenings(model,r,map){
    const extra=map.get(r.id)||[];
    model.openings.push(...extra.map((o,i)=>({...o,index:(r.ops||[]).length+i,edge:o.wall-1})));
    return model;
  }
  function drawCommon(group,T,items){
    const S=ProSheets,L=S.LAYER,add=(a,b,t)=>[a[0]+b[0]*t,a[1]+b[1]*t];
    for(const v of group.common||[]){
      const {a,lo,hi,gap,th,openings}=v,point=(t,d=0)=>T(add(add(a.A,a.u,t),a.n,d)),depth=th==null?0:th/1000,base=th==null?gap/2:0;
      const special=[];
      for(const en of group.entries)for(const rv of en.room.reveals||[]){if(!rv.ok||!((en===v.a.a&&rv.edge===v.a.i)||(en===v.b.a&&rv.edge===v.b.i)))continue;const e=en.room.edges[rv.edge];const A=en.G(e.at(rv.start/e.len)),B=en.G(e.at(rv.end/e.len)),project=q=>(q[0]-a.A[0])*a.u[0]+(q[1]-a.A[1])*a.u[1],normal=q=>(q[0]-a.A[0])*a.n[0]+(q[1]-a.A[1])*a.n[1],x=Math.min(project(A),project(B)),y=Math.max(project(A),project(B));if(Math.abs(normal(A)-normal(B))<.001&&(Math.abs(normal(A))<.001||Math.abs(normal(A)-gap)<.001)&&x>=lo-.001&&y<=hi+.001&&openings.some(o=>o.lo>=x-.002&&o.hi<=y+.002))special.push({lo:x,hi:y});}
      const cuts=[...openings,...special],breaks=[lo,hi,...cuts.flatMap(o=>[o.lo,o.hi])].sort((a,b)=>a-b);
      for(let i=1;i<breaks.length;i++){
        const x=breaks[i-1],y=breaks[i],mid=(x+y)/2;if(y-x<1e-8||cuts.some(o=>mid>o.lo&&mid<o.hi))continue;
        if(depth){items.push({t:'poly',pts:[point(x),point(y),point(y,depth),point(x,depth)],close:true,w:.12,fill:'#E6E6E6',layer:L.HATCH});S.segLine(items,point(x,depth),point(y,depth),L.WALL,.95,'#111')}
        S.segLine(items,point(x,base),point(y,base),L.WALL,.95,'#111');
      }
      for(const item of openings){
        const {lo:x0,hi:y0,o,transition:rv}=item;
        const x=item.symbolLo??x0,y=item.symbolHi??y0;
        if(special.some(v=>x>=v.lo-.001&&y<=v.hi+.001))continue;
        if(rv){
          const d=depth||Math.max(0,gap),line=(a,da,b,db)=>{if(Math.abs(a-b)>.0001||Math.abs(da-db)>.0001)S.segLine(items,point(a,da),point(b,db),L.OPEN,.265)};
          // Each side keeps its own jamb. Unknown depth stays schematic at zero.
          line(rv.aLo,0,rv.bLo,d);line(rv.aHi,0,rv.bHi,d);
          if(d>.001){line(x0,0,rv.aLo,0);line(rv.aHi,0,y0,0);line(x0,d,rv.bLo,d);line(rv.bHi,d,y0,d);}
        }else if(depth){S.segLine(items,point(x),point(x,depth),L.OPEN,.265);S.segLine(items,point(y),point(y,depth),L.OPEN,.265);}
        if(o.type==='window'){for(const f of [.25,.75])S.segLine(items,point(x,depth*f+base),point(y,depth*f+base),L.OPEN,.176);continue}
        if(o.passage)continue;
        const hinge=o.hinge==='b'?y:x,dir=o.hinge==='b'?-1:1,len=o.leafW>0&&o.leafW<=y-x+.001?o.leafW:y-x,normal=o.swing==='out'?1:-1;
        S.segLine(items,point(hinge,base),point(hinge,base+len*normal),L.OPEN,.176);
        items.push({t:'poly',pts:Array.from({length:25},(_,j)=>{const q=j*Math.PI/48;return point(hinge+dir*len*Math.cos(q),base+normal*len*Math.sin(q))}),w:.176,layer:L.OPEN});
      }
    }
  }

  function overallItems(group,T,items,unit=1){
    const S=ProSheets, symbols=[],all=[];
    for(const a of group.entries){
      const P=q=>T(a.G(q));symbols.push(...S.wallGraphic(a.room,P,items,group.roomOnly?a.options:a.overallOptions));all.push(...S.contourOf(a.room).map(P));
    }
    items.push(...symbols);
    if(!group.roomOnly)drawCommon(group,T,items);
    for(const a of group.entries){
      const r=a.room,P=q=>T(a.G(q));S.columnPlan(r,P,items,unit===1?2:85);S.roomLabel(r,P,items,unit);S.revealNotes(r,P,items,{unit});S.radiatorPlan(r,P,items,{unit:unit===1?1:40});
      for(const pt of r.points.filter(pt=>S.isFixture(pt)||['vertical','horizontal'].includes(S.route(pt))))S.equipmentPlan(r,pt,P,items,unit===1?{unit,region:{x:10,y:22,w:256,h:239}}:{unit});
      for(const pt of r.points)if(pt.electric)S.electricPlan(r,pt,P,items,{unit,dimensions:unit!==1});
      const ds=(r.diagonals||[]).filter(d=>group.roomOnly||!d.calculated);
      if(unit===1){
        // Show measured ties only; full diagonals stay on the room sheets.
        for(const [j,d] of ds.entries()){
          const a=P(r.pts[d.a]),b=P(r.pts[d.b]);
          if(!a||!b)continue;
          S.segLine(items,a,b,S.LAYER.DIM,.16,'#777','1.2 1.2');
          const t=.28+(j%3)*.10;
          const label={t:'text',x:a[0]+(b[0]-a[0])*t,y:a[1]+(b[1]-a[1])*t-1.6,s:S.diagonalLabel(d),size:2,anchor:'middle',layer:S.LAYER.DIM,color:'#555'};
          items.push(label);
        }
        if(Number.isFinite(r.floorZmm)&&r.floorZmm!==0){const c=S.bbox(S.contourOf(r).map(P));items.push({t:'text',x:(c.x0+c.x1)/2,y:c.y1-3,s:'Ур. пола '+(r.floorZmm/1000).toFixed(3),size:2,anchor:'middle',layer:S.LAYER.H});}
        continue;
      }
      S.levelMarks(r,P,items,{size:95});
      r.heights.forEach((h,i)=>{const q=P(r.pts[i]);items.push({t:'text',x:q[0]+70,y:q[1]-70,s:'h'+(i+1)+'='+h,size:80,layer:S.LAYER.H});});
      r.points.forEach((pt,i)=>{if(S.isFixture(pt)||['vertical','horizontal'].includes(S.route(pt))||pt.electric&&S.electricDrawn(pt))return;const e=r.edges[pt.edge],q=e&&pt.offset!=null&&pt.offset>=0&&pt.offset<=e.len?P(e.at(pt.offset/e.len)):pt.edge==null&&pt.x!=null&&pt.y!=null?P([pt.x,pt.y]):null;if(!q)return;items.push({t:'circle',cx:q[0],cy:q[1],r:25,sw:.18,layer:S.LAYER.MEP});if(pt.group)items.push({t:'circle',cx:q[0],cy:q[1],r:17,sw:.18,layer:'ENG_'+pt.group.toUpperCase()});items.push({t:'text',x:q[0]+40,y:q[1]-40,s:S.pipeMark(pt)+' '+S.pointDetails(pt),size:70,layer:S.LAYER.MEP});});
      for(const d of ds){const a=P(r.pts[d.a]),b=P(r.pts[d.b]);S.segLine(items,a,b,S.LAYER.DIM,.14,'#888','1.2 1.2');items.push({t:'text',x:(a[0]+b[0])/2+50,y:(a[1]+b[1])/2-50,s:S.diagonalLabel(d),size:75,layer:S.LAYER.DIM});}
      r.edges.forEach((e,i)=>{const A=P(e.at(0)),B=P(e.at(1)),len=Math.hypot(B[0]-A[0],B[1]-A[1]);if(!len)return;const n=[(B[1]-A[1])/len*r.sign,-(B[0]-A[0])/len*r.sign],dimOff=(r.reveals||[]).some(v=>v.ok&&v.edge===i)?600:r.points.some(pt=>pt.edge===i&&pt.electric&&!pt.electric.legacy)?900:350,Z=q=>[q[0]+n[0]*dimOff,q[1]+n[1]*dimOff],a=Z(A),b=Z(B);S.segLine(items,a,b);S.segLine(items,A,a);S.segLine(items,B,b);items.push({t:'text',x:(a[0]+b[0])/2,y:(a[1]+b[1])/2-35,s:(e.curve?'L=':'')+Math.round(e.len*1000),size:90,anchor:'middle',layer:S.LAYER.DIM});
        for(const [a0,b0] of S.chainSegments(r,i)){const a=P(e.at(a0/e.len)),b=P(e.at(b0/e.len)),q=z=>[z[0]+n[0]*(dimOff+200),z[1]+n[1]*(dimOff+200)],c=q(a),d=q(b);S.segLine(items,c,d);S.segLine(items,a,c);S.segLine(items,b,d);items.push({t:'text',x:(c[0]+d[0])/2,y:(c[1]+d[1])/2-35,s:String(Math.round(b0*1000)-Math.round(a0*1000)),size:70,anchor:'middle',layer:S.LAYER.DIM});}
      });
    }
    const b=S.bbox(all),off=unit===1?10:(group.entries.some(en=>en.room.reveals?.length||en.room.points.some(pt=>pt.electric&&!pt.electric.legacy))?1150:850);
    if(unit!==1){let y=b.y1+1350;for(const en of group.entries)for(const v of en.room.reveals||[]){if(!v.ok)continue;items.push({t:'text',x:b.x0,y:y+=120,size:85,s:en.room.name+' · балконный блок · стена '+(v.edge+1),layer:S.LAYER.TEXT});for(const row of S.revealRows(v))items.push({t:'text',x:b.x0,y:y+=110,size:75,s:row.join(': '),layer:S.LAYER.DIM});y+=130;}}
    if(unit!==1){
      let y=b.y1+1350+group.entries.reduce((n,en)=>n+(en.room.reveals||[]).filter(v=>v.ok).reduce((s,v)=>s+250+110*S.revealRows(v).length,0),0);
      for(const j of group.common||[])for(const o of j.openings){const v=o.transition;if(!v)continue;
        const m=x=>Math.round(x*1000),sg=n=>n>0?'+'+n:String(n);
        items.push({t:'text',x:b.x0,y:y+=150,size:85,s:j.a.a.room.name+' / '+j.b.a.room.name+' · откосы: '+m(v.aHi-v.aLo)+' → '+m(v.bHi-v.bLo)+' мм; края '+sg(m(v.bLo-v.aLo))+' / '+sg(m(v.bHi-v.aHi))+' мм'+(j.th==null?' (глубина не измерена)':''),layer:S.LAYER.DIM});
      }
    }
    for(const [a,z,label] of [[[b.x0,b.y0-off],[b.x1,b.y0-off],Math.round((b.w)/(unit===1?T.k:1))],[[b.x0-off,b.y0],[b.x0-off,b.y1],Math.round((b.h)/(unit===1?T.k:1))]]){
      S.segLine(items,a,z);const isH=a[1]===z[1];S.segLine(items,a,isH?[a[0],b.y0]:[b.x0,a[1]]);S.segLine(items,z,isH?[z[0],b.y0]:[b.x0,z[1]]);items.push({t:'text',x:(a[0]+z[0])/2,y:(a[1]+z[1])/2-2*unit,s:String(label),size:2.5*unit,anchor:'middle',layer:S.LAYER.DIM});}
  }
  function objectSheet(group,project,no,total){
    const S=ProSheets,items=[],b=S.bbox(group.entries.flatMap(a=>S.contourOf(a.room).map(a.G))),need=Math.max(b.w*1000/242,b.h*1000/199),sc=[10,20,25,30,40,50,75,100,150,200,500,1000].find(x=>x>=need)||Math.ceil(need/100)*100,k=1000/sc;
    const T=q=>[145+(q[0]-b.x0-b.w/2)*k,147+(q[1]-b.y0-b.h/2)*k];T.k=1/sc;
    overallItems(group,T,items);
    const points=group.entries.flatMap(a=>a.room.pts.map(a.G).map(T)),bb=S.bbox(points),eps=4;
    for(const [axis,by] of [[0,bb.y1+11],[1,bb.x1+11]]){
      const values=points.map(v=>v[axis]).sort((a,b)=>a-b),unique=[];
      for(const v of values)if(!unique.length||v-unique.at(-1)>eps)unique.push(v);
      if(values.at(-1)-unique.at(-1)>.001)unique[unique.length-1]=values.at(-1);
      const pos=v=>axis===0?[v,by]:[by,v];
      for(let j=1;j<unique.length;j++){
        const a=pos(unique[j-1]),b=pos(unique[j]);S.segLine(items,a,b);
        for(const v of [a,b])S.segLine(items,axis===0?[v[0],v[1]-1.5]:[v[0]-1.5,v[1]],axis===0?[v[0],v[1]+1.5]:[v[0]+1.5,v[1]]);
        const gapOnly=(group.common||[]).some(c=>{
          if(c.th!=null||c.gap<=.001||Math.abs(c.a.n[axis])<.99999)return false;
          const from=c.a.A[axis]+c.a.u[axis]*c.lo,to=from+c.a.n[axis]*c.gap;
          const coords=[Math.min(from,to),Math.max(from,to)];
          return coords.every((v,n)=>Math.abs(T(axis?[0,v]:[v,0])[axis]-unique[j-1+n])<=k*.001);
        });
        if(gapOnly)continue;
        items.push({t:'text',x:(a[0]+b[0])/2+(axis===1?2:0),y:(a[1]+b[1])/2-(axis===0?1.5:0),s:String(Math.round((unique[j]-unique[j-1])*sc)),size:1.9,anchor:'middle',rot:axis===1?-90:0,layer:S.LAYER.DIM});
      }
    }
    S.declash(items,[],{w:420,h:297});
    items.push({t:'text',x:16,y:20,s:'Общий обмерный план объекта — '+group.name,size:4,layer:'TEXT'});
    const maxRoomRows=13, rows=group.entries.map(a=>[a.room.number,a.room.name,a.room.metrics.area.toFixed(2)]);
    const table=S.table(284,40,[{title:'№',w:10},{title:'Помещение',w:77},{title:'S, м²',w:26}],rows.slice(0,maxRoomRows),{title:'Экспликация помещений',grid:true,size:2.6,rowH:6});
    items.push(...table.items);
    const rest=rows.length>maxRoomRows;
    if(rest)items.push({t:'text',x:284,y:40+table.h+4,s:'Остальные помещения — на отдельных листах.',size:2.3,layer:'TEXT'});
    const legendY=40+table.h+(rest?12:8), maxLegendRows=Math.floor((198-legendY)/5);
    const legend=S.legend(284,legendY,{openings:group.entries.flatMap(a=>a.room.openings),points:group.entries.flatMap(a=>a.room.points.filter(pt=>S.isFixture(pt)||S.route(pt)==='vertical')),radiators:group.entries.flatMap(a=>a.room.radiators),diagonals:group.entries.flatMap(a=>a.room.diagonals.filter(d=>!d.calculated))},maxLegendRows,true);
    items.push(...legend.items);
    if(legend.omitted)items.push({t:'text',x:284,y:205,s:'Другие обозначения — на отдельных листах.',size:2.3,layer:'TEXT'});
    if(group.common?.some(v=>v.th==null)){items.push({t:'text',x:284,y:211,s:'Общая стена показана условно,',size:2.3,layer:'TEXT'});items.push({t:'text',x:284,y:216,s:'толщина не измерена',size:2.3,layer:'TEXT'});}
    if(group.common?.some(v=>v.openings.some(o=>o.oneSided))){items.push({t:'text',x:16,y:262,s:'Проёмы на общих стенах показаны по одному замеру.',size:2.3,layer:'TEXT'});}
    items.push(...S.stamp(269,245,135,{project:project.name,room:group.name,date:project.date,master:project.master,scale:'1:'+sc,sheetNo:no,total}).items);
    if(group.entries.some(a=>a.room.radiators.some(rd=>!rd.depthMeasured)))items.push({t:'text',x:16,y:266,s:'* Глубина радиаторов условная, длина по замеру.',size:2.5,layer:'TEXT'});
    items.push({t:'text',x:16,y:272,s:'Толщины без замера условные.',size:2.5,layer:'TEXT'});
    items.push({t:'text',x:16,y:279,s:'Для планирования ремонта и сверки объёмов. Не является документом БТИ или ЕГРН.',size:2.5,layer:'TEXT'});
    items.push({t:'rect',x:8,y:8,w:404,h:281,sw:.5,line:'#111'});return {w:420,h:297,items,meta:{kind:'overall',scale:sc}};
  }
  function elevationDXF(p,r){
    assertExport(p);const S=ProSheets,m=addDerivedOpenings(proRoomInput(r,p),r,derivedOpeningMap(p)),items=[];let x0=0;
    for(const [i,e] of m.edges.entries()){
      const L=e.len*1000,h1=m.heights[i],h2=m.heights[(i+1)%m.heights.length],P=(x,z)=>[x0+x,-z];
      items.push({t:'poly',pts:[P(0,0),P(L,0),P(L,h2),P(0,h1)],close:true,layer:S.LAYER.WALL,w:.95});
      const line=(a,b)=>S.segLine(items,a,b,S.LAYER.DIM);
      const txt=(x,z,s,layer=S.LAYER.TEXT)=>items.push({t:'text',x:x0+x,y:-z,s:String(s),size:90,anchor:'middle',layer});
      txt(L/2,Math.max(h1,h2)+200,'Стена '+(i+1)+(e.curve?' L='+Math.round(L)+' R='+Math.round(e.radius*1000):''));
      txt(-160,h1/2,h1,S.LAYER.H);txt(L+160,h2/2,h2,S.LAYER.H);txt(L/2,m.points.some(pt=>pt.edge===i&&pt.electric&&!pt.electric.legacy)?-920:-480,Math.round(L),S.LAYER.DIM);
      for(const o of S.openingIntervals(m,i)){const z=o.type==='window'?o.sill:(o.sill??0);if(z==null)continue;items.push(S.openingElevation(o,x0+o.offset*1000,-z*1000,o.w*1000,o.h*1000,1000));if(o.arch)txt((o.offset+o.w/2)*1000,(o.h+z)*1000+90,o.archRise?'Арка':'Арка: дуга не замерена',S.LAYER.OPEN);if(o.panoramic)txt((o.offset+o.w/2)*1000,(o.h+z)*1000+90,'Остекление в пол '+S.mm(o.w)+'×'+S.mm(o.h),S.LAYER.OPEN);if(o.windowSurvey&&(o.windowSurvey.frameW>0||o.windowSurvey.frameH>0)){const f=o.windowSurvey;txt((o.offset+o.w/2)*1000,(o.h+z)*1000+210,'Рама '+S.mm(f.frameW)+'×'+S.mm(f.frameH),S.LAYER.OPEN);}}
      for(const [a,b] of S.chainSegments(m,i)){line(P(a*1000,-220),P(b*1000,-220));line(P(a*1000,0),P(a*1000,-220));line(P(b*1000,0),P(b*1000,-220));txt((a+b)*500,-190,Math.round(b*1000)-Math.round(a*1000),S.LAYER.DIM);}
      for(const rd of m.radiators.filter(rd=>rd.edge===i&&rd.topOk)){
        S.radiatorElevation(rd,x0,0,1,items,{unit:40});
      }
      S.revealElevation(m,i,x0,0,1,items,{unit:40});
      for(const pt of m.points.filter(pt=>pt.edge===i&&pt.offset!=null)){if(S.electricElevation(m,pt,x0,0,1,items,{unit:40}))continue;if(S.equipmentElevation(m,pt,x0,0,1,items,{unit:40}))continue;if(pt.height==null)continue;const q=P(pt.offset*1000,pt.height*1000);items.push({t:'circle',cx:q[0],cy:q[1],r:25,sw:.18,layer:S.LAYER.MEP});txt(pt.offset*1000+60,pt.height*1000+50,S.pipeMark(pt)+(pt.electric?' · до центра':''),S.LAYER.MEP);}
      x0+=L+1500;
    }
    return new TextEncoder().encode(S.dxf({items,h:0}));
  }
  function modelDXF(p,roomId){
    assertExport(p);const groups=floorModels(p),items=[],derived=roomId?derivedOpeningMap(p,groups):null;let dx=0;
    let sheetX=0;const sheets=[];
    for(const g of groups){const entries=roomId?g.entries.filter(a=>a.r.id===roomId):g.entries;if(!entries.length)continue;
      if(roomId)for(const a of entries){a.options={...a.options,skipDoor:()=>false};addDerivedOpenings(a.room,a.r,derived);}
      const b=ProSheets.bbox(entries.flatMap(a=>ProSheets.contourOf(a.room).map(a.G))),T=q=>[(q[0]-b.x0)*1000+dx,(q[1]-b.y0)*1000];
      overallItems({...g,entries,roomOnly:!!roomId},T,items,40);
      for(const {room} of entries)if(room.levels)for(const sheet of levelInputs(room))sheets.push(ProSheets.levelSheet({...sheet,room,stamp:false}));
      {let y=-1200;for(const note of [...(!roomId&&g.common?.some(v=>v.th==null)?['Общая стена показана условно, толщина не измерена']:[]),...(!roomId&&g.common?.some(v=>v.openings.some(o=>o.oneSided))?['Проёмы на общих стенах показаны по одному замеру']:[]),...MEASURE_SCOPE_NOTES]){items.push({t:'text',x:dx,y,size:100,s:note,layer:'TEXT'});y-=220;}}dx+=b.w*1000+4000;
    }
    // A separate drawing schedule below the plan; original model coordinates/scale are unchanged.
    let bottom=0;
    for(const it of items){
      for(const y of [it.y,it.y1,it.y2,it.cy])if(Number.isFinite(y))bottom=Math.max(bottom,y);
      for(const [,y] of it.pts||[])bottom=Math.max(bottom,y);
    }
    bottom+=1500;
    const transform=it=>{
      const j={...it},factor=35;
      for(const k of ['x','x1','x2','cx'])if(Number.isFinite(j[k]))j[k]=sheetX+j[k]*factor;
      for(const k of ['y','y1','y2','cy'])if(Number.isFinite(j[k]))j[k]=bottom+j[k]*factor;
      for(const k of ['r','w','h','size'])if(Number.isFinite(j[k]))j[k]*=factor;
      if(j.pts)j.pts=j.pts.map(q=>[sheetX+q[0]*factor,bottom+q[1]*factor]);return j;
    };
    for(const pg of sheets){items.push(...pg.items.map(transform));sheetX+=(pg.w+20)*35;}
    return new TextEncoder().encode(ProSheets.dxf({items,h:0}));
  }
  function diagnostics(p,includeCommon=true){
    const warnings=[],errors=[],measurements=[],doorCorrections=[];
    const addMeasurement=(title,tasks)=>{if(!tasks.length)return;measurements.push({title,tasks});warnings.push(title+': '+tasks.map(t=>t.text).join('; '));};
    for(const r of p.rooms||[]){
      if(!doGeo(r).closed){warnings.push(r.name+': незамкнутый контур, не включён в чертёж');continue;}
      const g=doGeo(r),m=proRoomInput(r,p);
      for(const v of m.reveals||[]){if(!v.ok){addMeasurement(r.name+' · балконный блок · стена '+(v.edge+1),v.tasks);errors.push(r.name+' · балконный блок: '+v.tasks.map(t=>t.text).join('; '));}
        else if(m.openings.some(o=>o.grp!==v.grp&&o.edge===v.edge&&o.offset<v.end-1e-7&&o.offset+o.w>v.start+1e-7))errors.push(r.name+' · балконный блок: перемерьте начало и конец откосов — раскрытие пересекает другой проём');}
      for(const pt of m.points)if(pt.electric&&!pt.electric.ok){addMeasurement(r.name+' · '+pt.mark+' · стена '+(pt.edge+1),pt.electric.tasks);errors.push(r.name+' · '+pt.mark+': '+pt.electric.tasks.map(t=>t.text).join('; '));}
      for(const rd of m.radiators)if(!rd.valid||!rd.topOk){
        if(!includeCommon){warnings.push(r.name+': радиатор '+rd.mark+' — неполные или недопустимые размеры/привязка; проверьте замеры');continue;}
        const e=m.edges[rd.edge],ts=[],add=(field,text)=>ts.push({field,text});
        if(!e)add('wall','выберите стену радиатора');
        if(!(rd.w>0))add('w','измерьте длину радиатора вдоль стены');
        if(!(rd.h>0))add('h','измерьте высоту радиатора');
        if(rd.bottom==null||rd.bottom<0)add('y','измерьте от пола до низа радиатора');
        if(rd.offset==null||rd.offset<0||e&&rd.offset+rd.w>e.len+.001)add('offset','перемерьте от угла '+(rd.edge+1)+' до ближнего края радиатора');
        if(rd.valid&&!rd.topOk&&!ts.length)add('h','сверьте высоту радиатора и расстояние от пола до низа: верх выходит за потолок');
        addMeasurement(r.name+' · радиатор '+rd.mark+(e?' · стена '+(rd.edge+1):''),ts);
      }
      for(const pt of m.points){
        if(!ProSheets.isFixture(pt)&&ProSheets.route(pt)!=='vertical')continue;
        const e=m.edges[pt.edge],fixture=ProSheets.isFixture(pt),bad=!e||pt.offset==null||pt.offset<0||pt.offset>e.len||pt.riserOffset!=null&&(pt.riserOffset<0||pt.riserOffset>e.len)||fixture&&(!(pt.width>0&&pt.depth>0&&pt.sizeH>0)||pt.height==null||pt.height<0||pt.offset-pt.width/2<0||pt.offset+pt.width/2>e.len+.001||pt.height+pt.sizeH>Math.min(m.heights[pt.edge],m.heights[(pt.edge+1)%m.heights.length])/1000+.002);
        if(bad&&(!includeCommon||!(p.engineering||[]).some(e=>e.id===pt.id)))warnings.push(r.name+': '+pt.mark+' — уточните размеры или привязку оборудования');
      }
      if(g.gap>.002)warnings.push(r.name+': незамкнутость '+Math.round(g.gap*1000)+' мм, черновой контур');
      if(!closedOk(ProSheets.contourOf(m)))errors.push(r.name+': самопересечение контура');
      for(const [i,e] of m.edges.entries()){const ops=m.openings.filter(o=>o.edge===i).sort((a,b)=>a.offset-b.offset);for(let j=1;j<ops.length;j++)if(ops[j].offset<ops[j-1].offset+ops[j-1].w-.001)errors.push(r.name+': проёмы пересекаются на стене '+(i+1));}
      if(r.sketchAngles)warnings.push(r.name+': углы рассчитаны по эскизу, уточните диагонали');
      if(m.diagonals.some(d=>d.conflict))warnings.push(r.name+': невязка диагонали '+proGeometry(r).gap+' мм — требует проверки');
      for(const o of m.openings){const e=m.edges[o.edge],z=o.type==='window'?o.sill:(o.sill??0);
        if(!e||!(o.w>0&&o.h>0&&o.offset>=0&&o.offset+o.w<=e.len+.001)){errors.push(r.name+': проём №'+(o.index+1)+' выходит за границы стены');continue;}
        if(o.windowSurvey){
          const v=o.windowSurvey,d=windowDiff28(r,o),calc=windowTarget28(r,o);
          if(o.cornerPending||calc!==null&&(!(calc>0)||Math.abs(o.w-calc)>.0005)){
            const msg='проверьте оба отступа по откосам после изменения стены';addMeasurement(r.name+' · окно №'+(o.index+1),[{field:'fl',text:msg}]);errors.push(r.name+' · окно №'+(o.index+1)+': '+msg);
          }
          if(d&&(!v.frameW||Math.abs(v.frameW-v.checkW)>.001)){
            const msg='по откосам '+Math.round(calc*1000)+' мм, прямой замер '+Math.round(v.checkW*1000)+' мм, разница '+Math.abs(d)+' мм — уточните плоскость';
            addMeasurement(r.name+' · окно №'+(o.index+1),[{field:'checkW',text:msg}]);
          }
        }
        if(o.arch&&!(o.archRise>0))warnings.push(r.name+': арка №'+(o.index+1)+' · подъём дуги не измерен, площадь по габариту условна');
        if(z==null){warnings.push(r.name+': высота подоконника не измерена');continue;}
        const h=t=>(m.heights[o.edge]+(m.heights[(o.edge+1)%m.heights.length]-m.heights[o.edge])*t)/1000;
        if(z<0||z+o.h>Math.min(h(o.offset/e.len),h((o.offset+o.w)/e.len))+.002)errors.push(r.name+': проём №'+(o.index+1)+' выше потолка');
      }
    }
    if(includeCommon)for(const raw of p.engineering||[]){const e=Eng.normalizeFixtureAnchor(raw),tasks=Eng.measurementTasks(p,e);addMeasurement(Eng.taskHeading(p,e),tasks);if(Eng.isHorizontal(e)&&tasks.length)errors.push(Eng.taskHeading(p,e)+': '+tasks.map(t=>t.text).join('; '));}
    if(includeCommon)for(const g of floorModels(p)){warnings.push(...(g.commonWarnings||[]));doorCorrections.push(...(g.doorCorrections||[]));}
    return{warnings,errors,measurements,doorCorrections};
  }
  function assertExport(p){const q=diagnostics(p);if(q.errors.length)throw Error(q.errors.join('; '));return q}
  // Legacy room.points have type; project.engineering has a discipline group.
  function pointDiscipline(pt){
    const electrical=/^(power|data|electric|electrical|socket[2-4]?|socket_power|output|thermostat|switch|switch_pass|chandelier|light|spot|walllamp|panel|lan|tv|radio|intercom|fire_detector|fire_button)$/i;
    return electrical.test(pt.group||pt.type||'')?'electric':'utilities';
  }
  function commentPages(p){
    const rows=[],add=(title,value)=>{if(typeof value==='string'&&value.trim())rows.push({title,value:value.trim()});};
    add('Объект',p.surveyComment);
    for(const r of p.rooms||[]){
      add(r.name,r.comment);
      const title=(kind,i,wall)=>r.name+' · '+kind+' '+(i+1)+(wall?' · стена '+wall:'');
      (r.ops||[]).forEach((o,i)=>add(title(o.panoramic?'Остекление':o.type==='door'?'Дверь / проём':'Окно',i,o.wall),o.comment));
      (r.rads||[]).forEach((o,i)=>add(title('Радиатор',i,o.wall),o.comment));
      (r.acs||[]).forEach((o,i)=>add(title('Кондиционер',i,o.wall),o.comment));
      (r.points||[]).forEach((o,i)=>add(r.name+' · Т-'+(i+1)+' '+ProSheets.pointName(o)+(o.wall?' · стена '+o.wall:''),o.comment));
    }
    for(const e of p.engineering||[])add(Eng.taskHeading(p,e),e.comment);
    if(!rows.length)return[];
    const pages=[];let page,y;
    const start=()=>{page={w:420,h:297,items:[{t:'rect',x:7,y:7,w:406,h:283,sw:.6,line:'#111'},{t:'text',x:20,y:23,s:'ПРИМЕЧАНИЯ К ОБМЕРУ',size:5.4,layer:'TEXT'},{t:'text',x:20,y:32,s:p.name||'Объект',size:3.5,layer:'TEXT'}],meta:{kind:'comments',title:'Примечания к обмеру'}};pages.push(page);y=45;};
    const wrap=(v,n)=>String(v).split(/\r?\n/).flatMap(line=>{const out=[];while(line.length>n){let x=line.lastIndexOf(' ',n);if(x<1)x=n;out.push(line.slice(0,x));line=line.slice(x).trimStart()}return out.concat(line)});
    start();
    const line=(s,head)=>{if(y>237)start();page.items.push({t:'text',x:head?20:25,y,s,size:head?3.4:3.2,color:'#222',layer:'TEXT'});y+=6;};
    for(const r of rows){if(y>225)start();wrap(r.title,105).forEach(s=>line(s,true));wrap(r.value,115).forEach(s=>line(s,false));y+=3;}
    return pages;
  }
  function levelInputs(room){
    if(!room.levels)return [];
    const rows=room.levels.rows.filter(r=>r.laser!=null||r.height!=null),batches=[];
    for(let i=0;i<rows.length;i+=23)batches.push(rows.slice(i,i+23));
    return batches.map((rows,i)=>({room,rows,part:i+1,parts:batches.length}));
  }
  function proPages(p){
    const rooms=proRooms(p),project=proProject(p),groups=floorModels(p);if(!rooms.length)return [];
    const derived=derivedOpeningMap(p,groups);
    const models=rooms.map(r=>{const room=addDerivedOpenings(proRoomInput(r,p),r,derived),a=groups.flatMap(g=>g.entries).find(a=>a.r.id===r.id);if(a)room.edges.forEach((e,i)=>e.thickness=a.room.edges[i].thickness);return room;});
    const disciplines=[{id:'electric',title:'План электрики и освещения'},{id:'utilities',title:'План инженерных коммуникаций'}];
    const sections=disciplines.map(d=>({...d,sheets:models.flatMap(room=>{
      const points=room.points.filter(pt=>pointDiscipline(pt)===d.id),chunks=[];
      // Keep space for the point schedule, legend and stamp even on dense plans.
      for(let i=0;i<points.length;i+=12)chunks.push({...room,points:points.slice(i,i+12),radiators:[]});
      if(d.id==='utilities')for(let i=0;i<room.radiators.length;i+=12)chunks.push({...room,points:[],radiators:room.radiators.slice(i,i+12)});
      return chunks.map((r,j)=>({room:r,part:j+1,parts:chunks.length}));
    })}));
    const wallBatches=room=>{const special=new Set(room.points.filter(p=>p.electric&&!p.electric.legacy).map(p=>p.edge));for(const v of room.reveals||[])if(v.ok)special.add(v.edge);const result=[];let other=[];for(let i=0;i<room.edges.length;i++){if(special.has(i)){if(other.length)result.push(other);other=[];result.push([i]);}else{other.push(i);if(other.length===4){result.push(other);other=[];}}}if(other.length)result.push(other);return result;};
    const elevationCount=models.reduce((sum,r)=>sum+wallBatches(r).length,0);
    const levels=models.flatMap(levelInputs),notes=commentPages(p),qa=diagnostics(p),total=1+groups.length+rooms.length+elevationCount+sections.reduce((n,d)=>n+d.sheets.length,0)+notes.length+levels.length;
    const pages=[titlePage(project,rooms,groups.length,total,qa,elevationCount,sections.concat(levels.length?[{title:'Перепады пола и потолка',sheets:levels}]:[],notes.length?[{title:'Примечания к обмеру',sheets:notes}]:[]))];
    for(const g of groups)pages.push(objectSheet(g,project,pages.length+1,total));
    const input=room=>({project,room,sheet:'A3',sheetNo:pages.length+1,totalSheets:total});
    models.forEach(room=>pages.push(ProSheets.planSheet({...input({...room,points:[]}),discipline:'survey',sheetTitle:'Обмерный план помещения'})));
    models.forEach(room=>{for(const wallIndices of wallBatches(room))pages.push(ProSheets.elevSheet({...input(room),wallIndices}));});
    for(const d of sections)for(const sh of d.sheets)pages.push(ProSheets.planSheet({...input(sh.room),discipline:d.id,sheetTitle:d.title+(sh.parts>1?' ('+sh.part+'/'+sh.parts+')':'')}));
    for(const level of levels)pages.push(ProSheets.levelSheet({...input(level.room),...level}));
    for(const note of notes){note.items.push(...ProSheets.stamp(254,245,148,{project:project.name,room:'Примечания к обмеру',date:project.date,master:project.master,scale:'—',sheetNo:pages.length+1,total:total}).items);pages.push(note);}
    pages.forEach((pg,i)=>{pg.total=pages.length;pg.no=i+1});return pages;
  }

  function measurementReportPages(p){
    const qa=diagnostics(p),project=proProject(p);
    if(!qa.warnings.length&&!qa.errors.length)return [];
    const pages=measurementPages(project,qa);
    pages.forEach((pg,i)=>pg.items.push(...ProSheets.stamp(240,250,170,{project:project.name,room:'Что дозамерить',discipline:'Внутренняя проверка',scale:'—',date:project.date,master:project.master,sheetNo:i+1,total:pages.length}).items));
    return pages;
  }
  async function measurementReportPdf(p){
    const pages=measurementReportPages(p);if(!pages.length)throw Error('Замечаний нет');
    await ProPdf.load('assets/Roboto-Regular.ttf');return ProPdf.make(pages);
  }
  function measurementPages(project,qa){
    const pages=[],rows=[],wrap=(s,max)=>{const out=[];let line='';for(let word of String(s).split(/\s+/)){if(line&&line.length+word.length+1>max){out.push(line);line='';}if(word.length>max){while(word.length>max){out.push(word.slice(0,max));word=word.slice(max);}}line+=(line?' ':'')+word;}if(line)out.push(line);return out;};
    for(const m of qa.measurements){const group=[...wrap(m.title,100).map(s=>({s,head:true})),...m.tasks.flatMap(t=>wrap('• '+t.text,120).map(s=>({s,head:false})))];rows.push(group);}
    const measurementWarnings=new Set(qa.measurements.map(m=>m.title+': '+m.tasks.map(t=>t.text).join('; ')));
    const other=[...qa.errors,...qa.warnings.filter(w=>!measurementWarnings.has(w))];if(other.length){rows.push([{s:'Другие привязки и контрольные размеры',head:true}]);for(const w of other)rows.push(wrap('• '+w,120).map(s=>({s,head:false})));}
    const start=()=>{const items=[{t:'rect',x:5,y:5,w:410,h:287,sw:.7,line:'#111'}, {t:'text',x:20,y:20,s:'ВЕДОМОСТЬ ДОЗАМЕРОВ И УТОЧНЕНИЙ',size:5.1,color:'#111'}, {t:'text',x:20,y:28,s:'Объект: '+project.name+' · выполните указанные замеры, затем повторите выгрузку.',size:3.2,color:'#444'}];const pg={w:420,h:297,items,meta:{kind:'measurement-checklist'}};pages.push(pg);return pg;};
    let pg=start(),y=39;const write=row=>{pg.items.push({t:'text',x:row.head?20:26,y,s:row.s,size:row.head?3.5:3.1,color:row.head?'#172437':'#333',layer:'TEXT'});y+=6;};
    for(const group of rows){if(y+group.length*6>240&&y>39){pg=start();y=39;}for(const row of group){if(y>240){pg=start();y=39;}write(row);}y+=2;}
    return pages;
  }

  function titlePage(project, rooms, floors, total, qa, elevationCount, sections) {
    const items = [], PW = 420, PH = 297;
    items.push({ t: 'rect', x: 5, y: 5, w: PW - 10, h: PH - 10, sw: 0.7, line: '#111', layer: 'WALLS' });
    items.push({ t: 'text', x: PW / 2, y: 42, s: 'ОБМЕРНЫЙ ЧЕРТЁЖ', size: 12, anchor: 'middle', color: '#111', layer: 'TEXT' });
    items.push({ t: 'text', x: PW / 2, y: 60, s: project.name, size: 7, anchor: 'middle', color: '#111', layer: 'TEXT' });
    items.push({ t: 'text', x: PW / 2, y: 72, s: 'Заказчик: ' + (project.client || '—'), size: 4, anchor: 'middle', color: '#333', layer: 'TEXT' });
    const coverRows = 13;
    const rows = rooms.slice(0,coverRows).map((r, i) => {
      const g = doGeo(r), st = ProSheets.heightStats(proHeights(r));
      return [String(i + 1), r.name || 'Помещение', g.floor.toFixed(2), Math.round(g.perim * 1000), st.min + '–' + st.max, String(st.avg)];
    });
    const t = ProSheets.table(30, 92, [{ title: '№', w: 14 }, { title: 'Помещение', w: 92 }, { title: 'S, м²', w: 34, align: 'end' }, { title: 'P, мм', w: 36, align: 'end' }, { title: 'H min–max, мм', w: 46, align: 'end' }, { title: 'H ср., мм', w: 34, align: 'end' }],
      rows, { title: 'Сводная экспликация по объекту', grid: true, size: 3, rowH: 6.4 });
    items.push(...t.items);
    items.push({t:'text',x:30,y:82,s:'Общая площадь: '+rooms.reduce((a,r)=>a+doGeo(r).floor,0).toFixed(2).replace('.',',')+' м²',size:4,color:'#111'});
    let start=1;const range=n=>{const a=start;start+=n;return n===1?String(a):a+'–'+(start-1);};
    const contents=[['Титульный лист',1],['Общие обмерные планы',floors],['Обмерные планы помещений',rooms.length],['Развёртки стен',elevationCount],...sections.map(d=>[d.title,d.sheets.length])].filter(x=>x[1]).map(([label,n])=>label+' — '+range(n));
    const cy=92+t.h+8;
    if(rooms.length>coverRows){items.push({t:'text',x:30,y:cy,s:'Показано '+coverRows+' из '+rooms.length+' помещений. Остальные — на листах обмерных планов.',size:2.9,color:'#333'});}
    if(rooms.length<=coverRows&&cy+16<218){items.push({t:'text',x:30,y:cy,s:contents.slice(0,3).join('; '),size:2.9,color:'#111'});items.push({t:'text',x:30,y:cy+6,s:contents.slice(3,6).join('; '),size:2.9,color:'#111'});if(contents.length>6&&cy+18<218)items.push({t:'text',x:30,y:cy+12,s:contents.slice(6).join('; '),size:2.9,color:'#111'});}
    items.push({ t: 'text', x: 30, y: 250, s: 'Состав: обмеры, развёртки, отдельные планы электрики и других инженерных коммуникаций (при наличии).', size: 3.2, color: '#333', layer: 'TEXT' });
    items.push({ t: 'text', x: 30, y: 258, s: 'Дата: ' + (project.date || '') + '   ·   Замерщик: ' + (project.master || '') + '   ·   Масштаб указан на листах', size: 3.2, color: '#333', layer: 'TEXT' });
    const note=[
      'Назначение: планирование ремонта, сверка сметы и расчёт объёмов материалов по исходным замерам.',
      ...MEASURE_SCOPE_NOTES,
      'Если размеры предоставил заказчик, выезд не подразумевается.',
      'Чертёж не заменяет техпаспорт или официальный поэтажный план БТИ, а также технический план для ЕГРН',
      '(ст. 24 Федерального закона от 13.07.2015 № 218-ФЗ) и проект перепланировки (ст. 26 ЖК РФ).',
      'Перед изготовлением мебели, монтажом или закупкой по точным размерам выполните контрольный замер',
      'на объекте. Непроверенные размеры и толщины нельзя принимать за фактические.'
    ];
    note.forEach((line,i)=>items.push({t:'text',x:30,y:218+i*4.7,s:line,size:3,color:'#333',layer:'TEXT'}));
    items.push({ t: 'text', x: 30, y: 272, s: 'Смета оформляется отдельно; стоимость работ и материалов в обмерные листы не входит.', size: 3, color: '#555', layer: 'TEXT' });
    return { w: PW, h: PH, items, meta: { kind: 'title' } };
  }

  function proCSV(p) {
    const rows = [['№', 'Помещение', 'Площадь, м²', 'Периметр, мм', 'Высота min, мм', 'Высота max, мм', 'Высота средняя, мм', 'Проёмов', 'Инженерных точек']];
    proRooms(p).forEach((r, i) => {
      const g = doGeo(r), st = ProSheets.heightStats(proHeights(r));
      rows.push([i + 1, r.name || '', g.floor.toFixed(2), Math.round(g.perim * 1000), st.min, st.max, st.avg, (r.ops || []).length, (r.points || []).length]);
    });
    return '\ufeff' + rows.map(r => r.map(v => String(v).replace(/;/g, ',')).join(';')).join('\r\n');
  }

  function engineeringCSV(p) {
    const rows=[['Марка','Наименование','Помещение','Стена','От угла, мм','От пола, мм','Примечание','Диаметр, мм','Прокладка','Ширина, мм','Глубина, мм','Высота элемента, мм','Привязка стояка, мм','От стены до оси трубы, мм','Угол отсчёта','Привязка до ближнего края, мм','Низ от пола (измерен), мм','До края стояка, мм','От стены до ближайшей поверхности трубы, мм','Режим короба','X до грани, мм','Y до грани, мм','Счётчик воды','Низ счётчика от пола, мм','Макс. выступ счётчика от стены, мм','Длина трубы','Стояк','Прибор']];
    proRooms(p).forEach(r=>proRoomInput(r,p).points.forEach((pt,i)=>rows.push([pt.mark||'Т-'+(i+1),ProSheets.pointName(pt),r.name,pt.edge==null?'—':pt.edge+1,ProSheets.mm(pt.offset),ProSheets.mm(pt.height),[pt.label,pt.comment].filter(Boolean).join(' · '),ProSheets.mm(pt.diameter),ProSheets.route(pt)==='vertical'?'Стояк от пола до потолка':ProSheets.route(pt)==='horizontal'?pt.type:pt.type==='Полотенцесушитель'?'Стояк скрыт':'',ProSheets.mm(pt.width),ProSheets.mm(pt.depth),ProSheets.mm(pt.sizeH),ProSheets.mm(pt.riserOffset),ProSheets.mm(pt.pipeAxis),pt.edge==null?'':pt.end?(pt.edge+1)%r.walls.length+1:pt.edge+1,ProSheets.mm(pt.edgeOffset),ProSheets.mm(pt.heightEdge??(ProSheets.isFixture(pt)?pt.height:null)),ProSheets.mm(pt.riserEdge),ProSheets.mm(pt.pipeEdge),pt.boxMode||'',ProSheets.mm(pt.xEdge),ProSheets.mm(pt.yEdge),pt.hasMeter?'Да':'',ProSheets.mm(pt.meterBottom),ProSheets.mm(pt.meterProjection),Eng.isHorizontal(pt)?(pt.pipeMode==='linked'?'Расчётная':'Измеренная'):'',pt.pipeRiserId||'',pt.pipeTo||''])));
    return '\ufeff'+rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');
  }
  function radiatorCSV(p){
    const rows=[['Марка','Помещение','Стена','От угла, мм','Длина, мм','Высота, мм','Низ от пола, мм','Глубина, мм','Примечание']];
    for(const r of proRooms(p))for(const rd of proRoomInput(r,p).radiators)rows.push([rd.mark,r.name,rd.edge+1,ProSheets.mm(rd.offset),ProSheets.mm(rd.w),ProSheets.mm(rd.h),ProSheets.mm(rd.bottom),rd.depthMeasured?ProSheets.mm(rd.depth):'—',!rd.valid||!rd.topOk?'Проверить замеры':rd.depthMeasured?'':'Глубина условная на плане']);
    return '\ufeff'+rows.map(row=>row.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');
  }
  /* ---------- файлы ---------- */
  const dl = (name, data, type) => {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const safe = s => String(s || '').replace(/[\\/:*?"<>|]/g, '-').trim();
  // Explicit allow-list; never serialize a source room, setting or warning message.
  function aiDraftModel(p) {
    const rooms=p.rooms||[], ids=new Map(rooms.map((r,i)=>[r.id,'R'+(i+1)])), floors=new Map();
    const numFields=(o,keys)=>Object.fromEntries(keys.filter(k=>Number.isFinite(o?.[k])).map(k=>[k,o[k]]));
    const enumVal=(v,ok)=>ok.includes(v)?v:null;
    const floorId=r=>{const f=aptRoomFloor(p,r);if(!floors.has(f))floors.set(f,'F'+(floors.size+1));return floors.get(f)};
    const snapshot={...p,layout:JSON.parse(JSON.stringify(p.layout||{}))}, by=new Map(rooms.map(r=>[r.id,r]));
    const warnings=[], rawLinks=aptExplicitLinks(snapshot), ref=q=>({room:ids.get(q.room),kind:q.kind==='wall'||q.kind==='window'?q.kind:'door',index:q.i+1});
    const result=rooms.map((r,i)=>{
      const g=geo(r), stored=p.layout?.[r.id], groupIds=new Map();
      const pose=stored?{...numFields(stored,['x','y','rot']),status:stored.status==='confirmed'?'confirmed':'draft'}:null;
      if(!pose||pose.status!=='confirmed')warnings.push({code:'placement_not_confirmed',room:ids.get(r.id)});
      if(!g.closed)warnings.push({code:'open_outline',room:ids.get(r.id),gapMetres:Number.isFinite(g.gap)?g.gap:null});
      return {id:ids.get(r.id),label:'Помещение '+(i+1),floor:floorId(r),closed:!!g.closed,pose,
        ...numFields(r,['h','drawingHeading']), outlineLocal:(g.contour||g.pts||[]).filter(a=>a.every(Number.isFinite)),
        walls:(r.walls||[]).map((w,j)=>{const th=WallThickness.read(r,j);return {index:j+1,...numFields(w,['len','t','curve']),thicknessMm:th.mm,thicknessSource:th.src,finish:th.finish}}),
        openings:(r.ops||[]).map((o,j)=>{
          if(o.grp&&!groupIds.has(o.grp))groupIds.set(o.grp,'G'+(groupIds.size+1));
          return {index:j+1,group:groupIds.get(o.grp)||null,type:enumVal(o.type,['door','window']),...numFields(o,['wall','w','h','offset','sill','leafW','archRise']),
            doorPurpose:enumVal(o.doorPurpose,['entry','interior']),hinge:enumVal(o.hinge,['a','b']),swing:enumVal(o.swing,['in','out']),passage:!!o.passage,arch:!!o.arch,panoramic:!!o.panoramic,
            windowSurvey:numFields(o.windowSurvey,['fl','fr','checkW','frameW','frameH'])};
        }),
        diagonals:proGeometry(r).diagonals.map(d=>({from:d.a+1,to:d.b+1,metres:d.value,residualMetres:d.residual}))
      };
    });
    const overlapPoses=rooms.filter(r=>p.layout?.[r.id]&&geo(r).closed).map(r=>aptPose(snapshot,r));
    for(let i=0;i<overlapPoses.length;i++)for(let j=i+1;j<overlapPoses.length;j++){
      const a=overlapPoses[i],b=overlapPoses[j];if(floorId(a.r)===floorId(b.r)&&aptPoseOverlap(a,b))warnings.push({code:'overlap',rooms:[ids.get(a.r.id),ids.get(b.r.id)]});
    }
    const links=rawLinks.map(l=>{
      const a=ref(l.a), b=ref(l.b), checkable=p.layout?.[l.a.room]&&p.layout?.[l.b.room];
      if(checkable&&!aptPoseLinkFits(snapshot,l,by))warnings.push({code:'stored_link_mismatch',a,b});
      return {a,b,type:l.type==='wall'||l.type==='balcony'?l.type:'door',placementGapMm:Number.isFinite(l.gap)?l.gap:null};
    });
    return {schema:'zamer-ai-draft/1',purpose:'draft_review_only',units:{length:'m',rotation:'degrees',indices:'1-based'},rooms:result,links,warnings};
  }
  async function aiDraftZip(p) {
    const zip=new JSZip();
    zip.file('draft.json',JSON.stringify(aiDraftModel(p),null,2));
    zip.file('README.txt',[
      'ЧЕРНОВИК ДЛЯ ИИ — не подтверждённый чертёж, не документ БТИ и не резервная копия.',
      'Идентификаторы R/F/G назначены заново. Исходные имена, адрес, контакты, фото, комментарии, смета и настройки не переданы.',
      'Планировка сама по себе может быть конфиденциальной. Перед отправкой третьей стороне проверьте разрешение на передачу.',
      'outlineLocal — вычисленный контур в локальных координатах, не отдельный замер; len — длина стены/хорды, t — поворот от предыдущей, curve — стрела дуги. Все длины в метрах, кроме полей с суффиксом Mm.',
      'Не меняйте исходные замеры, размеры и привязки проёмов, не пересобирайте подтверждённые комнаты. Для черновых комнат предлагайте только сдвиг и поворот целого контура.',
      'placementGapMm — зазор стыковки, а не измеренная толщина. Если thicknessMm = null, не выводите размер толщины и не заменяйте её нулём.',
      'Отдельно перечислите новые конфликты и пересечения, существовавшие до варианта. При неоднозначности не угадывайте: перечислите нужные контрольные замеры и не подтверждайте весь план.'
    ].join('\n')+'\n');
    const blob=await zip.generateAsync({type:'blob',compression:'DEFLATE'});
    if(blob.size>5*1024*1024)throw Error('Черновик больше 5 МиБ. Выгрузка отменена.');
    return blob;
  }
  /* Reuse the exact project calculator used by the editable estimate tab. */
  function estimateModel(p){
    const snapshot=JSON.parse(JSON.stringify(p)),variant=snapshot.v||settings().variant||'s';
    const v=['e','s','p'].includes(variant)?variant:'s',T=projTotals(snapshot,v);
    if([T.w,T.m,T.sub,T.disc,T.total,T.adv,...T.rooms.flatMap(x=>x.L.flatMap(l=>[l.q,l.pr,l.sum]))].some(n=>!Number.isFinite(Number(n))))throw Error('Проверьте объёмы и цены сметы');
    return {project:proProject(snapshot),variant:vName(v),T,discount:num(snapshot.disc),advance:num(snapshot.adv),qa:diagnostics(snapshot,false)};
  }
  const amount=n=>Number(n).toFixed(2).replace('.',',');
  const exact=n=>String(Number(n)).replace('.',',');
  function estimatePages(p){
    const {project,variant,T,discount,advance,qa}=estimateModel(p),S=ProSheets,sections=[];
    const chunks=(rows,n)=>Array.from({length:Math.max(1,Math.ceil(rows.length/n))},(_,i)=>rows.slice(i*n,(i+1)*n));
    for(const rows of chunks(T.rooms,22))sections.push({summary:true,rows});
    for(const x of T.rooms)if(x.L.length){
      const ordered=[...x.L.filter(l=>l.g==='w'),...x.L.filter(l=>l.g==='m')];
      const parts=chunks(ordered,25);parts.forEach((rows,i)=>sections.push({summary:false,room:x,rows,part:i+1,parts:parts.length}));
    }
    const total=sections.length;return sections.map((section,i)=>{
      const items=[{t:'rect',x:8,y:8,w:404,h:281,sw:.5,line:'#111'}];
      const text=(x,y,s,size=3)=>items.push({t:'text',x,y,s:String(s),size,color:'#111',layer:'TEXT'});
      text(16,19,section.summary?'СМЕТА — сводный расчёт':'СМЕТА — работы и материалы',5);
      text(16,28,project.name+' · '+variant,3.8);text(16,35,'Заказчик: '+(project.client||'—')+' · Дата: '+(project.date||'—'));
      if(section.summary){
        const rows=section.rows.map(x=>[x.r.name,x.g.closed?'Замкнут':'Не замкнут',amount(x.rw),amount(x.rm),amount(x.rw+x.rm)]);
        const table=S.table(16,44,[{title:'Помещение',w:118},{title:'Контур',w:48},{title:'Работы, ₽',w:69,align:'end'},{title:'Материалы, ₽',w:69,align:'end'},{title:'Итого, ₽',w:84,align:'end'}],rows,{title:'Стоимость по помещениям',grid:true,size:3.1,rowH:5.7});items.push(...table.items);
        let y=44+table.h+9;
        for(const [label,value] of [['Работы',T.w],['Материалы',T.m],['До скидки',T.sub],['Скидка ('+discount+'%)',-T.disc],['ИТОГО',T.total],['Аванс ('+advance+'%)',T.adv],['Остаток к оплате',T.total-T.adv]]){text(16,y,label+': '+amount(value)+' ₽',label==='ИТОГО'?4:3.2);y+=6.8;}
        if(!T.rooms.some(x=>x.L.length))text(16,234,'Работы и материалы не выбраны. Нулевой итог не является готовой сметой.',3.1);
        else if(T.rooms.some(x=>!x.L.length))text(16,234,'Помещения без выбранных работ и материалов не включены в стоимость.',3.1);
      }else{
        const x=section.room;text(16,42,x.r.name+(section.parts>1?' · часть '+section.part+'/'+section.parts:''));
        const rows=section.rows.map(l=>[l.g==='w'?'Работа':'Материал',l.n,l.u,exact(l.q),exact(l.pr),amount(l.sum)]);
        const table=S.table(16,51,[{title:'Раздел',w:28},{title:'Наименование',w:158},{title:'Ед.',w:22},{title:'Объём',w:42,align:'end'},{title:'Цена, ₽',w:66,align:'end'},{title:'Сумма, ₽',w:72,align:'end'}],rows,{grid:true,size:3.1,rowH:6.2});items.push(...table.items);
        text(16,51+table.h+9,'Итого по помещению: '+amount(x.rw+x.rm)+' ₽ (работы '+amount(x.rw)+'; материалы '+amount(x.rm)+')',3.3);
      }
      if(qa.warnings.length||qa.errors.length)text(16,242,'ПРЕДВАРИТЕЛЬНО: геометрия требует проверки. Проверьте объёмы перед согласованием.',3);
      text(16,255,'Цены из настроек и выбранных расценок объекта. Суммы в рублях, до копеек.');
      text(16,262,'Смета не изменяет обмеры. Отдельная нумерация листов сметы.');
      text(16,277,'Смета · лист '+(i+1)+' / '+total,3.5);
      return {w:420,h:297,items,meta:{kind:'estimate',section:section.summary?'summary':'detail',roomId:section.room?.r.id},no:i+1,total};
    });
  }
  function estimateCSV(p){
    const {variant,T,discount,advance,qa}=estimateModel(p),rows=[['Вариант','Помещение','Раздел','Наименование','Ед.','Объём','Цена, ₽','Сумма, ₽']];
    const add=(...row)=>rows.push(row);
    for(const x of T.rooms){
      for(const l of [...x.L.filter(l=>l.g==='w'),...x.L.filter(l=>l.g==='m')])add(variant,x.r.name,l.g==='w'?'Работы':'Материалы',l.n,l.u,exact(l.q),exact(l.pr),amount(l.sum));
      add(variant,x.r.name,'Итого по помещению','','','','',amount(x.rw+x.rm));
    }
    for(const [label,value] of [['Работы',T.w],['Материалы',T.m],['До скидки',T.sub],['Скидка '+discount+'%',-T.disc],['ИТОГО',T.total],['Аванс '+advance+'%',T.adv],['Остаток к оплате',T.total-T.adv]])add(variant,'Объект',label,'','','','',amount(value));
    if(qa.warnings.length||qa.errors.length)add(variant,'Объект','Предварительно','Проверьте геометрию и объёмы перед согласованием','','','','');
    const cell=(v,i)=>{let x=String(v??'');if(i<5&&/^[\s]*[=+@-]/.test(x))x="'"+x;return '"'+x.replace(/"/g,'""')+'"'};
    return '\ufeff'+rows.map(row=>row.map(cell).join(';')).join('\r\n');
  }
  async function estimatePdfBytes(p){await ProPdf.load('assets/Roboto-Regular.ttf');return ProPdf.make(estimatePages(p));}
  async function combinedPdfBytes(p){
    p=JSON.parse(JSON.stringify(p));assertExport(p);if(!proRooms(p).length)throw Error('Нет замкнутых помещений');
    await ProPdf.load('assets/Roboto-Regular.ttf');return ProPdf.make([...proPages(p),...estimatePages(p)]);
  }
  async function proPdfBytes(p) {
    p=JSON.parse(JSON.stringify(p));assertExport(p);if(!proRooms(p).length)throw Error('Нет замкнутых помещений');
    await ProPdf.load('assets/Roboto-Regular.ttf');
    return ProPdf.make(proPages(p));
  }

  async function documentFiles(p){
    const qa=assertExport(p),pages=proPages(p),files=[],enc=new TextEncoder(),add=(path,v)=>files.push({path:'documents/'+path,bytes:typeof v==='string'?enc.encode(v):v});
    if(!pages.length)throw Error('Нет замкнутых помещений');
    await ProPdf.load('assets/Roboto-Regular.ttf');
    add('drawings.pdf',await ProPdf.make(pages));add('estimate.pdf',await estimatePdfBytes(p));add('estimate.csv',estimateCSV(p));add('designer/plan.dxf',planDXF(p));
    add('designer/model.ifc',planIFC(p));add('designer/project.json',studioJSON(p));add('designer/explication.csv',proCSV(p));add('designer/engineering.csv',engineeringCSV(p));if(proRooms(p).some(r=>r.rads?.length))add('designer/radiators.csv',radiatorCSV(p));
    add('designer/sheets.svg',ProSheets.svgAll(pages));pages.forEach((pg,i)=>add('drawings/sheet-'+(i+1)+'.svg',ProSheets.svg(pg)));
    add('qa.json',JSON.stringify({status:qa.warnings.length?'draft':'generated',warnings:qa.warnings,measurements:qa.measurements,doorCorrections:qa.doorCorrections,pla:'not-produced; import IFC in Archicad',dwg:'not-produced; use DXF'},null,2));
    return files;
  }
  async function documentZip(p){if(window.flushDb&&window.flushDb()===false)throw Error('Сначала сохраните изменения проекта');const q=JSON.parse(JSON.stringify(p));return ZamerZip.encode(q,settings(),id=>PHDB.get(id),await documentFiles(q));}

  /* ---------- вкладка ---------- */
  function vDocs(p) {
    const rooms = proRooms(p);
    const estimateButtons='<div class="card"><h3>Смета объекта</h3><p class="small muted">Смета формируется из выбранной отделки и сохранённых цен. Чертежи не изменяются.</p><div class="grid2"><button class="btn sec" data-a="docs" data-m="estimate-pdf">PDF смета</button><button class="btn sec" data-a="docs" data-m="estimate-csv">CSV смета</button><button class="btn sec" data-a="tab" data-t="est">Редактировать смету</button></div></div>';
    const qa=diagnostics(p),issues=[...qa.errors,...qa.warnings];
    const review='<div class="card"><h3>Внутренняя проверка · что дозамерить</h3>'+ (issues.length?
      '<p class="small muted">Эти замечания не печатаются на чертежах. '+(qa.errors.length?'Исправьте геометрию перед выгрузкой.':'Проверьте недостающие замеры перед передачей документации.')+'</p><ul>'+issues.map(w=>'<li class="small" style="margin:6px 0">'+doEsc(w)+'</li>').join('')+'</ul><button class="btn sec" data-a="docs" data-m="qa-pdf">Отдельный PDF для замерщика</button>':
      '<p class="small muted">Автоматическая проверка не выявила замечаний.</p>')+'</div>';
    if (!rooms.length) return '<div class="card"><h3>Документация</h3><p class="small muted">Сначала замкните контур хотя бы одного помещения на вкладке «Замер» — тогда соберутся листы.</p><p class="hint" id="docsmsg"></p></div>'+review+estimateButtons;
    const U = ui();
    const idx = Math.min(U.docsRoom || 0, rooms.length - 1);
    U.docsRoom = idx;
    const r = rooms[idx];
    const project = proProject(p), room = proRoomInput(r, p);
    const pages=proPages(p),plan=pages.find(pg=>pg.meta.kind==='plan'&&pg.meta.roomId===r.id),elevs=pages.filter(pg=>pg.meta.kind==='elev'&&pg.meta.roomId===r.id),engineering=pages.filter(pg=>['levels','engineering'].includes(pg.meta.kind)&&pg.meta.roomId===r.id);
    const geo = proGeometry(r), st = ProSheets.heightStats(proHeights(r));
    const warn = geo.ok ? '' : '<p class="small" style="color:#c0392b;margin:6px 0 0">⚠ Диагонали расходятся на ' + geo.gap + ' мм — проверьте углы (допуск 10 мм).</p>';
    const chips = rooms.map((x, i) => '<button class="chip" data-a="docsroom" data-i="' + i + '" aria-pressed="' + (i === idx) + '">' + doEsc(x.name || ('Помещение ' + (i + 1))) + '</button>').join('');
    return '<div class="card"><h3>Документация объекта</h3>' +
      '<p class="small muted" style="margin:0 0 8px">Обмерный план, развёртки стен и отдельные инженерные листы при наличии замеров. Высоты по углам: ' + st.min + '–' + st.max + ' мм (средняя ' + st.avg + ' мм).</p>' +
      '<div class="chips">' + chips + '</div>' + warn +
      '<div class="grid2" style="margin-top:10px"><button class="btn" data-a="docs" data-m="zip">Скачать весь пакет (ZIP)</button>' +
      '<button class="btn sec" data-a="docs" data-m="pdf">PDF чертежи</button>' +
      '<button class="btn sec" data-a="docs" data-m="combined-pdf">PDF чертежи + смета</button>' +
      '<button class="btn sec" data-a="docs" data-m="dxf">DXF (AutoCAD)</button>' +
      '<button class="btn sec" data-a="docs" data-m="ifc">IFC (Archicad)</button>' +
      '<button class="btn sec" data-a="docs" data-m="svg">SVG</button>' +
      '<button class="btn sec" data-a="docs" data-m="csv">CSV (экспликация)</button></div>' +
      '<p class="hint" id="docsmsg"></p>' +
      '<p class="small muted">DWG не выгружается: открытого генератора DWG не существует — берите DXF, он открывается в AutoCAD и ArchiCAD. Формат PLA закрыт Graphisoft; для ArchiCAD выгружается IFC (открывается через «Открыть IFC»).</p></div>' +
      review+estimateButtons+pages.filter(pg=>pg.meta.kind==='overall').map(pg=>'<div class="card"><h3>Общий план</h3><div class="sheet">'+ProSheets.svg(pg)+'</div></div>').join('') + '<div class="card"><h3>Лист · Обмерный план помещения</h3><div class="sheet">' + ProSheets.svg(plan) + '</div></div>' +
      elevs.map(elev=>'<div class="card"><h3>Лист · Развёртки стен</h3><div class="sheet">' + ProSheets.svg(elev) + '</div></div>').join('') +
      engineering.map(pg=>'<div class="card"><h3>Лист · '+doEsc(pg.meta.title)+'</h3><div class="sheet">'+ProSheets.svg(pg)+'</div></div>').join('');
  }

  function heightsCard(r) {
    const hv = proHeights(r), st = ProSheets.heightStats(hv), geo = proGeometry(r);
    const rows = hv.map((h, i) => '<label class="f" style="display:flex;gap:8px;align-items:center">Угол ' + (i + 1) +
      '<input inputmode="numeric" data-hv="' + i + '" value="' + h + '" style="max-width:110px;margin-left:auto"><span class="small muted">мм</span></label>').join('');
    return '<div class="card"><h3>Высоты углов</h3>' +
      '<p class="small muted" style="margin:0 0 8px">У каждого угла своя высота: ' + st.min + '–' + st.max + ' мм. Для ровного потолка задайте одно значение и примените ко всем.</p>' +
      rows + '<label class="f">Отметка чистого пола относительно 0.000 объекта, мм<input inputmode="decimal" data-floor-level value="'+(Number.isFinite(r.floorZmm)?r.floorZmm:'')+'" placeholder="Не измерено"></label>' +
      '<div class="row wrap" style="margin-top:8px"><input id="hvAll" inputmode="numeric" placeholder="Высота, мм" style="max-width:150px;min-height:44px">' +
      '<button class="btn ghost sm" data-a="hvall">Применить ко всем углам</button>' +
      '<button class="btn ghost sm" data-a="hvavg">Взять среднее</button></div>' +
      (geo.ok ? '' : '<p class="small" style="color:#c0392b;margin:8px 0 0">⚠ Диагонали расходятся на ' + geo.gap + ' мм (допуск 10 мм) — проверьте углы.</p>') +
      '</div>';
  }

  /* ---------- установка ---------- */
  function proUpload() {
    const oldVProject = eval('vProject');
    vProject = function () {
      let h = oldVProject.apply(this, arguments);
      const pp = app();
      if(pp && state().tab==='est'){
        const b='<div class="card"><h3>Выгрузка сметы</h3><div class="grid2"><button class="btn sec" data-a="docs" data-m="estimate-pdf">PDF смета</button><button class="btn sec" data-a="docs" data-m="estimate-csv">CSV смета</button></div><p class="hint" id="docsmsg"></p></div>';
        const i=h.lastIndexOf('<div class="foot">');h=i>=0?h.slice(0,i)+b+h.slice(i):h+b;
      }
      if (pp && state().tab === 'docs') {
        const body = vDocs(pp);
        const i = h.lastIndexOf('<div class="foot">');
        h = i >= 0 ? h.slice(0, i) + body + h.slice(i) : h + body;
      }
      return h;
    };
    const oldVRoom = eval('vRoom');
    vRoom = function () {
      let h = oldVRoom.apply(this, arguments);
      const rr = curRoom();
      if (!rr || state().view !== 'room' || ui().roomEst) return h;
      const card = heightsCard(rr);
      const i = h.lastIndexOf('<div class="foot">');
      return i >= 0 ? h.slice(0, i) + card + h.slice(i) : h + card;
    };
    /* Client PDF contains both independent sections; drawings-only still available in Docs. */
    if (typeof makeAndSend === 'function') {
      makeAndSend = async function (p, mode) {
        try {
          const hasDrawings=proRooms(p).length>0;
          if(hasDrawings&&assertExport(p).warnings.length&&!confirm('Есть замечания к замерам. Выгрузить чертежи с текущими замерами? Список — в разделе «Документация».'))return;
          const pdf=hasDrawings?await combinedPdfBytes(p):await estimatePdfBytes(p);
          const name=safe((p&&p.name)||'Объект')+(hasDrawings?' — чертежи и смета.pdf':' — смета.pdf');
          const file = new File([pdf], name, { type: 'application/pdf' });
          if (mode === 'share' && navigator.canShare && navigator.canShare({ files: [file] })) {
            try { await navigator.share({ files: [file], title: name }); return; } catch (e) { /* сохраняем файлом */ }
          }
          dl(name, pdf, 'application/pdf');
          doToast('PDF сохранён: ' + name);
        } catch (err) { doToast('Ошибка PDF: ' + err.message); }
      };
    }
    /* Keep estimate and its comparison reachable; leave unrelated tabs unchanged. */
    const drop = new Set(['foreman', 'design', 'furn', 'fence']);
    for (const name of ['TABS25', 'MAIN_TABS27', 'MORE_TABS27']) {
      let arr;
      try { arr = eval(name); } catch (e) { continue; }
      if (!Array.isArray(arr)) continue;
      for (let i = arr.length - 1; i >= 0; i--) if (drop.has(arr[i][0])) arr.splice(i, 1);
      if (name === 'MAIN_TABS27' && !arr.some(x => x[0] === 'docs')) arr.push(['docs', 'Документация']);
    }
    /* Only the unrelated fence calculator stays hidden. */
    const cut = document.createElement('style');
    cut.textContent = '[data-a="fexport"],[data-a="fcalc"]{display:none!important}';
    document.head.appendChild(cut);

    /* Подсветка ошибки геометрии на интерактивном плане: если диагонали расходятся
       больше 15 мм, контур обводится красным пунктиром и рисуется предупреждение. */
    if (typeof planCanvas === 'function') {
      const oldPlan = planCanvas;
      planCanvas = function (ctx, room, x, y, W, H) {
        oldPlan.apply(this, arguments);
        try {
          const g = proGeometry(room);
          if (!g.ok) {
            const P = planPrims(room, W, H, 34);
            if (P && P.sp && P.sp.length > 2) {
              ctx.save(); ctx.translate(x, y);
              ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 2.5; ctx.setLineDash([5, 4]);
              ctx.beginPath();
              P.sp.slice(0, -1).forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
              ctx.closePath(); ctx.stroke();
              ctx.setLineDash([]);
              ctx.fillStyle = '#c0392b'; ctx.font = 'bold 10px ' + (typeof PF !== 'undefined' ? PF : 'sans-serif');
              ctx.fillText('⚠ диагонали: ' + g.gap + ' мм', 10, 18);
              ctx.restore();
            }
          }
        } catch (e) { /* план без геометрии — пропускаем */ }
      };
    }

    /* Автопереход намеренно НЕ на input: фокус переводится в saveHeight после blur/Enter. */

    document.title = 'Замер — обмерная документация';
    const t = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (t) t.setAttribute('content', 'Замер');
  }

  /* ---------- обработчики ---------- */
  document.addEventListener('click', async e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-a]') : null;
    if (!el) return;
    const a = el.dataset.a;
    if (a === 'docsroom') { ui().docsRoom = +el.dataset.i; doRender(); return; }
    if (a === 'hvall' || a === 'hvavg') {
      const r = curRoom(); if (!r) return;
      const box = document.getElementById('hvAll');
      let v = Number(String(box ? box.value : '').replace(',', '.'));
      if (!Number.isFinite(v) || v <= 0) {
        const cur = proHeights(r);
        v = a === 'hvavg' ? Math.round(cur.reduce((s, x) => s + x, 0) / cur.length) : cur[0];
      }
      if(v<500||v>15000){doToast('Высота должна быть от 500 до 15000 мм');return;}
      const old={hv:r.hv,h:r.h,hpts:r.hpts?{...r.hpts}:undefined};proSetHeights(r, proHeights(r).map(() => v));
      if(!doSave()){Object.assign(r,old);doToast('Высоты не сохранены');return;}doRender(); doToast('Высота ' + Math.round(v) + ' мм применена ко всем углам');
      return;
    }
    if (a === 'aiDraftZip') {
      const p=app();if(!p)return;
      el.disabled=true;
      try{dl('Zamer_AI_Draft.zip',await aiDraftZip(p),'application/zip');doToast('Черновик для ИИ сохранён.')}
      catch(e){doToast('Не удалось выгрузить черновик: '+e.message)}
      finally{el.disabled=false}
      return;
    }
    if (a !== 'docs') return;
    const p = app(); if (!p) return;
    syncHeightsFromDom(curRoom());
    const msg = document.getElementById('docsmsg');
    const set = s => { if (msg) msg.textContent = s; };
    const m = el.dataset.m;
    try {
      set('Готовлю ' + String(m).toUpperCase() + '…');
      const name = safe(p.name || 'Объект');
      if (m === 'qa-pdf') { dl(name+' — что дозамерить.pdf',await measurementReportPdf(p),'application/pdf');set('Внутренняя ведомость сохранена отдельно.');return; }
      if (m === 'estimate-pdf') { dl(name+' — смета.pdf',await estimatePdfBytes(p),'application/pdf');set('Смета PDF сохранена.');return; }
      if (m === 'estimate-csv') { dl(name+' — смета.csv',estimateCSV(p),'text/csv;charset=utf-8');set('Смета CSV сохранена.');return; }
      if(['combined-pdf','pdf','dxf','ifc','svg','zip'].includes(m)){const qa=assertExport(p);if(qa.warnings.length&&!confirm('Есть замечания к замерам. Список находится в разделе «Внутренняя проверка». Выгрузить чертежи с текущими замерами без замечаний на листах?')){set('Выгрузка отменена.');return;}}
      if (m === 'combined-pdf') { dl(name+' — чертежи и смета.pdf',await combinedPdfBytes(p),'application/pdf');set('PDF с чертежами и сметой сохранён.');return; }
      if (m === 'pdf') { dl(name + ' — обмерный чертёж.pdf', await proPdfBytes(p), 'application/pdf'); set('PDF сохранён.'); return; }
      if (m === 'dxf') { dl(name + ' — план.dxf', eval('planDXF')(p), 'application/dxf'); set('DXF сохранён: слои WALLS_INNER, WALLS_HATCH, DIMENSIONS, OPENINGS, ENGINEERING, HEIGHTS, TEXT.'); return; }
      if (m === 'ifc') { dl(name + ' — модель.ifc', eval('planIFC')(p), 'model/ifc'); set('IFC сохранён. Проверьте импорт и геометрию в вашей CAD/BIM-программе.'); return; }
      if (m === 'svg') { assertExport(p);dl(name + ' — листы.svg', ProSheets.svgAll(proPages(p)), 'image/svg+xml'); set('SVG сохранён.'); return; }
      if (m === 'csv') { dl(name + ' — экспликация.csv', proCSV(p), 'text/csv;charset=utf-8'); set('CSV сохранён, без сметных разделов.'); return; }
      if (m === 'zip') {
        const bytes=await documentZip(p);
        dl(name + ' — обмерный пакет.zip', bytes, 'application/zip');
        set('Пакет сохранён: чертежи, смета PDF/CSV, DXF, IFC, JSON, SVG и резервная копия объекта.');
        return;
      }
    } catch (err) {
      set('Ошибка: ' + err.message);
    }
  });

  /* Ввод высоты угла: сохраняем, когда пользователь закончил с полем (blur/Enter),
     и только тогда переводим фокус на следующее поле. На каждый символ фокус не трогаем —
     иначе в поле попадает одна цифра, а в модель уходит мусор. */
  const HV_MIN = 500, HV_MAX = 15000;
  const hvValue = el => {
    const v = Number(String(el.value == null ? '' : el.value).replace(',', '.').trim());
    return Number.isFinite(v) ? v : null;
  };
  function saveHeight(el, advance) {
    const r = curRoom(); if (!r) return false;
    const i = +el.dataset.hv, v = hvValue(el);
    const hv = proHeights(r);
    if (v == null || v < HV_MIN || v > HV_MAX) {          // не число или вне диапазона — возвращаем прежнее
      el.value = hv[i] == null ? '' : hv[i];
      doToast('Высота должна быть от ' + HV_MIN + ' до ' + HV_MAX + ' мм');
      return false;
    }
    const old={hv:r.hv,h:r.h,hpts:r.hpts?{...r.hpts}:undefined};hv[i] = Math.round(v);
    proSetHeights(r, hv);
    if(!doSave()){Object.assign(r,old);el.value=proHeights(r)[i];doToast('Высота не сохранена');return false;}
    if (advance) {
      const inputs = [...document.querySelectorAll('[data-hv]')];
      const k = inputs.indexOf(el);
      if (k >= 0 && k + 1 < inputs.length) inputs[k + 1].focus();
    }
    return true;
  }
  document.addEventListener('change', e => {
    const el = e.target;
    if(el?.dataset?.floorLevel!=null){const r=curRoom();if(!r)return;const old=r.floorZmm,v=el.value.trim(),n=Number(v.replace(',','.'));if(v&&(!Number.isFinite(n)||Math.abs(n)>100000)){el.value=old??'';doToast('Некорректная отметка пола');return;}if(v)r.floorZmm=Math.round(n);else delete r.floorZmm;if(!doSave()){if(old===undefined)delete r.floorZmm;else r.floorZmm=old;el.value=old??'';doToast('Отметка не сохранена');}return;}
    if (!el || !el.dataset || el.dataset.hv == null) return;
    saveHeight(el, true);
  });
  document.addEventListener('keydown', e => {
    const el = e.target;
    if (!el || !el.dataset || el.dataset.hv == null) return;
    if (e.key === 'Enter') { e.preventDefault(); if (saveHeight(el, true)) el.blur(); }
  });

  /* Перед выгрузкой подбираем всё, что пользователь мог не подтвердить: читаем поля из DOM. */
  function syncHeightsFromDom(r) {
    if (!r) return;
    const inputs = [...document.querySelectorAll('[data-hv]')];
    if (!inputs.length) return;
    const hv = proHeights(r);
    let touched = false;
    inputs.forEach(el => {
      const i = +el.dataset.hv, v = hvValue(el);
      if (Number.isFinite(i) && v != null && v >= HV_MIN && v <= HV_MAX && Math.round(v) !== hv[i]) { hv[i] = Math.round(v); touched = true; }
    });
    if (touched) { proSetHeights(r, hv); doSave(); }
  }

  /* Починка данных после сбоя автоперехода: высоты вне диапазона и «средняя» больше 6 м. */
  function repairHeights() { return 0; } // no silent rewriting of historic measurements

  const start = () => {
    try { repairHeights(); } catch (e) { console.warn('pro-docs: repair', e); }
    try { proUpload(); } catch (e) { console.warn('pro-docs:', e); }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  window.ProDocs = { RELEASE, floorModels, automaticDoorCorrections, derivedOpeningMap, renderOpenings, drawingDiagonals, proHeights, proSetHeights, proGeometry, proPages, proRoomInput, proCSV, engineeringCSV, radiatorCSV, vDocs, modelDXF, elevationDXF, proPdfBytes, estimateModel, estimatePages, estimateCSV, estimatePdfBytes, combinedPdfBytes, documentFiles, documentZip, diagnostics, assertExport, measurementReportPages, measurementReportPdf };
})();

