'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {metrics,matches}=require('../evaluation/evaluate');
test('evaluation math counts top five precision, evidence recall and first relevant rank',()=>{
 const targets=[{path:'a.js',startLine:2,endLine:5},{path:'b.js',startLine:10,endLine:11}];
 const sources=[{path:'z.js',startLine:1,endLine:8},{path:'a.js',startLine:1,endLine:8},{path:'a.js',startLine:2,endLine:3}];
 assert.deepEqual(metrics(sources,targets),{precisionAt5:2/5,recallAt5:1/2,mrr:1/2});
 assert.equal(matches({path:'a.js',startLine:5,endLine:5},targets[0]),false);
 assert.equal(metrics([],[]),null);
});
test('local diagnostic cosine ranks identical and opposite vectors correctly',()=>{
 const {cosine}=require('../evaluation/evaluate-vector-local');
 assert.equal(cosine([1,0],[1,0]),1);
 assert.equal(cosine([1,0],[0,1]),0);
 assert.equal(cosine([1,0],[-1,0]),-1);
 assert.equal(cosine([0,0],[1,0]),-1);
});
test('Groq request budget defaults to 25 and rejects invalid caps',()=>{
 const {maxGroqCalls}=require('../evaluation/evaluate');
 assert.equal(maxGroqCalls([]),25);
 assert.equal(maxGroqCalls(['--max-groq-calls=0']),0);
 assert.equal(maxGroqCalls(['--max-groq-calls=100']),100);
 for(const value of ['101','-1','1.5','invalid',''])assert.throws(()=>maxGroqCalls(['--max-groq-calls='+value]));
});
