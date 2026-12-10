/* Lightweight read-only 2D DXF preview. Not a CAD converter: unsupported
   entities are counted and visibly reported instead of silently discarded. */
(function(root){
  'use strict';
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const decode=bytes=>{let s;try{s=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch(e){s=new TextDecoder('windows-1251').decode(bytes);}return s};
  function render(bytes){
    const text=typeof bytes==='string'?bytes:decode(bytes),rows=text.replace(/^\ufeff/,'').split(/\r?\n/);while(rows.length&&rows.at(-1)==='')rows.pop();
    if(rows.length%2)throw Error('Неполная пара код/значение DXF');
    const pairs=[];for(let i=0;i<rows.length;i+=2){const c=Number(rows[i].trim());if(!/^\s*\d+\s*$/.test(rows[i])||!Number.isInteger(c))throw Error('Некорректный код DXF');pairs.push([c,rows[i+1]]);}
    let section='',entity=null,found=false,eof=false;const entities=[];
    for(let i=0;i<pairs.length;i++){const [c,v0]=pairs[i],v=v0.trim();if(c===0){
        if(entity){entities.push(entity);entity=null;}
        if(v==='SECTION'){section=pairs[i+1]?.[1].trim();if(section==='ENTITIES')found=true;continue;}
        if(v==='ENDSEC'){section='';continue;}if(v==='EOF'){eof=true;break;}
        if(section==='ENTITIES')entity={type:v,pairs:[]};
      }else if(entity)entity.pairs.push([c,v0]);}
    if(!found||!eof)throw Error('DXF не содержит полной секции ENTITIES/EOF');
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;const shapes=[],unsupported=new Map();
    function point(x,y){if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('Некорректные координаты DXF');y=-y;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);return [x,y]}
    const xy=p=>p.join(','),path=(pts,close=false)=>'<path d="M'+pts.map(xy).join(' L')+(close?' Z':'')+'"';
    function arc(cx,cy,r,a,b){if(!(r>0))throw Error('Неверный радиус DXF');if(!Number.isFinite(a)||!Number.isFinite(b))throw Error('Неверные углы DXF');const sweep=((b-a)%360+360)%360||360;const n=Math.max(8,Math.ceil(sweep/4));return Array.from({length:n+1},(_,i)=>{const t=(a+sweep*i/n)*Math.PI/180;return point(cx+r*Math.cos(t),cy+r*Math.sin(t));})}
    for(const e of entities){
      const p=e.pairs,get=(c,d)=>p.find(x=>x[0]===c)?.[1]?.trim()??d,num=(c,d)=>Number(get(c,d)),layer=get(8,'0'),w=layer==='WALLS_INNER'?2.3:layer==='WALLS_HATCH'?1.2:.9,style=' fill="none" stroke="#222" stroke-width="'+w+'" vector-effect="non-scaling-stroke"'+(get(6)==='DASHED'?' stroke-dasharray="4 4"':'');
      const vertices=()=>{const v=[];for(const [c,s] of p){if(c===10)v.push([Number(s),NaN,0]);else if(c===20&&v.length)v.at(-1)[1]=Number(s);else if(c===42&&v.length)v.at(-1)[2]=Number(s);}return v};
      switch(e.type){
        case 'LINE': shapes.push(path([point(num(10),num(20)),point(num(11),num(21))])+style+'/>');break;
        case 'LWPOLYLINE': {const v=vertices(),closed=!!(num(70,0)&1);if(v.length<2)throw Error('Пустая полилиния');const pts=[];for(let i=0;i<v.length;i++){const a=v[i],b=v[(i+1)%v.length];pts.push(point(a[0],a[1]));if((i===v.length-1&&!closed)||!a[2])continue;const dx=b[0]-a[0],dy=b[1]-a[1],theta=4*Math.atan(a[2]),L=Math.hypot(dx,dy),off=L/(2*Math.tan(theta/2)),cx=(a[0]+b[0])/2-dy/L*off,cy=(a[1]+b[1])/2+dx/L*off,R=Math.hypot(a[0]-cx,a[1]-cy),start=Math.atan2(a[1]-cy,a[0]-cx),n=Math.max(4,Math.ceil(Math.abs(theta)*20));for(let j=1;j<n;j++){const t=start+theta*j/n;pts.push(point(cx+R*Math.cos(t),cy+R*Math.sin(t)));}}shapes.push(path(pts,closed)+style+'/>');break;}
        case 'CIRCLE':{const c=point(num(10),num(20)),r=num(40);if(!(r>0))throw Error('Неверный радиус DXF');point(c[0]-r,-c[1]-r);point(c[0]+r,-c[1]+r);shapes.push('<circle cx="'+c[0]+'" cy="'+c[1]+'" r="'+r+'"'+style+'/>');break;}
        case 'ARC':shapes.push(path(arc(num(10),num(20),num(40),num(50),num(51)))+style+'/>');break;
        case 'TEXT':{const q=point(num(72,0)?num(11,num(10)):num(10),num(72,0)?num(21,num(20)):num(20)),size=num(40,2.5),s=get(1,'').replace(/\\U\+([\dA-F]{4})/gi,(_,h)=>String.fromCharCode(parseInt(h,16))),anchor=num(72,0)===1?'middle':num(72,0)===2?'end':'start';if(!(size>0))throw Error('Неверная высота текста DXF');shapes.push('<text x="'+q[0]+'" y="'+q[1]+'" font-size="'+size+'" text-anchor="'+anchor+'" fill="#222" transform="rotate('+(-num(50,0))+' '+q.join(' ')+')">'+esc(s)+'</text>');break;}
        case 'HATCH':{if(get(2)!=='SOLID'||num(91)!==1||!(num(92,0)&2)){unsupported.set(e.type,(unsupported.get(e.type)||0)+1);break;}const from=p.findIndex(v=>v[0]===93),n=Number(p[from]?.[1]),pts=[];for(let i=from+1;i<p.length&&pts.length<n;i++)if(p[i][0]===10&&p[i+1]?.[0]===20)pts.push(point(Number(p[i][1]),Number(p[i+1][1])));if(pts.length<3)throw Error('Повреждён контур HATCH');shapes.unshift(path(pts,true)+' fill="#e6e6e6" stroke="none"/>');break;}
        default:unsupported.set(e.type,(unsupported.get(e.type)||0)+1);
      }
    }
    if(!shapes.length||!Number.isFinite(x0))throw Error('Нет поддерживаемой 2D-геометрии DXF');
    const margin=Math.max(x1-x0,y1-y0,1)*.06,view=[x0-margin,y0-margin,Math.max(1,x1-x0+2*margin),Math.max(1,y1-y0+2*margin)];
    return {svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+view.join(' ')+'" style="width:100%;height:auto;max-height:65vh;background:#fff;touch-action:pan-y">'+shapes.join('')+'</svg>',view,unsupported:[...unsupported].map(([t,n])=>t+' ('+n+')'),rendered:shapes.length};
  }
  root.DxfPreview={render};
})(globalThis);
