const assert=require('node:assert/strict'),fs=require('node:fs');
const R=require('./refs.js');
const title='Synthetic particle counting experiment';
const doi='10.99999/synthetic-test', year=2025;
const entry=R.parseEntry('Example A. '+title+'. '+year+'. DOI '+doi,1);
const noDoi=R.parseEntry('Example A. '+title+'. '+year+'.',1);
const cr={DOI:doi,title:[title],issued:{'date-parts':[[year]]},author:[{family:'Example',given:'A.'}]};
const oa={id:'mock-record',doi:'https://doi.org/'+doi,title,publication_year:year,authorships:[{author:{display_name:'A Example'}}]};
let tests=0;
async function run(label,e,specs,status,option={},note=''){
 let calls=[];global.fetch=async url=>{
  calls.push(url);assert(specs.length,'unexpected fetch '+url);
  const x=specs.shift();assert(url.includes(x.source),'wrong endpoint '+url);
  if(x.error)throw x.error;
  return {status:x.status,ok:x.status>=200&&x.status<300,json:async()=>x.data};
 };
 const r=await R.checkEntry(e,option);assert.equal(r.status,status,label+': '+JSON.stringify(r));assert.equal(specs.length,0,label+' unused mock');if(note)assert(r.note.includes(note),label+' note: '+r.note);assert(!r.note.includes('не зарегистрирован'));tests++;console.log('PASS '+label+' -> '+r.status);
}
const C=(status,data)=>({source:'crossref',status,data}),O=(status,data)=>({source:'openalex',status,data});
(async()=>{
 await run('Crossref 404 + OpenAlex 429',entry,[C(404),O(429)],'недоступно',{},'лимит запросов');
 await run('Crossref 404 + OpenAlex offline',entry,[C(404),{source:'openalex',error:new Error('offline')}],'недоступно',{},'не завершена');
 await run('Both 404',entry,[C(404),O(404)],'не подтверждён',{},'Crossref и OpenAlex');
 await run('Crossref 404, OpenAlex disabled',entry,[C(404)],'не подтверждён',{openAlex:false},'OpenAlex не проверялся');
 await run('Crossref exact hit',entry,[C(200,{message:cr})],'найден',{},'DOI верный');
 await run('Confirmed DOI different title',entry,[C(200,{message:{...cr,title:['Unrelated mineral structure']}})],'расхождение',{},'другую работу');
 await run('OpenAlex exact fallback',entry,[C(404),O(200,oa)],'найден');
 await run('Crossref offline + OpenAlex exact fallback',entry,[{source:'crossref',error:new Error('offline')},O(200,oa)],'найден');
 await run('Crossref offline + OpenAlex 404',entry,[{source:'crossref',error:Error('offline')},O(404)],'недоступно',{},'Crossref');
 await run('Malformed payload + exact 404',entry,[C(200,null),O(404)],'недоступно');
 await run('Empty title searches',noDoi,[C(200,{message:{items:[]}}),O(200,{results:[]})],'не найден');
 await run('Title fallback throttled',noDoi,[C(200,{message:{items:[]}}),O(429)],'недоступно');
 await run('Title primary offline + OpenAlex match',noDoi,[{source:'crossref',error:Error('offline')},O(200,{results:[oa]})],'найден');
 await run('Title Crossref hit',noDoi,[C(200,{message:{items:[cr]}})],'найден');
 await run('Malformed search + empty fallback',noDoi,[C(200,{message:{items:{}}}),O(200,{results:[]})],'недоступно');
 const abort=new Error('cancel');abort.name='AbortError';global.fetch=async()=>{throw abort};await assert.rejects(R.checkEntry(entry),{name:'AbortError'});tests++;
 const ui=fs.readFileSync(__dirname+'/ui.js','utf8'),html=fs.readFileSync(__dirname+'/index.html','utf8');
 assert(ui.includes("'не подтверждён': ['warn', 'DOI не подтверждён']"));assert(ui.includes("'недоступно': ['muted', 'Проверка недоступна']"));assert(ui.includes("cnt('недоступно') + cnt('ошибка')"));assert(html.includes('refs.js?v=202612290900')&&html.includes('ui.js?v=202612290900'));tests++;
 console.log(tests+' mock and static cases PASS; no network calls');
})().catch(err=>{console.error(err);process.exit(1)});
