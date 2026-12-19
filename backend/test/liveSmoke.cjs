'use strict';
const assert=require('node:assert/strict');
const AdmZip=require('adm-zip');
const API='https://repodoc-ai-1.onrender.com';
const FRONT='https://repodoc-ai-frontend.onrender.com';
const timeout=ms=>AbortSignal.timeout(ms);
async function json(response,label){
 const raw=await response.text();
 try{return JSON.parse(raw);}catch{throw Error(label+' gave invalid JSON: HTTP '+response.status+' '+raw.slice(0,180));}
}
function safeStatus(label,response) { console.log(label+': HTTP '+response.status); }
async function main(){
 const frontend=await fetch(FRONT,{signal:timeout(30000)});
 safeStatus('Frontend',frontend);
 assert.equal(frontend.status,200,'frontend must return HTTP 200');
 assert.match(await frontend.text(),/<html/i);

 const health=await fetch(API+'/api/health',{headers:{Origin:FRONT},signal:timeout(30000)});
 safeStatus('Backend health',health);
 assert.equal(health.status,200);
 assert.equal(health.headers.get('access-control-allow-origin'),FRONT,'CORS should allow exact frontend origin');
 assert.equal((await json(health,'health')).status,'ok');

 const impact=await fetch(API+'/api/change-impact',{
  method:'POST',headers:{'Content-Type':'application/json',Origin:FRONT},
  body:JSON.stringify({githubUrl:'https://github.com/man2305/RepoDoc-AI'}),signal:timeout(35000)
 });
 safeStatus('Change impact',impact);
 const change=await json(impact,'change impact');
 assert.equal(impact.status,200,'change-impact endpoint must work');
 assert.equal(change.success,true);
 assert.ok(Array.isArray(change.changedFiles));

 const zip=new AdmZip();
 zip.addFile('package.json',Buffer.from(JSON.stringify({name:'repodoc-rag-smoke',version:'1.0.0',scripts:{start:'node src/index.js'},dependencies:{express:'^4.18.2'}})));
 zip.addFile('src/index.js',Buffer.from("const express = require('express');\nconst app = express();\nconst {requireAuth} = require('./auth');\napp.get('/api/health', (req, res) => res.json({ok:true}));\napp.get('/api/private', requireAuth, (req, res) => res.json({private:true}));\napp.listen(3000);\n"));
 zip.addFile('src/auth.js',Buffer.from("function requireAuth(req,res,next){\n const token=req.headers.authorization;\n if (!token) return res.status(401).json({error:'Unauthorized'});\n return next();\n}\nmodule.exports={requireAuth};\n"));
 zip.addFile('README.md',Buffer.from('# RepoDoc integration test\nA tiny Express application with authorization middleware and health routes.\n'));
 const form=new FormData();
 form.append('repo',new Blob([zip.toBuffer()],{type:'application/zip'}),'smoke.zip');
 form.append('template','minimal');
 const analysis=await fetch(API+'/api/analyze',{method:'POST',body:form,signal:timeout(230000)});
 safeStatus('README generation',analysis);
 const generated=await json(analysis,'analysis');
 assert.equal(analysis.status,200,'README must generate: '+String(generated.error||generated.message||''));
 assert.equal(generated.success,true);
 assert.ok(generated.readme?.length>30);
 const status=generated.codebase?.status||'none';
 console.log('Codebase indexing status:',status,'chunk count:',generated.codebase?.chunkCount||0,'warning:',generated.indexingWarning||'none');
 assert.equal(status,'ready','RAG indexing must be ready, warning: '+(generated.indexingWarning||'none'));
 assert.ok(generated.codebase.accessKey && generated.codebase.id);

 const chat=await fetch(API+'/api/chat',{
  method:'POST',headers:{'Content-Type':'application/json',Origin:FRONT},
  body:JSON.stringify({readme:generated.readme,codebase:generated.codebase,fileContext:{},
    message:'Where is requireAuth middleware implemented?'}),
  signal:timeout(155000)
 });
 safeStatus('RAG chat',chat);
 assert.equal(chat.status,200);
 const events=(await chat.text()).split('\n').filter(s=>s.startsWith('data:'))
  .map(s=>{try{return JSON.parse(s.slice(5));}catch{return null;}}).filter(Boolean);
 const sources=events.find(e=>Array.isArray(e.sources))?.sources||[];
 const errors=events.filter(e=>e.error);
 console.log('RAG source count:',sources.length,'stream events:',events.length,'errors:',errors.map(e=>e.error));
 assert.equal(errors.length,0,'Chat must not return errors');
 assert.ok(sources.some(s=>/src\/auth\.js$/.test(s.path)),'Chat must cite the auth source');
 assert.ok(events.some(e=>e.done),'Chat stream should complete');
 console.log('LIVE SMOKE TEST PASSED');
}
main().catch(e=>{console.error('LIVE SMOKE TEST FAILED:',e.message);process.exitCode=1});
