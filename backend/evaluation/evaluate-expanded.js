'use strict';
// External candidate transport is explicit: Atlas vectors and text query rows
// are gathered independently; actual production rank fusion, evidence and
// generation functions are used here. No retrieval parameters are tuned.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { buildCodeChunks } = require('../src/utils/codeChunks');
const { chunkEmbeddingText, keywordQuery, mergeRanked, formatEvidence } = require('../src/services/codebaseStore');
const { complete } = require('../src/services/groqClient');
const { questionMessages } = require('../src/utils/prompts');
const { validateAnswer, ABSTAIN, citationRanges } = require('../src/utils/citations');
const { metrics, matches, maxGroqCalls } = require('./evaluate');
const dataset = require('./questions-expanded.json');
const dirs = process.argv.slice(2, 4);
const artifact = process.argv[4];
function read(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function write(file, value) { fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {mode:0o600}); }
function prepare() {
  if (!artifact) throw Error('Specify both pinned checkout paths and artifact directory');
  fs.mkdirSync(artifact, {recursive:true,mode:0o700});
  const sources = dataset.sources.map((source, i) => {
    for (const q of source.questions) for (const e of q.evidence) {
      const bytes=fs.readFileSync(path.join(dirs[i], e.path));
      if (crypto.createHash('sha256').update(bytes).digest('hex') !== e.sha256) throw Error('Source hash mismatch: '+e.path);
      if (e.endLine > bytes.toString().split('\n').length || e.startLine < 1 || e.startLine > e.endLine) throw Error('Invalid evidence: '+e.path);
    }
    const chunks=buildCodeChunks(dirs[i]);
    const workspaceId=crypto.randomUUID();
    const documents=chunks.map(c=>({...c,_id:crypto.createHash('sha256').update(workspaceId+c.hash).digest('hex'),embeddingText:chunkEmbeddingText(c),workspaceId}));
    const questions=source.questions.map(q=>({id:q.id,question:q.question,keywordQuery:keywordQuery(q.question)}));
    const targets=source.questions.flatMap(q=>q.evidence);
    return {repository:source.repository,sourceCommit:source.sourceCommit,workspaceId,documents,questions,coverage:{chunks:chunks.length,evidenceTargets:targets.length,availableTargets:targets.filter(t=>chunks.some(c=>matches(c,t))).length}};
  });
  write(path.join(artifact,'prepared.json'),sources);
  console.log(JSON.stringify(sources.map(({repository,coverage})=>({repository,coverage}))));
}
function rank() {
  const prepared=read(path.join(artifact,'prepared.json'));
  const results=[];
  for(let i=0;i<prepared.length;i++){
    const {workspaceId,documents,repository}=prepared[i];const byId=new Map(documents.map(d=>[d._id,d]));
    const qset=dataset.sources[i].questions;
    for(const q of qset){
      const candidate=read(path.join(artifact,'candidates-'+q.id+'.json'));
      const hydrate=rows=>rows.map(row=>{const doc=byId.get(String(row._id));if(!doc||row.workspaceId!==workspaceId)throw Error('Unexpected candidate workspace or chunk');return {...doc,score:row.score};});
      const vector=hydrate(candidate.vector),keyword=hydrate(candidate.keyword);
      const contexts={};
      for(const mode of ['vector-only','hybrid']){
        const ctx=formatEvidence(mergeRanked(vector,mode==='hybrid'?keyword:[],6,q.question));
        contexts[mode]={...ctx,metrics:metrics(ctx.sources,q.evidence)};
      }
      results.push({id:q.id,repository,question:q.question,expectedAnswer:q.expectedAnswer,evidence:q.evidence,contexts,queryLatencyMs:candidate.queryLatencyMs??null});
    }
  }
  write(path.join(artifact,'contexts.json'),results);
  console.log('Ranked '+results.length+' questions');
}
async function generate(){
  const budget=maxGroqCalls(process.argv);
  if(!process.env.GROQ_API_KEY)throw Error('Missing GROQ_API_KEY');
  if(process.env.LLM_BASE_URL||process.env.LLM_MODEL||process.env.LLM_API_KEY)throw Error('Provider override not permitted');
  const questions=read(path.join(artifact,'contexts.json'));
  const plan=questions.flatMap(q=>['vector-only','hybrid'].map(mode=>({q,mode})));
  let attempts=0,stopped=null;
  const records=[];
  const model=process.env.GROQ_CHAT_MODEL||'openai/gpt-oss-120b';
  const fetcher=async (url,opts)=>{
    attempts++;
    const res=await fetch(url,opts);
    return res;
  };
  // One request per nonempty evidence context; same prompt and model as production.
  for(const {q,mode} of plan){
    const context=q.contexts[mode];let record={id:q.id,repository:q.repository,mode,sourceRefs:context.sources.map(s=>s.ref),metrics:context.metrics};
    if(stopped||attempts>=budget) record={...record,status:'skipped',reason:stopped||'budget exhausted'};
    else if(!context.sources.length)record={...record,status:'abstained-without-provider',answer:ABSTAIN};
    else {
      const before=attempts,start=Date.now();
      try{
        const raw=await complete(questionMessages('',q.question,context.fileContext),{maxTokens:2048,fetcher});
        const guarded=validateAnswer(raw,context.sources);
        record={...record,status:'completed',answer:guarded.answer,guardAccepted:guarded.valid,citedExpectedEvidence:citationRanges(guarded.answer).some(ref=>q.evidence.some(e=>e.path===ref.path && ref.endLine>=e.startLine && ref.startLine<=e.endLine)),latencyMs:Date.now()-start};
      }catch(err){record={...record,status:'failed',providerStatus:err.status??null,reason:err.status?'HTTP '+err.status:'Generation failed'};if([401,403,429].includes(err.status))stopped='Provider HTTP '+err.status;}
      record.providerAttempts=attempts-before;
    }
    records.push(record);
    write(path.join(artifact,'generation.json'),{model,budget,attempts,planned:plan.length,stopped,records});
    console.log(q.id,mode,record.status,attempts+'/'+budget);
  }
}
if(process.argv.includes('--prepare'))prepare();else if(process.argv.includes('--rank'))rank();else if(process.argv.includes('--generate'))generate().catch(err=>{console.error(err.message);process.exitCode=1;});else throw Error('Specify --prepare, --rank, or --generate');
