'use strict';
// Diagnostic only: real Gemini vectors ranked in memory, not Atlas hybrid search.
const dataset = require('./questions.json');
const {verifyDataset, coverage, metrics} = require('./evaluate');
const {buildCodeChunks} = require('../src/utils/codeChunks');
const {embedText, chunkEmbeddingText, formatEvidence, DEFAULT_MAX_CHUNKS} = require('../src/services/codebaseStore');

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

if(require.main===module){
 const [repo,...args]=process.argv.slice(2);
 if(!repo||args.length){
  console.error('Usage: node evaluation/evaluate-vector-local.js <frozen source checkout> (retrieval only)');
  process.exitCode=2;
 }else{
  require('dotenv').config({path:require('node:path').join(__dirname,'../.env')});
  run(repo).then(report=>console.log(JSON.stringify(report,null,2))).catch(()=>{console.error('Vector diagnostic could not start; check snapshot and credentials');process.exitCode=2;});
 }
}
module.exports={cosine};
