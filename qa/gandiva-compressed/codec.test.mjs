import assert from 'node:assert/strict';
import {randomBytes,createCipheriv} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {encodeSnapshot,decodeSnapshot} from './snapshot-codec.mjs';
import {fixture,legacyFixture,tamper} from './fixture.mjs';
const key=randomBytes(32),d=fixture();
let n=0;function check(name,fn){fn();n++;console.log('PASS',name)}
const v1=legacyFixture(d,key),v2=encodeSnapshot(d,key,{version:2});
check('original v1 opens',()=>assert.deepEqual(decodeSnapshot(v1,key),d));
check('default remains v1',()=>assert.equal(encodeSnapshot(d,key).v,1));
check('v2 opens identical',()=>assert.deepEqual(decodeSnapshot(v2,key),d));
check('wrong key rejected',()=>assert.throws(()=>decodeSnapshot(v2,randomBytes(32))));
check('cipher tampering rejected',()=>assert.throws(()=>decodeSnapshot(tamper(v2),key)));
check('revision tampering rejected',()=>assert.throws(()=>decodeSnapshot({...v2,revision:d.revision+1},key)));
check('v2 downgrade rejected',()=>assert.throws(()=>decodeSnapshot({...v2,v:1},key)));
check('unsupported v3 rejected',()=>assert.throws(()=>decodeSnapshot({...v2,v:3},key)));
check('random nonce on every snapshot',()=>assert.notEqual(encodeSnapshot(d,key,{version:2}).nonce,v2.nonce));
check('invalid schema rejected',()=>assert.throws(()=>encodeSnapshot({...d,state:{}},key,{version:2})));
function rawV2(p){let nonce=randomBytes(12),c=createCipheriv('aes-256-gcm',key,nonce);c.setAAD(Buffer.from('gandiva-snapshot-v2-gzip:'+d.revision));return {v:2,revision:d.revision,nonce:nonce.toString('base64url'),cipher:Buffer.concat([c.update(p),c.final(),c.getAuthTag()]).toString('base64url')}}
check('authenticated malformed gzip rejected',()=>assert.throws(()=>decodeSnapshot(rawV2(Buffer.from('not gzip')),key)));
check('authenticated oversized gzip rejected',()=>assert.throws(()=>decodeSnapshot(rawV2(gzipSync(Buffer.alloc(32*1024*1024+1,65))),key)));
check('authenticated revision mismatch rejected',()=>assert.throws(()=>decodeSnapshot(rawV2(gzipSync(Buffer.from(JSON.stringify({...d,revision:999})))),key)));
const large=fixture(103,1000),legacy=legacyFixture(large,key),compressed=encodeSnapshot(large,key,{version:2});
check('large Unicode roundtrip',()=>assert.deepEqual(decodeSnapshot(compressed,key),large));
console.log(JSON.stringify({tests:n,syntheticTasks:1000,legacyBytes:Buffer.byteLength(JSON.stringify(legacy)),v2Bytes:Buffer.byteLength(JSON.stringify(compressed))}));
