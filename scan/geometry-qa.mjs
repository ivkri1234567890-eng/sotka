// Read-only synthetic tests for the separate staged candidate. No browser, no API.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const s=readFileSync(new URL('./index.html',import.meta.url),'utf8'), old=execFileSync('git',['show','87744313b808f73a9d29059bac96047245eb2d1a:scan/index.html'],{encoding:'utf8'});
const script=s.match(/<script>\s*"use strict";[\s\S]*?<\/script>/)[0].replace(/^<script>/,'').replace(/<\/script>$/,'');new Function(script);
function api(h){const g=h.slice(h.indexOf('const dist=(a,b)'),h.indexOf('/* ---------- files ---------- */'));return new Function(g+';return {toZamer,polyArea,nearestWall}')();}
const f=api(s),prev=api(old),room=(corners,extra={})=>({name:'synthetic',corners,h:2.7,ops:[],...extra}),mk=rooms=>({id:'synthetic',name:'QA only',date:Date.UTC(2026,0,1),rooms}),R=[[0,0],[4,0],[4,3],[0,3]],door={type:'door',wall:0,offset:0.6,w:0.9,h:2.1,sill:null},window={type:'window',wall:1,offset:0.5,w:1.2,h:1.4,sill:0.9},rot=R.map(([x,y])=>[6+x*Math.cos(Math.PI/6)-y*Math.sin(Math.PI/6),x*Math.sin(Math.PI/6)+y*Math.cos(Math.PI/6)]);
const fixtures=[
['rectangle',[room(R)],true],['clockwise',[room(R.slice().reverse())],true],['concave',[room([[0,0],[4,0],[4,3],[2,3],[2,1],[0,1]])],true],
['collinear continuation',[room([[0,0],[2,0],[4,0],[4,3],[0,3]])],true],['valid door+window',[room(R,{ops:[door,window]})],true],['rotated same frame',[room(R),room(rot)],true],['different frames',[room(R),room(R,{frame:1})],true],
['bowtie',[room([[0,0],[4,3],[0,3],[4,0]])],false],['collinear',[room([[0,0],[1,0],[2,0]])],false],['duplicate closer',[room([...R,R[0]])],false],['adjacent backtrack',[room([[0,0],[4,0],[2,0],[4,3],[0,3]])],false],['nonadjacent touch',[room([[0,0],[4,0],[4,3],[2,0],[0,3]])],false],['zero rounded length',[room([[0,0],[.0001,0],[4,0],[4,3],[0,3]])],false],
['wall overflow',[room(R,{ops:[{...door,offset:3.8,w:1}]})],false],['wall index',[room(R,{ops:[{...door,wall:4}]})],false],['negative width',[room(R,{ops:[{...door,w:-0.1}]})],false],['negative offset',[room(R,{ops:[{...door,offset:-0.1}]})],false],['height overflow',[room(R,{ops:[{...window,h:2}]})],false],
['missing room height',[room(R,{h:null})],false],['missing opening height',[room(R,{ops:[{...door,h:null}]})],false],['missing window sill',[room(R,{ops:[{...window,sill:null}]})],false],['mixed valid-invalid atomic',[room(R),room([[0,0],[1,0],[2,0]])],false],
['NaN vertex',[room([[0,0],[NaN,0],[4,3],[0,3]])],false],['round overrun',[room([[0,0],[4.0004,0],[4.0004,3],[0,3]],{ops:[{...door,offset:3.0006,w:.9996}]})],false]
];
for(const [name,rooms,want] of fixtures){const scan=mk(rooms),before=JSON.stringify(scan);if(want){const p=f.toZamer(scan).projects[0],q=prev.toZamer(scan).projects[0];for(const z of [p,q])z.rooms.forEach(r=>delete r.comment);assert.deepEqual(p,q,name);}else assert.throws(()=>f.toZamer(scan),name);assert.equal(JSON.stringify(scan),before,name);console.log('PASS',name);}
assert.ok(s.includes('<head><script src="/sotka/gate.js"></script>'));
console.log('24/24 synthetic checks, full inline syntax PASS, no mutation');
