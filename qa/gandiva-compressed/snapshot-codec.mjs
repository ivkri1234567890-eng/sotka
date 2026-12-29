// Pure snapshot codec. No file IO, no credential or DPAPI access.
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
const MAX=32*1024*1024;
function checkData(d){if(!Number.isSafeInteger(d?.revision)||d.revision<0||!Array.isArray(d.state?.projects)||!Array.isArray(d.state?.tasks)||!Array.isArray(d.state?.findings)||!Array.isArray(d.state?.journal)||d.state.projects.length>5000||d.state.tasks.length>30000)throw Error('Invalid snapshot');return d}
function aad(v,r){if(v===1)return 'gandiva-snapshot-v1:'+r;if(v===2)return 'gandiva-snapshot-v2-gzip:'+r;throw Error('Unsupported snapshot version')}
function readB64(s){if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s)||s.length>5000000)throw Error('Invalid encoding');return Buffer.from(s,'base64url')}
export function decodeSnapshot(box,key){if(!Number.isSafeInteger(box?.revision)||box.revision<0||key.length!==32)throw Error('Invalid revision/key');const n=readB64(box.nonce),all=readB64(box.cipher);if(n.length!==12||all.length<16)throw Error('Invalid ciphertext');const c=createDecipheriv('aes-256-gcm',key,n);c.setAAD(Buffer.from(aad(box.v,box.revision)));c.setAuthTag(all.subarray(-16));let p=Buffer.concat([c.update(all.subarray(0,-16)),c.final()]);if(box.v===2)p=gunzipSync(p,{maxOutputLength:MAX});const value=checkData(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(p)));if(value.revision!==box.revision)throw Error('Revision mismatch');return value}
export function encodeSnapshot(data,key,{version=1}={}){
 checkData(data);if(key.length!==32)throw Error('Invalid key');const p=Buffer.from(JSON.stringify(data),'utf8');if(p.length>MAX)throw Error('Snapshot too large');
 const packed=version===2?gzipSync(p,{level:9}):p,nonce=randomBytes(12),c=createCipheriv('aes-256-gcm',key,nonce);c.setAAD(Buffer.from(aad(version,data.revision)));
 const all=Buffer.concat([c.update(packed),c.final(),c.getAuthTag()]),box={v:version,revision:data.revision,nonce:nonce.toString('base64url'),cipher:all.toString('base64url')};
 if(!Buffer.from(JSON.stringify(decodeSnapshot(box,key)),'utf8').equals(p))throw Error('Encryption verification failed');
 return box;
}
