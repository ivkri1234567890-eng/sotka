// node --test otchety/tools/sales_ppt_check.js
// Optional real Excel check: SALES_ACTUAL, SALES_PLAN, SALES_OUTPUT (PPTX path).
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const {test}=require('node:test');
const root=path.join(__dirname,'..');
class PreviewPpt{
 constructor(){this.slides=[];this.ChartType={line:'line',bar:'bar'};this.ShapeType={roundRect:'roundRect'};}
 defineLayout(){}
 addSlide(){const s={texts:[],tables:[],addText(t,o){this.texts.push({t,o});},addTable(r,o){this.tables.push({r,o});},addChart(){},addShape(){}};this.slides.push(s);return s;}
 write(){return this.slides;}
}
function context(real=false){
 const c=vm.createContext({console,Buffer,Uint8Array,ArrayBuffer,TextEncoder,TextDecoder,setTimeout,clearTimeout,setImmediate});c.window=c;c.self=c;
 for(const name of (real?['xlsx.full.min.js','jszip.min.js','pptxgen.min.js']:[]).concat(['sales-engine.js','sales-ppt.js']))vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),c,{filename:name});
 if(!real)c.PptxGenJS=PreviewPpt;
 return c;
}
const c=context(),E=c.SalesEngine;
const rec=(direction,model,qty,month=1)=>({direction,model,qty,month,year:2026,manager:'Тест',dealer:'Тест',amount:qty*100});
const records=[rec('ККК','В8',4),rec('ККК','В12',2),rec('ТП','В8',3),rec('ССС','В18',1)];
const plan=[{direction:'ККК',model:'В8',month:1,qty:5},{direction:'ККК',model:'В12',month:1,qty:0},{direction:'ТП',model:'В8',month:1,qty:2},
 {direction:'ССС',model:'В18',month:1,qty:1},{direction:'ТП',model:'В33',month:1,qty:0}];
const text=v=>typeof v==='object'?v.text:String(v);
const table=s=>Array.from(s.tables[0].r,r=>Array.from(r,text));
test('второй слайд: все направления, модели, нули, факты, отклонения и итоги',async()=>{
 const slides=await c.SalesPPT.build(E.aggregate(records,plan,{})),s=slides[1],rows=table(s);
 assert.equal(s.texts[0].t,'Направления и модели: план–факт');
 assert.deepEqual(s.texts.filter(x=>['ККК','ТП','ССС'].includes(x.t)).map(x=>x.t),['ККК','ТП','ССС']);
 assert.deepEqual(rows[1],['В8','5','4','80%','−1','2','3','150%','+1','0','0','—','0']);
 assert.deepEqual(rows[4],['В33','0','0','—','0','0','0','—','0','0','0','—','0']);
 assert.deepEqual(rows[5],['Итого','5','6','120%','+1','2','3','150%','+1','1','1','100%','0']);
 assert.equal(slides[0].texts[0].t,'Пульс продаж');
 assert.equal(slides[2].texts[0].t,'Исполнение плана по направлениям');
});
test('без плана и при выборе менеджера нет выдуманных отклонений',async()=>{
 for(const [p,f] of [[null,{}],[plan,{manager:'Тест'}],[plan,{dealer:'Тест'}]]){
  const rows=table((await c.SalesPPT.build(E.aggregate(records,p,f)))[1]);
  for(const row of rows.slice(1))for(let i=1;i<row.length;i+=4){assert.equal(row[i],'—');assert.equal(row[i+2],'—');assert.equal(row[i+3],'—');}
 }
});
test('фильтры периода, направления и модели соблюдаются',async()=>{
 const d=E.aggregate(records.concat(rec('ТП','В8',99,2)),plan,{month_start:1,month_end:1,direction:'ТП',model:'В8'});
 const rows=table((await c.SalesPPT.build(d))[1]);
 assert.deepEqual(rows,[['Модель','План','Факт','Вып., %','Откл.'],['В8','2','3','150%','+1'],['Итого','2','3','150%','+1']]);
});
test('модель с взаимно погашенными продажами разных направлений не скрывается',async()=>{
 const d=E.aggregate([rec('ККК','В8',1),rec('ТП','В8',-1)],null,{});
 assert.equal(d.detail.shownModels.length,0);
 const row=table((await c.SalesPPT.build(d))[1])[1];assert.equal(row[0],'В8');assert.equal(row[2],'1');assert.equal(row[6],'−1');
});
test('пустой срез не ломает второй слайд',async()=>{
 const rows=table((await c.SalesPPT.build(E.aggregate(records,null,{manager:'Нет'})))[1]);
 assert.equal(rows.length,2);assert.equal(rows[1][0],'Итого');assert.equal(rows[1][2],'0');
});
test('длинный список моделей продолжается без обрезки и без изменения общих итогов',async()=>{
 const rr=Array.from({length:10},(_,i)=>rec('ККК','Модель '+(i+1),1));
 const slides=await c.SalesPPT.build(E.aggregate(rr,null,{}));
 assert.match(slides[1].texts[0].t,/\(1\/2\)/);assert.match(slides[2].texts[0].t,/\(2\/2\)/);
 const models=[...table(slides[1]).slice(1,-1),...table(slides[2]).slice(1,-1)].map(r=>r[0]);
 assert.equal(new Set(models).size,10);
 for(const s of slides.slice(1,3)){assert.equal(table(s).at(-1)[2],'10');assert.ok(s.tables[0].o.y+s.tables[0].r.length*s.tables[0].o.rowH<6.35);}
});
test('реальные Excel: сверка каждой ячейки и генерация PPTX',{skip:!process.env.SALES_ACTUAL},async()=>{
 const real=context(true),a=real.SalesEngine.loadActual(fs.readFileSync(process.env.SALES_ACTUAL));
 const pp=process.env.SALES_PLAN?real.SalesEngine.loadPlan(fs.readFileSync(process.env.SALES_PLAN)):null;
 const d=real.SalesEngine.aggregate(a.records,pp,{}),preview=(await c.SalesPPT.build(d))[1],rows=table(preview);
 for(const row of rows.slice(1,-1))for(let i=0;i<d.detail.dirs.length;i++){
  const dir=d.detail.dirs[i],model=row[0];
  const fact=a.records.filter(r=>r.year===d.year&&r.month>=d.month_start&&r.month<=d.month_end&&r.direction===dir&&r.model===model).reduce((s,r)=>s+r.qty,0);
  assert.equal(Number(row[2+i*4].replaceAll(' ', '').replace('−','-')),fact);
  if(pp){
   const target=pp.filter(r=>r.month>=d.month_start&&r.month<=d.month_end&&r.direction===dir&&r.model===model).reduce((s,r)=>s+r.qty,0);
   const number=v=>Number(v.replaceAll(' ','').replace('−','-'));
   assert.equal(number(row[1+i*4]),target);assert.equal(number(row[4+i*4]),fact-target);
   assert.equal(row[3+i*4],target?Math.round(fact/target*100)+'%':'—');
  }
 }
 const bytes=await real.SalesPPT.build(d),zip=await real.JSZip.loadAsync(bytes),xml=await zip.file('ppt/slides/slide2.xml').async('string');
 for(const row of rows)for(const v of row)assert.ok(xml.includes('>'+v+'<'),v);
 assert.ok(!xml.includes('NaN'));assert.ok(!xml.includes('Infinity'));
 if(process.env.SALES_OUTPUT)fs.writeFileSync(process.env.SALES_OUTPUT,bytes);
 console.log('Реальный файл: факт '+d.actual+', план '+d.plan+', отклонение '+d.delta+'; модели '+d.detail.models.join(', '));
});
