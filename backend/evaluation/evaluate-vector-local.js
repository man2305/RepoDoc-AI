'use strict';
// Diagnostic only: real Gemini vectors ranked in memory, not Atlas hybrid search.
const fs = require('node:fs');
const dataset = require('./questions.json');
const {verifyDataset, coverage, metrics} = require('./evaluate');
const {buildCodeChunks} = require('../src/utils/codeChunks');
const {embedText, chunkEmbeddingText, formatEvidence, DEFAULT_MAX_CHUNKS} = require('../src/services/codebaseStore');
const {ABSTAIN,citationRanges,validateAnswer} = require('../src/utils/citations');

function cosine(a,b) {
 let dot=0, aa=0, bb=0;
 for(let i=0;i<a.length;i++){dot+=a[i]*b[i];aa+=a[i]*a[i];bb+=b[i]*b[i];}
 return aa&&bb ? dot/Math.sqrt(aa*bb) : -1;
}

async function run(repo) {
 verifyDataset(repo);
 const chunks=buildCodeChunks(repo,{maxChunks:Number(process.env.MAX_CODE_CHUNKS)||DEFAULT_MAX_CHUNKS,maxBytes:2*1024*1024});
 const vectors=[];
 let next=0;
 const workers=Array.from({length:3},async()=>{
  while(next<chunks.length){
   const i=next++,chunk=chunks[i];
   vectors[i]=await embedText(chunkEmbeddingText(chunk),'RETRIEVAL_DOCUMENT');
  }
 });
 const outcomes=await Promise.allSettled(workers);
 if(outcomes.some(r=>r.status==='rejected')){
  console.error('Document embedding incomplete:',outcomes.find(r=>r.status==='rejected').reason.message.startsWith('Embedding API error')?outcomes.find(r=>r.status==='rejected').reason.message:'network or response error');
  process.exitCode=2;return {status:'partial',method:'local exact cosine; Gemini embeddings',embeddedDocuments:vectors.filter(Boolean).length,expectedDocuments:chunks.length,retrievalMetrics:null};
 }
 console.error('Embedded',chunks.length,'documents');
 const results=[];
 for(const q of dataset.questions){
  try{
   const vector=await embedText(q.question,'RETRIEVAL_QUERY');
   const ranked=chunks.map((chunk,i)=>({chunk,score:cosine(vector,vectors[i])})).sort((a,b)=>b.score-a.score).slice(0,6).map(row=>row.chunk);
   const {sources}=formatEvidence(ranked);
   results.push({id:q.id,question:q.question,expectedAnswer:q.expectedAnswer,sources:sources.map(s=>s.ref),metrics:metrics(sources,q.evidence)});
   console.error('Scored',q.id);
  }catch(e){results.push({id:q.id,error:e.message.startsWith('Embedding API error')?e.message:'network or response error'});console.error('Failed',q.id);break;}
 }
 const scored=results.filter(r=>r.metrics);
 const avg=key=>scored.length?scored.reduce((sum,r)=>sum+r.metrics[key],0)/scored.length:null;
 const status=results.length===dataset.questions.length&&results.every(r=>!r.error)?'completed':'partial';
 if(status!=='completed')process.exitCode=2;
 return {status,method:'local exact cosine; Gemini embeddings; no Atlas or keyword retrieval',sourceCommit:dataset.sourceCommit,datasetSize:dataset.questions.length,coverage:coverage(chunks),retrievalMetrics:{scoredQuestions:scored.length,precisionAt5:avg('precisionAt5'),recallAt5:avg('recallAt5'),mrr:avg('mrr')},results};
}

// Optional generation pass on stored rankings, using the real Flask service and citation guard.
async function evaluateAnswers(repo,report,pythonUrl){
 verifyDataset(repo);
 if(report.sourceCommit!==dataset.sourceCommit || report.status!=='completed')throw Error('Use a completed report for the frozen snapshot');
 const chunks=buildCodeChunks(repo,{maxChunks:report.coverage.chunks,maxBytes:2*1024*1024});
 const byRef=new Map(chunks.map(chunk=>[formatEvidence([chunk]).sources[0].ref,chunk]));
 const answers=[];
 for(const q of dataset.questions){
  const ranked=report.results.find(row=>row.id===q.id).sources.map(ref=>byRef.get(ref));
  if(ranked.some(chunk=>!chunk))throw Error('Report sources not in the frozen chunk set');
  const {sources,fileContext}=formatEvidence(ranked);
  try {
   const start=Date.now();
   const res=await fetch(pythonUrl.replace(/\/$/,'')+'/api/llm/chat-stream',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({readme:'Indexed repository evaluation',instruction:q.question,intent:'question',fileContext}),
    signal:AbortSignal.timeout(125000)
   });
   if(!res.ok)throw Error('Generation request failed');
   let raw='',done=false;
   for(const event of (await res.text()).split('\n\n')){
    if(!event.startsWith('data: '))continue;
    const text=event.slice(6).trim();
    if(text==='[DONE]'){done=true;continue;}
    const data=JSON.parse(text);
    if(data.error)throw Error(data.error.includes('quota')?'Groq quota exhausted':'AI generation failed');
    if(data.token)raw+=data.token;
   }
   if(!done || !raw.trim())throw Error('Incomplete model response');
   const checked=validateAnswer(raw,sources);
   answers.push({id:q.id,question:q.question,expectedAnswer:q.expectedAnswer,sources:sources.map(s=>s.ref),answer:checked.answer,guardAccepted:checked.valid,abstained:checked.answer.trim()===ABSTAIN,citedExpectedEvidence:citationRanges(checked.answer).some(ref=>q.evidence.some(target=>ref.path===target.path&&ref.startLine<=target.endLine&&ref.endLine>=target.startLine)),latencyMs:Date.now()-start});
   console.error('Generated',q.id);
  }catch(e){const reason=e.message==='Groq quota exhausted'?'Groq quota exhausted':'Generation failed';answers.push({id:q.id,error:reason});console.error('Failed',q.id);if(reason==='Groq quota exhausted')break;}
 }
 const scored=answers.filter(a=>!a.error);
 const unknown=scored.filter(a=>!dataset.questions.find(q=>q.id===a.id).evidence.length);
 const answerable=scored.filter(a=>dataset.questions.find(q=>q.id===a.id).evidence.length);
 report.answerQuality={generated:scored.length,answerable:answerable.length,guardAccepted:scored.filter(a=>a.guardAccepted).length,answerableWithExpectedCitation:answerable.filter(a=>a.citedExpectedEvidence).length,answerableAbstained:answerable.filter(a=>a.abstained).length,unknownQuestions:unknown.length,unknownAbstained:unknown.filter(a=>a.abstained).length,groundedness:'manual review required'};
 report.answers=answers;
 if(scored.length!==dataset.questions.length){report.status='partial';process.exitCode=2;}
 return report;
}

if(require.main===module){
 const [repo,...args]=process.argv.slice(2);
 const reuse=args.find(arg=>arg.startsWith('--answers-from='))?.slice(15);
 const url=args.find(arg=>arg.startsWith('--python-url='))?.slice(13)||'http://127.0.0.1:3002';
 const task=reuse?evaluateAnswers(repo,JSON.parse(fs.readFileSync(reuse,'utf8')),url):run(repo);
 task.then(report=>console.log(JSON.stringify(report,null,2))).catch(()=>{console.error('Vector diagnostic could not start; check source snapshot and credentials');process.exitCode=2;});
}
module.exports={cosine};
