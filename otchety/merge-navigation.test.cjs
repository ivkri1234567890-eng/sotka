const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const src=fs.readFileSync(__dirname+'/index.html','utf8').match(/<script>\r?\n\/\* Прямая навигация[\s\S]+?<\/script>/)[0].replace(/^<script>\r?\n|\r?\n<\/script>$/g,'');
const modes=['batch','rating','meeting','gibdd','opisi','obrazec','sales'];
const ids={};function element(name,parent=null){return ids[name]={name,parent,attrs:{},hidden:false,listeners:[],setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},addEventListener(k,f){this.listeners.push(f)},click(){if(this.onclick)this.onclick();for(const f of this.listeners)f();if(this.parent)for(const f of this.parent.listeners)f();}};}
const nav=element('nav');for(const mode of modes){element(mode+'Mode',nav);element(mode+'View').hidden=mode!=='rating';}
element('mergeMode',nav);element('segMerge');element('segObrazec');
const cl=new Set();ids.obrazecView.classList={contains:n=>cl.has(n)};
for(const m of modes) ids[m+'Mode'].onclick=()=>{for(const t of modes){ids[t+'View'].hidden=t!==m;ids[t+'Mode'].setAttribute('aria-pressed',String(t===m))}};
ids.segMerge.onclick=()=>cl.add('mg-mode');ids.segObrazec.onclick=()=>cl.delete('mg-mode');
vm.runInNewContext(src,{el:id=>ids[id],document:{querySelector:()=>nav}});
const pressed=id=>ids[id].getAttribute('aria-pressed')==='true';
assert(!pressed('obrazecMode')&&!pressed('mergeMode')); console.log('PASS 1 — initial rating nav remains independent');
ids.mergeMode.click();assert(!ids.obrazecView.hidden && cl.has('mg-mode') && pressed('mergeMode')&&!pressed('obrazecMode'));console.log('PASS 2 — direct merge selects correct inner mode');
ids.segObrazec.click();assert(pressed('obrazecMode')&&!pressed('mergeMode')&&!cl.has('mg-mode'));console.log('PASS 3 — inner sample tab updates nav');
ids.segMerge.click();assert(pressed('mergeMode')&&!pressed('obrazecMode'));console.log('PASS 4 — inner merge tab updates nav');
ids.salesMode.click();assert(ids.obrazecView.hidden && !pressed('mergeMode')&&!pressed('obrazecMode')&&pressed('salesMode'));console.log('PASS 5 — other tab clears both');
ids.obrazecMode.click();assert(!ids.obrazecView.hidden&&!cl.has('mg-mode')&&pressed('obrazecMode')&&!pressed('mergeMode'));console.log('PASS 6 — sample from other tab opens sample instead of stale merge');
ids.mergeMode.click();ids.mergeMode.click();assert(pressed('mergeMode')&&cl.has('mg-mode'));console.log('PASS 7 — repeated clicks idempotent');
