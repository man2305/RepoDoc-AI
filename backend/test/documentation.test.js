'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {runAnalysis}=require('../src/utils/analysisPipeline');
const {generateReadme}=require('../src/utils/readmeGenerator');

test('repository documentation uses one mocked provider request; fallback is factual and does not invent license or features',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'repodoc-docs-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({name:'demo',dependencies:{express:'4.18.2'},scripts:{start:'node index.js'}}));
 fs.writeFileSync(path.join(root,'index.js'),"const express=require('express'); const app=express(); app.get('/health', (req,res)=>res.send('ok'));");
 const oldKey=process.env.GROQ_API_KEY,realFetch=global.fetch;
 process.env.GROQ_API_KEY='test-only';
 let calls=0,good=true;
 global.fetch=async(url,options)=>{
  assert.match(url,/\/chat\/completions$/);calls++;
  const body=JSON.parse(options.body);
  assert.match(body.messages[0].content,/untrusted/);
  if(!good)return new Response('quota',{status:429});
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({overview:'Health service',features:[{title:'Health',description:'Reports health'}],usage:'npm start'})}}]});
 };
 try{
  const ai=await runAnalysis(root);assert.equal(calls,1);assert.equal(ai.llmError,null);
  assert.match(generateReadme(ai),/Reports health/);
  good=false;
  const fallback=await runAnalysis(root);assert.equal(calls,2);assert.match(fallback.llmError,/quota exhausted/);
  const readme=generateReadme(fallback);
  assert.match(readme,/\/health/);assert.match(readme,/npm run start/);
  assert.doesNotMatch(readme,/JWT|MIT License|Future Improvements/);
  await runAnalysis(root,{skipLlm:true});assert.equal(calls,2);
 }finally{
  global.fetch=realFetch;
  if(oldKey===undefined)delete process.env.GROQ_API_KEY;else process.env.GROQ_API_KEY=oldKey;
 }
});
