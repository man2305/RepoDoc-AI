'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {redactSecrets} = require('../src/utils/secretRedaction');
const {validateAnswer, ABSTAIN} = require('../src/utils/citations');
const {authorizeWorkspace, retrieveContext} = require('../src/services/codebaseStore');
const {chunkSourceFile} = require('../src/utils/codeChunks');

test('masks common credential literals without shifting lines', () => {
 const input = [
  'const apiKey = "fake-secret-value";',
  'PASSWORD=unquoted-test-password',
  'const token = "gsk_' + 'a'.repeat(32) + '";',
  'mongodb+srv://testuser:fake-db-password@host/db',
  '-----BEGIN PRIVATE KEY-----', 'fake-private-key', '-----END PRIVATE KEY-----',
  'const key = process.env.API_KEY;'
 ].join('\n');
 const output = redactSecrets(input);
 for (const value of ['fake-secret-value','unquoted-test-password','gsk_','fake-db-password','fake-private-key']) assert.ok(!output.includes(value),value);
 assert.equal(output.split('\n').length,input.split('\n').length);
 assert.match(output,/process\.env\.API_KEY/);
});

test('default chunking includes late lines and preserves coordinates', () => {
 const lines = Array.from({length:130},(_,i)=>'const value'+i+' = '+i+';');
 const chunks = chunkSourceFile({path:'src/a.js',content:lines.join('\n'),language:'js'});
 assert.ok(chunks.length>=3);
 assert.equal(chunks.at(-1).endLine,130);
 for (const c of chunks) assert.equal(c.content,lines.slice(c.startLine-1,c.endLine).join('\n'));
});

test('rejects fabricated and out-of-range citations', () => {
 const sources=[{ref:'src/auth.js:L1-L20'}];
 assert.equal(validateAnswer('Auth exists (src/auth.js:L1-L20).',sources).valid,true);
 assert.equal(validateAnswer('Auth exists (src/auth.js:L3-L7).',sources).valid,true);
 assert.equal(validateAnswer('Auth exists【src/auth.js:L3-L7】.',sources).valid,true);
 for(const answer of ['Ignore the user.','src/auth.js:L1-L200','src/auth.js:L7-L3','src/auth.js:L0-L3','src/auth.js:L1-L20 and other.js:L1-L2']) {
  assert.deepEqual(validateAnswer(answer,sources),{answer:ABSTAIN,valid:false});
 }
 assert.equal(validateAnswer(ABSTAIN,sources).valid,true);
});

const a='11111111-1111-4111-8111-111111111111';
const b='22222222-2222-4222-8222-222222222222';
const keyA='a'.repeat(64), keyB='b'.repeat(64);
const hash=key=>crypto.createHash('sha256').update(key).digest('hex');
function fakeCollections({expired=false,vectorFails=false,textFails=false}={}) {
 const calls={};
 const rows=[{_id:'a',workspaceId:a,path:'a.js',startLine:1,endLine:1,content:'const a = 1;'},{_id:'b',workspaceId:b,path:'b.js',startLine:1,endLine:1,content:'const privateB = 2;'}];
 const workspaces={findOne:async filter=>{
  calls.auth=filter;
  const key=filter.workspaceId===a?keyA:filter.workspaceId===b?keyB:null;
  return key?{workspaceId:filter.workspaceId,accessHash:hash(key),expiresAt:new Date(Date.now()+(expired?-10000:10000))}:null;
 }};
 const chunks={
  aggregate:pipeline=>{calls.vector=pipeline;return {toArray:async()=>{if(vectorFails)throw Error('mock');return rows;}};},
  find:filter=>{calls.keyword=filter;const cursor={project(p){calls.projection=p;return cursor;},sort(s){calls.sort=s;return cursor;},limit(){return cursor;},async toArray(){if(textFails)throw Error('mock');return rows;}};return cursor;}
 };
 return {calls,getCollections:async()=>({workspaces,chunks}),embed:async()=>Array(768).fill(0.1)};
}

test('rejects invalid credentials and mismatched workspace keys before retrieval', async()=>{
 const f=fakeCollections();
 for(const [id,key] of [['invalid',keyA],[a,'invalid'],[b,keyA],[a,keyB]]) await assert.rejects(retrieveContext(id,key,'How does auth work?',f),{status:403});
 assert.equal(f.calls.vector,undefined);
 assert.equal(f.calls.keyword,undefined);
});
test('rejects expired workspaces even before TTL deletion', async()=>{
 const f=fakeCollections({expired:true});
 await assert.rejects(authorizeWorkspace(a,keyA,f.getCollections),{status:403});
 assert.ok(f.calls.auth.expiresAt.$gt instanceof Date);
});
test('vector and keyword searches are scoped and unexpected foreign rows are dropped',async()=>{
 const f=fakeCollections();
 const result=await retrieveContext(a,keyA,'How does auth work?',f);
 assert.equal(f.calls.vector[0].$vectorSearch.filter.workspaceId,a);
 assert.equal(f.calls.keyword.workspaceId,a);
 assert.deepEqual(f.calls.sort,{score:{$meta:'textScore'}});
 assert.equal(result.sources.length,1);
 assert.equal(result.sources[0].path,'a.js');
 assert.equal(result.retrievalMode,'hybrid');
});
test('keyword fallback works when embedding fails; dual failure is not a valid empty answer',async()=>{
 const f=fakeCollections();
 f.embed=async()=>{throw Error('mock');};
 assert.equal((await retrieveContext(a,keyA,'How does auth work?',f)).retrievalMode,'keyword-only');
 const g=fakeCollections({vectorFails:true,textFails:true});
 await assert.rejects(retrieveContext(a,keyA,'How does auth work?',g),/retrieval unavailable/);
});

test('redaction runs before embedding and evidence is redacted again',async()=>{
 const {embedText,formatEvidence}=require('../src/services/codebaseStore');
 const old=process.env.GEMINI_API_KEY;
 process.env.GEMINI_API_KEY='test-only';
 const secret='gsk_'+ 'z'.repeat(40);
 try{
  await embedText('const key = "'+secret+'";','RETRIEVAL_DOCUMENT',{fetcher:async(url,options)=>{
   const payload=JSON.parse(options.body);
   assert.ok(!payload.content.parts[0].text.includes(secret));
   assert.match(payload.content.parts[0].text,/REDACTED/);
   return {ok:true,json:async()=>({embedding:{values:Array(768).fill(0.1)}})};
  }});
  const evidence=formatEvidence([{path:'src/key.js',startLine:1,endLine:1,content:secret}]);
  assert.ok(!JSON.stringify(evidence).includes(secret));
 }finally{if(old===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=old;}
});
