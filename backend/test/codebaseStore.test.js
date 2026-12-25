'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const store=require('../src/services/codebaseStore');
test('hybrid ranking deduplicates and favors results retrieved twice',()=>{
 const a={_id:'a',path:'a.ts'};
 const b={_id:'b',path:'b.ts'};
 const c={_id:'c',path:'c.ts'};
 const out=store.mergeRanked([a,b],[b,c],3);
 assert.equal(out.length,3);
 assert.equal(out[0]._id,'b');
});
test('evidence includes line-specific source references',()=>{
 const evidence=store.formatEvidence([{path:'src/api.ts',startLine:10,endLine:20,content:'export const handler = true;'}]);
 assert.equal(evidence.sources[0].ref,'src/api.ts:L10-L20');
 assert.match(evidence.fileContext['src/api.ts:L10-L20'],/handler/);
});
test('embedding API uses configured dimensionality and retrieval task',async()=>{
 const old=process.env.GEMINI_API_KEY;process.env.GEMINI_API_KEY='unit-test-key';
 try{
  let request;
  const out=await store.embedText('hello','RETRIEVAL_QUERY',{fetcher:async (url,options)=>{
   request={url,options};
   return {ok:true,json:async()=>({embedding:{values:Array(768).fill(0.1)}})};
  }});
  assert.equal(out.length,768);
  assert.equal(JSON.parse(request.options.body).taskType,'RETRIEVAL_QUERY');
  assert.equal(JSON.parse(request.options.body).outputDimensionality,768);
 }finally{if(old===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=old;}
});

test('source language is stored without MongoDB text-index language override',()=>{
 const source={path:'README.md',language:'md',startLine:1,endLine:3,content:'# Test',hash:'abc'};
 const result=store.toStoredChunk(source,'ws-1',[0.1],new Date('2030-01-01'));
 assert.equal(result.fileLanguage,'md');
 assert.equal(Object.hasOwn(result,'language'),false);
 assert.equal(result.workspaceId,'ws-1');
 assert.equal(result.path,'README.md');
 assert.equal(result.content,'# Test');
 assert.equal(source.language,'md','original chunk must not be mutated');
});

test('default chunk cap is 120 for benchmark evidence coverage',()=>{
 assert.equal(store.DEFAULT_MAX_CHUNKS,120);
});
test('embedding text includes path, language and symbol names',()=>{
 const text=store.chunkEmbeddingText({path:'src/routes/chat.js',language:'js',
  content:"router.post('/chat', handler);\nasync function streamAnswer() {}"});
 assert.match(text,/File: src\/routes\/chat\.js/);
 assert.match(text,/Language: js/);
 assert.match(text,/POST \/chat/);
 assert.match(text,/streamAnswer/);
});
test('hybrid ranking drops overlapping chunks from the same file',()=>{
 const a={_id:'a',path:'a.js',startLine:1,endLine:45};
 const overlap={_id:'b',path:'a.js',startLine:10,endLine:54};
 const other={_id:'c',path:'b.js',startLine:1,endLine:40};
 const out=store.mergeRanked([a,overlap,other],[],2);
 assert.deepEqual(out.map(x=>x._id),['a','c']);
});
test('keyword query adds code identifiers from the question',()=>{
 const query=store.keywordQuery('How does authorizeWorkspace use MAX_CODE_CHUNKS?');
 assert.match(query,/authorizeWorkspace/);
 assert.match(query,/MAX_CODE_CHUNKS/);
 assert.equal(store.keywordQuery('how does it work'),'how does it work');
});

test('explicit symbols get a bounded ranking boost; no substring-only boost',()=>{
 const a={_id:'a',path:'a.js',content:'function getAccountExtra(){}'};
 const b={_id:'b',path:'b.js',content:'function getAccount(){}'};
 assert.equal(store.mergeRanked([a,b],[],2,'How does getAccount work?')[0]._id,'b');
 assert.equal(store.mergeRanked([a,b],[],2,'What happens here?')[0]._id,'a');
 assert.match(store.keywordQuery('How does getAccount work?'),/get Account/);
});
test('evidence retains complete new chunks and accurately limits legacy ranges',()=>{
 const lines=Array.from({length:45},()=> 'x'.repeat(100));
 const original=lines.join('\n');
 const result=store.formatEvidence([{path:'legacy.js',startLine:1,endLine:45,content:original}]);
 const source=result.sources[0];
 assert.ok(source.endLine<45);
 assert.equal(result.fileContext[source.ref],lines.slice(0,source.endLine).join('\n'));
 const complete={path:'new.js',startLine:1,endLine:30,content:lines.slice(0,30).join('\n')};
 assert.equal(store.formatEvidence([complete]).fileContext['new.js:L1-L30'],complete.content);
});
