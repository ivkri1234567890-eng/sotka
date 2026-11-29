/* Shared openings. Metres internally; no inferred wall thickness. */
const SurveyLinks=(()=>{
 const clone=x=>JSON.parse(JSON.stringify(x));
 const near=(a,b)=>Math.abs(a-b)<1e-6;
 const endpoint=(p,e)=>{const r=p.rooms.find(r=>r.id===e.room),o=r?.ops?.find(o=>o.surveyDoorId===e.door);return {r,o}};
 const links=p=>p.doorLinks||[];
 const linked=(p,r,o)=>links(p).find(l=>[l.a,l.b].some(e=>e.room===r.id&&e.door===o.surveyDoorId));
 const thickness=w=>w?.surveyThickness||{source:'unknown',value:null,finish:''};
 const known=t=>t?.source!=='unknown'&&Number.isFinite(t?.value);
 const gap=l=>known(l.thickness)?l.thickness.value:.1;
 const world=(p,r)=>{const l=placement(p,r),T=roomTransform23(r,l.rot);return q=>{const v=T(q);return[v[0]+l.x,v[1]+l.y]}};
 function opening(r,o,allowOpen=false){
  if(!r||!o||o.type!=='door'||o.grp||o.doorPurpose==='entry')throw Error('Нужны две межкомнатные двери без балконного блока');
  if(!allowOpen&&!geo(r).closed)throw Error('Сначала замкните контур «'+r.name+'»');
  const a=opAt(r,o);
  if(!a||a.s.curve||o.offset==null||!Number.isFinite(o.offset)||o.offset<0||!(o.w>0)||!(o.h>0)||o.offset+o.w>a.s.length+.001)throw Error('Проверьте прямую стену и отступ двери в «'+r.name+'»');
  if(r.h&&o.h>r.h+.001)throw Error('Дверь выше потолка в «'+r.name+'»');
  return a;
 }
 function candidate(p,r,o,t,v,space){
  if(r===t)throw Error('Выберите другое помещение');
  if(hasFloors(p)&&floorOf(p,r)!==floorOf(p,t))throw Error('Двери находятся на разных этажах');
  const a=opening(r,o),b=opening(t,v);
  if(!near(o.w,v.w)||!near(o.h,v.h))throw Error('Согласуйте ширину и высоту дверей');
  if(!Number.isFinite(space)||space<0||space>2)throw Error('Толщина стены должна быть от 0 до 2000 мм');
  const A=world(p,r),zero=A([0,0]),n=inwardN(r,a.s,(a.t0+a.t1)/2),nn=A(n),normal=[nn[0]-zero[0],nn[1]-zero[1]];
  const bn=inwardN(t,b.s,(b.t0+b.t1)/2),rot=((Math.atan2(-normal[1],-normal[0])-Math.atan2(bn[1],bn[0]))*180/Math.PI+720)%360;
  const B=roomTransform23(t,rot),mid=A(a.s.at((a.t0+a.t1)/2)),bm=B(b.s.at((b.t0+b.t1)/2));
  return {x:mid[0]-normal[0]*space-bm[0],y:mid[1]-normal[1]*space-bm[1],rot};
 }
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 function inside(poly,q){
  let hit=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){
   const a=poly[j],b=poly[i],L=Math.hypot(b[0]-a[0],b[1]-a[1]);
   if(Math.abs(cross(a,b,q))<1e-7*Math.max(1,L)&&q[0]>=Math.min(a[0],b[0])-1e-7&&q[0]<=Math.max(a[0],b[0])+1e-7&&q[1]>=Math.min(a[1],b[1])-1e-7&&q[1]<=Math.max(a[1],b[1])+1e-7)return false;
   if((a[1]>q[1])!==(b[1]>q[1])&&q[0]<(b[0]-a[0])*(q[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;
  }return hit;
 }
 function overlaps(a,b){
  for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++){
   const A=a[i],B=a[(i+1)%a.length],C=b[j],D=b[(j+1)%b.length];
   if(cross(A,B,C)*cross(A,B,D)<-1e-12&&cross(C,D,A)*cross(C,D,B)<-1e-12)return true;
  }
  if(a.some(q=>inside(b,q))||b.some(q=>inside(a,q)))return true;
  // Coincident edges/identical polygons need an interior sample as well.
  for(const [poly,other] of [[a,b],[b,a]]){
   const sign=Math.sign(poly.reduce((s,p,i)=>s+p[0]*poly[(i+1)%poly.length][1]-p[1]*poly[(i+1)%poly.length][0],0));
   for(let i=0;i<poly.length;i++){
    const p=poly[i],q=poly[(i+1)%poly.length],L=Math.hypot(q[0]-p[0],q[1]-p[1]);if(L<1e-6)continue;
    const v=[(p[0]+q[0])/2-sign*(q[1]-p[1])/L*1e-5,(p[1]+q[1])/2+sign*(q[0]-p[0])/L*1e-5];
    if(inside(poly,v)&&inside(other,v))return true;
   }
  }return false;
 }
 function contains(outer,inner){
  const boundary=q=>outer.some((a,i)=>{const b=outer[(i+1)%outer.length];return Math.abs(cross(a,b,q))<1e-7&&q[0]>=Math.min(a[0],b[0])-1e-7&&q[0]<=Math.max(a[0],b[0])+1e-7&&q[1]>=Math.min(a[1],b[1])-1e-7&&q[1]<=Math.max(a[1],b[1])+1e-7});
  if(inner.some(q=>!inside(outer,q)&&!boundary(q)))return false;
  for(let i=0;i<outer.length;i++)for(let j=0;j<inner.length;j++){const a=outer[i],b=outer[(i+1)%outer.length],c=inner[j],d=inner[(j+1)%inner.length];if(cross(a,b,c)*cross(a,b,d)<-1e-12&&cross(c,d,a)*cross(c,d,b)<-1e-12)return false}
  return true;
 }
 function collisions(p,affected){
  const rooms=p.rooms.filter(r=>geo(r).closed),out=[];
  for(let i=0;i<rooms.length;i++)for(let j=i+1;j<rooms.length;j++){
   const a=rooms[i],b=rooms[j];if(affected&&!affected.has(a.id)&&!affected.has(b.id))continue;
   if(hasFloors(p)&&floorOf(p,a)!==floorOf(p,b))continue;
   if(overlaps(roomShape(a,placement(p,a).rot).map(q=>[q[0]+placement(p,a).x,q[1]+placement(p,a).y]),roomShape(b,placement(p,b).rot).map(q=>[q[0]+placement(p,b).x,q[1]+placement(p,b).y])))out.push(a.name+' / '+b.name);
  }return out;
 }
 function component(p,id){const seen=new Set([id]);let more=true;while(more){more=false;for(const l of links(p))if(seen.has(l.a.room)||seen.has(l.b.room))for(const e of [l.a,l.b])if(!seen.has(e.room)){seen.add(e.room);more=true}}return seen}
 function setThickness(p,r,wi,t){
  const queue=[[r.id,wi]],seen=new Set();
  while(queue.length){const [rid,i]=queue.shift(),key=rid+':'+i;if(seen.has(key))continue;seen.add(key);const room=p.rooms.find(r=>r.id===rid);if(!room?.walls[i])continue;room.walls[i].surveyThickness=clone(t);
   for(const l of links(p)){const a=endpoint(p,l.a),b=endpoint(p,l.b);if(!a.o||!b.o)continue;
    if(a.r.id===rid&&a.o.wall-1===i){l.thickness=clone(t);queue.push([b.r.id,b.o.wall-1])}
    if(b.r.id===rid&&b.o.wall-1===i){l.thickness=clone(t);queue.push([a.r.id,a.o.wall-1])}
   }
  }
 }
 function validate(p){
  if(p.doorLinks==null)return;
  if(!Array.isArray(p.doorLinks)||p.doorLinks.length>500)throw Error('Повреждены связи дверей');
  for(const r of p.rooms){const seen=new Set();for(const o of r.ops||[])if(o.surveyDoorId!=null){if(typeof o.surveyDoorId!=='string'||!/^[-\w]{1,80}$/.test(o.surveyDoorId)||seen.has(o.surveyDoorId))throw Error('Повреждён идентификатор связанной двери');seen.add(o.surveyDoorId)}}
  const used=new Set(),ids=new Set(),edges=[];
  for(const l of links(p)){
   if(!l||typeof l.id!=='string'||ids.has(l.id)||!l.a||!l.b)throw Error('Повреждена связь двери');ids.add(l.id);
   for(const e of [l.a,l.b]){const key=e.room+'|'+e.door;if(typeof e.door!=='string'||used.has(key))throw Error('Дверь уже связана');used.add(key)}
   const a=endpoint(p,l.a),b=endpoint(p,l.b);opening(a.r,a.o,true);opening(b.r,b.o,true);
   if(a.r===b.r||!near(a.o.w,b.o.w)||!near(a.o.h,b.o.h)||!near(a.o.w,l.w)||!near(a.o.h,l.h))throw Error('Размеры связанной двери не согласованы');
   if(hasFloors(p)&&floorOf(p,a.r)!==floorOf(p,b.r))throw Error('Связь дверей между разными этажами');
   if(component({doorLinks:edges},l.a.room).has(l.b.room))throw Error('Замкнутая цепочка связей пока не поддерживается: оставьте одну дверь независимой');
   if(!l.thickness||!['unknown','measured','document'].includes(l.thickness.source)||known(l.thickness)&&(!(l.thickness.value>0)||l.thickness.value>2)||l.thickness.source!=='unknown'&&!known(l.thickness))throw Error('Повреждена толщина общей стены');
   edges.push(l);
  }
 }
 function sync(p,previous){
  for(const r of p.rooms)for(const o of r.ops||[])delete o.surveyHideSwing;
  if(!links(p).length)return;
  // Deleting one side only removes the relationship, never the other opening.
  p.doorLinks=links(p).filter(l=>endpoint(p,l.a).o&&endpoint(p,l.b).o);
  const affected=new Set();
  for(const l of links(p)){
   const a=endpoint(p,l.a),b=endpoint(p,l.b),old=previous?.doorLinks?.find(v=>v.id===l.id);
   for(const k of ['w','h']){
    const av=a.o[k],bv=b.o[k],base=old?.[k]??l[k];
    if(!near(av,bv)&&!near(av,base)&&!near(bv,base))throw Error('Обе стороны двери изменены по-разному. Согласуйте '+(k==='w'?'ширину':'высоту'));
    l[k]=!near(av,base)?av:!near(bv,base)?bv:l[k];a.o[k]=b.o[k]=l[k];
   }
   setThickness(p,a.r,a.o.wall-1,l.thickness);
   l.needsAlignment=!geo(a.r).closed||!geo(b.r).closed;
  }
  validate(p);
  for(const l of links(p))endpoint(p,l.b).o.surveyHideSwing=true;
  const done=new Set();
  for(const first of links(p)){
   if(done.has(first.a.room))continue;
   const members=component(p,first.a.room),changed=[...members].find(id=>previous?.layout?.[id]&&JSON.stringify(previous.layout[id])!==JSON.stringify(p.layout?.[id]));
   const leafChanged=previous&&[...members].find(id=>{const now=p.rooms.find(r=>r.id===id),old=previous.rooms.find(r=>r.id===id);return now?.ops?.some(o=>{const v=old?.ops?.find(v=>v.surveyDoorId&&v.surveyDoorId===o.surveyDoorId);return v&&(o.hinge!==v.hinge||o.swing!==v.swing)})});
   const root=changed||leafChanged||first.a.room,queue=[root];done.add(root);
   while(queue.length){const rid=queue.shift();affected.add(rid);
    for(const l of links(p)){
     const from=l.a.room===rid?l.a:l.b.room===rid?l.b:null;if(!from||l.needsAlignment)continue;
     const to=from===l.a?l.b:l.a;if(done.has(to.room))continue;
     const a=endpoint(p,from),b=endpoint(p,to);p.layout=p.layout||{};p.layout[b.r.id]=candidate(p,a.r,a.o,b.r,b.o,gap(l));
     const A=world(p,a.r),B=world(p,b.r),a0=A([0,0]),b0=B([0,0]),at=A(geo(a.r).segments[a.o.wall-1].tangent(.5)),bt=B(geo(b.r).segments[b.o.wall-1].tangent(.5)),same=(at[0]-a0[0])*(bt[0]-b0[0])+(at[1]-a0[1])*(bt[1]-b0[1])>0;
     if(a.o.hinge)b.o.hinge=same?a.o.hinge:a.o.hinge==='a'?'b':'a';
     if(a.o.swing)b.o.swing=a.o.swing==='in'?'out':'in';
     done.add(to.room);queue.push(to.room);
    }
   }
  }
  const bad=collisions(p,affected);if(bad.length)throw Error('Помещения пересекаются: '+bad.join('; ')+'. Проверьте контуры, дверь и отступы. Изменения отменены.');
 }
 function join(p,r,o,other,v,dimensions,wallThickness){
  if(linked(p,r,o)||linked(p,other,v))throw Error('Сначала разорвите прежнюю связь этой двери');
  if(component(p,r.id).has(other.id))throw Error('Замкнутая цепочка комнат пока не поддерживается. Эта дверь должна остаться независимой.');
  o.surveyDoorId=o.surveyDoorId||uid()+uid();v.surveyDoorId=v.surveyDoorId||uid()+uid();
  o.w=v.w=dimensions.w;o.h=v.h=dimensions.h;
  const l={id:uid()+uid(),a:{room:r.id,door:o.surveyDoorId},b:{room:other.id,door:v.surveyDoorId},w:o.w,h:o.h,thickness:clone(wallThickness)};
  p.doorLinks=links(p).concat(l);setThickness(p,r,o.wall-1,wallThickness);sync(p);return l;
 }
 return {clone,endpoint,links,linked,thickness,known,gap,world,candidate,inside,overlaps,contains,collisions,component,setThickness,validate,sync,join};
})();
