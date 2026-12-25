'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const dataset = require('./questions.json');
const {buildCodeChunks,DEFAULT_MAX_CHUNKS} = require('../src/utils/codeChunks');
const {ABSTAIN,citationRanges,validateAnswer} = require('../src/utils/citations');

function matches(source,target){
 const overlap=Math.max(0,Math.min(source.endLine,target.endLine)-Math.max(source.startLine,target.startLine)+1);
 return source.path===target.path && overlap>=Math.ceil((target.endLine-target.startLine+1)/2);
}

function metrics(sources,evidence){
 if(!evidence.length)return null;
 const relevant=source=>evidence.some(target=>matches(source,target));
 const top=sources.slice(0,5);
 const rank=sources.findIndex(relevant);
 return {
  precisionAt5:top.filter(relevant).length/5,
  recallAt5:evidence.filter(target=>top.some(source=>matches(source,target))).length/evidence.length,
  mrr:rank<0?0:1/(rank+1)
 };
}

function verifyDataset(repo){
 for(const q of dataset.questions)for(const e of q.evidence){
  const bytes=fs.readFileSync(path.join(repo,e.path));
  if(crypto.createHash('sha256').update(bytes).digest('hex')!==e.sha256)throw Error('Dataset source mismatch: '+e.path);
  if(e.endLine>bytes.toString().split('\n').length)throw Error('Invalid evidence lines: '+e.path);
 }
}

function coverage(chunks){
 const targets=dataset.questions.flatMap(q=>q.evidence);
 return {
  chunks:chunks.length,
  files:new Set(chunks.map(c=>c.path)).size,
  evidenceTargets:targets.length,
  availableTargets:targets.filter(target=>chunks.some(c=>matches(c,target))).length
 };
}

// Use actual Express chat endpoint and its server-generated retrieval sources.
async function chat(url,workspace,question){
 const res=await fetch(url.replace(/\/$/,'')+'/api/chat',{
  method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({readme:'Indexed repository evaluation',message:question,codebase:{id:workspace.id,accessKey:workspace.accessKey}}),
  signal:AbortSignal.timeout(125000)
 });
 if(!res.ok)throw Error('Chat HTTP '+res.status);
 let answer='',sources=[],retrievalMode=null,done=false;
 for(const event of (await res.text()).split('\n\n')){
  if(!event.startsWith('data: '))continue;
  const data=JSON.parse(event.slice(6));
  if(data.error){
   const err=new Error('Chat generation failed');err.providerStatus=data.providerStatus;throw err;
  }
  if(data.sources){sources=data.sources;retrievalMode=data.retrievalMode;}
  if(data.token)answer+=data.token;
  if(data.done)done=true;
 }
 if(!done||!answer.trim())throw Error('Incomplete chat stream');
 return {answer,sources,retrievalMode};
}

function maxGroqCalls(args){
 const arg=args.find(x=>x.startsWith('--max-groq-calls='));
 const value=arg===undefined?25:Number(arg.slice('--max-groq-calls='.length));
 if(arg!==undefined&&!/^(?:0|[1-9]\d*)$/.test(arg.slice('--max-groq-calls='.length))||!Number.isInteger(value)||value<0||value>100)throw Error('Groq budget must be an integer from 0 to 100');
 return value;
}

async function run(){
 const repo=process.argv[2];
 if(!repo)throw Error('Usage: node evaluation/evaluate.js <frozen source checkout> [--chat-url=http://127.0.0.1:3001]');
 verifyDataset(repo);
 const offline=process.argv.includes('--offline');
 if(!offline)require('dotenv').config({path:path.join(__dirname,'../.env')});
 const cap=Number(process.env.MAX_CODE_CHUNKS)||DEFAULT_MAX_CHUNKS;
 const report={
  sourceCommit:dataset.sourceCommit,
  datasetSize:dataset.questions.length,
  answerable:dataset.questions.filter(q=>q.evidence.length).length,
  ingestionCoverage:coverage(buildCodeChunks(repo,{maxChunks:cap})),
  retrievalMetrics:null, answerQuality:null, status:'blocked',
 };
 if(offline){
  report.status='completed';report.method='offline indexing coverage only';report.groqRequestsAttempted=0;
  console.log(JSON.stringify(report,null,2));return;
 }
 const store=require('../src/services/codebaseStore');
 const budget=maxGroqCalls(process.argv);
 report.groqRequestBudget=budget;report.groqRequestsAttempted=0;
 report.groqRequestCountMethod='Chat attempts: conservative upper bound; one provider request at most per chat, no retries.';
 const missing=['MONGODB_URI','GEMINI_API_KEY'].filter(key=>!process.env[key]);
 const chatUrl=process.argv.find(arg=>arg.startsWith('--chat-url='))?.slice(11);
 if(chatUrl && !process.env.GROQ_API_KEY)missing.push('GROQ_API_KEY');
 if(chatUrl && (process.env.LLM_BASE_URL || process.env.LLM_MODEL || process.env.LLM_API_KEY)) {
  report.reason='Live Groq benchmark requires default provider settings; remove optional local-model overrides.';
  console.log(JSON.stringify(report,null,2));process.exitCode=2;return;
 }
 if(missing.length){
  report.reason='Missing environment configuration: '+missing.join(', ');
  console.log(JSON.stringify(report,null,2));
  process.exitCode=2;
  return;
 }
 const workspace=await store.indexRepository(repo);
 if(workspace.status!=='ready')throw Error('Indexing did not finish');
 // Atlas vector indexes are eventually consistent. Require at least one actual vector hit.
 let ready=false;
 for(let i=0;i<12;i++){
  const probe=await store.retrieveContext(workspace.id,workspace.accessKey,dataset.questions[0].question);
  if(probe.retrievalMode==='hybrid'&&probe.vectorCount>0){ready=true;break;}
  await new Promise(resolve=>setTimeout(resolve,5000));
 }
 if(!ready)throw Error('Atlas vector index did not become queryable');
 const results=[];
 let stopped=false;
 for(const q of dataset.questions){
  const start=Date.now();
  if(stopped){results.push({id:q.id,error:'Skipped after provider authorization or quota failure'});continue;}
  if(chatUrl&&report.groqRequestsAttempted>=budget){
   results.push({id:q.id,error:'Groq request budget exhausted'});continue;
  }
  try{
   if(chatUrl)report.groqRequestsAttempted++;
   const result=chatUrl?await chat(chatUrl,workspace,q.question):await store.retrieveContext(workspace.id,workspace.accessKey,q.question);
   const scored=metrics(result.sources,q.evidence);
   const citations=result.answer!==undefined?{
    guardAccepted:validateAnswer(result.answer,result.sources).valid,
    validReferences:result.answer.trim()!==ABSTAIN&&validateAnswer(result.answer,result.sources).valid,
    abstained:result.answer.trim()===ABSTAIN,
    citedExpectedEvidence:citationRanges(result.answer).some(ref=>q.evidence.some(target=>ref.path===target.path && ref.startLine<=target.endLine && ref.endLine>=target.startLine)),
    groundedness:'manual review required'
   }:null;
   results.push({id:q.id,question:q.question,expectedAnswer:q.expectedAnswer,retrievalMode:result.retrievalMode,metrics:scored,sources:result.sources.map(s=>s.ref),answer:result.answer,citations,latencyMs:Date.now()-start});
  }catch(err){
   stopped=[401,403,429].includes(err.providerStatus);
   results.push({id:q.id,error:stopped?'Provider HTTP '+err.providerStatus+'; remaining generation stopped':'Question failed'});
  }
 }
 const hybrid=results.filter(r=>r.retrievalMode==='hybrid'&&r.metrics);
 const aggregate=key=>hybrid.length?hybrid.reduce((sum,r)=>sum+r.metrics[key],0)/hybrid.length:null;
 report.status=hybrid.length===report.answerable&&results.every(r=>!r.error&&r.retrievalMode==='hybrid')?'completed':'partial';
 report.retrievalMetrics={scoredQuestions:hybrid.length,precisionAt5:aggregate('precisionAt5'),recallAt5:aggregate('recallAt5'),mrr:aggregate('mrr')};
 if(chatUrl){
  const answers=results.filter(r=>r.citations);
  const unknown=answers.filter(r=>dataset.questions.find(q=>q.id===r.id).evidence.length===0);
  report.answerQuality={answeredQuestions:answers.length,expectedCitations:answers.filter(r=>r.citations.citedExpectedEvidence).length,unknownQuestionsTested:unknown.length,correctAbstentions:unknown.filter(r=>r.citations.abstained).length,answerCorrectness:'manual review required',groundedness:'manual review required'};
 }
 report.results=results;
 console.log(JSON.stringify(report,null,2));
 if(report.status!=='completed')process.exitCode=2;
}

if(require.main===module)run().catch(()=>{console.log(JSON.stringify({status:'blocked',reason:'Live evaluation failed. Check source snapshot, test Atlas index and provider configuration.',retrievalMetrics:null,answerQuality:null}));process.exitCode=2;}).finally(()=>{if(!process.argv.includes('--offline'))return require('mongoose').disconnect();});
module.exports={matches,metrics,coverage,verifyDataset,maxGroqCalls};
