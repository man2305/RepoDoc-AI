'use strict';
const mongoose=require('mongoose');
const crypto=require('node:crypto');
const {buildCodeChunks}=require('../utils/codeChunks');
const {redactSecrets}=require('../utils/secretRedaction');

const COLLECTION='repodoc_code_chunks';
const WORKSPACES='repodoc_workspaces';
const INDEX_NAME=process.env.VECTOR_INDEX_NAME||'repodoc_code_vector';
const EMBEDDING_MODEL=process.env.EMBEDDING_MODEL||'gemini-embedding-001';
const DIMENSIONS=768;
// Raised from 60: on the 25-question benchmark, labelled-evidence coverage
// rose from 46.875% (cap 60) to 87.5% (cap 120). See docs/EVALUATION_REPORT.md.
const DEFAULT_MAX_CHUNKS=120;
const TTL_MS=24*60*60*1000;
let connPromise;

function enabled(){return Boolean(process.env.MONGODB_URI && process.env.GEMINI_API_KEY);}
function sha(s){return crypto.createHash('sha256').update(s).digest('hex');}
function sleep(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
async function collections(){
 if(!enabled())throw new Error('MONGODB_URI and GEMINI_API_KEY are required to enable codebase search');
 if(!connPromise){
  connPromise=(async()=>{
   const connection=mongoose.createConnection(process.env.MONGODB_URI,{dbName:process.env.MONGODB_DB_NAME||'repodoc_ai',maxPoolSize:5,serverSelectionTimeoutMS:10000});
   await connection.asPromise();
   const db=connection.db;
   const chunks=db.collection(COLLECTION);
   const workspaces=db.collection(WORKSPACES);
   await Promise.all([
    chunks.createIndex({workspaceId:1,hash:1},{unique:true}),
    chunks.createIndex({expiresAt:1},{expireAfterSeconds:0}),
    chunks.createIndex({content:'text',path:'text'}),
    workspaces.createIndex({expiresAt:1},{expireAfterSeconds:0})
   ]);
   return {chunks,workspaces,connection};
  })().catch(err=>{connPromise=null;throw err;});
 }
 return connPromise;
}

async function embedText(text,taskType='RETRIEVAL_DOCUMENT',options={}){
 const key=process.env.GEMINI_API_KEY;
 if(!key)throw new Error('GEMINI_API_KEY missing');
 const fetcher=options.fetcher||fetch;
 const endpoint='https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(EMBEDDING_MODEL)+':embedContent';
 const payload={model:'models/'+EMBEDDING_MODEL,content:{parts:[{text:redactSecrets(text).slice(0,4500)}]},taskType,outputDimensionality:DIMENSIONS};
 for(let attempt=0;attempt<3;attempt++){
  let response;
  try{
   response=await fetcher(endpoint,{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},body:JSON.stringify(payload),signal:AbortSignal.timeout(30000)});
  }catch(err){if(attempt===2)throw err;await sleep((attempt+1)*500);continue;}
  if(!response.ok){
   if((response.status===429||response.status>=500)&&attempt<2){await sleep((attempt+1)*1000);continue;}
   throw new Error('Embedding API error '+response.status);
  }
  const data=await response.json();
  const vector=data.embedding?.values;
  if(!Array.isArray(vector)||vector.length!==DIMENSIONS||vector.some(n=>!Number.isFinite(n)))throw new Error('Unexpected embedding dimensions');
  return vector;
 }
}

// MongoDB text indexes interpret a field named "language" as a stemmer override.
// Source-code file extensions such as "md", "js" and "ts" are NOT valid text-index languages.
function toStoredChunk(chunk, workspaceId, embedding, expiresAt){
 const {language: fileLanguage, ...metadata}=chunk;
 return {...metadata,fileLanguage,workspaceId,embedding,expiresAt};
}

// Embed path, language and declared symbol names alongside the code, so a
// question naming a function or route matches its chunk more strongly.
function chunkEmbeddingText(chunk){
 const symbols=new Set();
 const pattern=/\b(?:function|class|interface|def)\s+([A-Za-z_$][\w$]*)|\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(|\b(?:app|router)\.(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/g;
 for(const match of chunk.content.matchAll(pattern)){
  const symbol=match[1]||match[2]||(match[3]&&match[4]?match[3].toUpperCase()+' '+match[4]:null);
  if(symbol)symbols.add(symbol);
  if(symbols.size>=12)break;
 }
 const header=['File: '+chunk.path];
 if(chunk.language)header.push('Language: '+chunk.language);
 if(symbols.size)header.push('Symbols: '+Array.from(symbols).join(', '));
 return header.join('\n')+'\n'+chunk.content;
}

async function indexRepository(projectPath,sourceUrl=null){
 if(!enabled())return {status:'disabled',message:'Configure MongoDB Atlas and Gemini embeddings to enable codebase Q&A'};
 const {chunks,workspaces}=await collections();
 const sourceChunks=buildCodeChunks(projectPath,{maxChunks:Number(process.env.MAX_CODE_CHUNKS)||DEFAULT_MAX_CHUNKS,maxBytes:2*1024*1024});
 if(!sourceChunks.length)return {status:'empty',message:'No supported source files found'};
 const workspaceId=crypto.randomUUID();
 const accessKey=crypto.randomBytes(32).toString('hex');
 const expiresAt=new Date(Date.now()+TTL_MS);
 await workspaces.insertOne({workspaceId,accessHash:sha(accessKey),sourceUrl,createdAt:new Date(),expiresAt,status:'indexing'});
 try{
  // Limit parallel provider requests; each document gets an independent vector.
  let next=0;
  const workers=Array.from({length:3},async()=>{
   while(next<sourceChunks.length){
    const index=next++;
    const chunk=sourceChunks[index];
    const embedding=await embedText(chunkEmbeddingText(chunk));
    await chunks.insertOne(toStoredChunk(chunk,workspaceId,embedding,expiresAt));
   }
  });
  const outcomes=await Promise.allSettled(workers);
  if(outcomes.some(result=>result.status==='rejected')) throw new Error('Codebase indexing failed');
  await workspaces.updateOne({workspaceId},{$set:{status:'ready',chunkCount:sourceChunks.length}});
  return {status:'ready',id:workspaceId,accessKey,chunkCount:sourceChunks.length,expiresAt:expiresAt.toISOString()};
 }catch(err){
  await Promise.allSettled([chunks.deleteMany({workspaceId}),workspaces.deleteOne({workspaceId})]);
  throw err;
 }
}

async function authorizeWorkspace(id,accessKey,getCollections=collections){
 if(typeof id!=='string'||typeof accessKey!=='string'||!/^[-a-f0-9]{36}$/i.test(id)||! /^[a-f0-9]{64}$/i.test(accessKey)){
  const err=new Error('Invalid codebase access credentials');err.status=403;throw err;
 }
 const {workspaces}=await getCollections();
 const ws=await workspaces.findOne({workspaceId:id,status:'ready',expiresAt:{$gt:new Date()}});
 const actual=Buffer.from(sha(accessKey),'hex');
 const expected=Buffer.from(ws?.accessHash||'0'.repeat(64),'hex');
 if(expected.length!==actual.length||!crypto.timingSafeEqual(actual,expected)||!ws||new Date(ws.expiresAt)<=new Date()){
  const err=new Error('Codebase access denied or expired');err.status=403;throw err;
 }
 return ws;
}

function mergeRanked(vectorResults,keywordResults,limit=6){
 const scores=new Map();
 for(const [group,weight] of [[vectorResults,1],[keywordResults,1.1]]){
  group.forEach((item,i)=>{
   const id=String(item._id);
   const existing=scores.get(id)||{document:item,score:0};
   existing.score+=weight/(60+i+1);
   scores.set(id,existing);
  });
 }
 const ranked=Array.from(scores.values()).sort((a,b)=>b.score-a.score).map(x=>x.document);
 // Drop chunks that mostly repeat an already-kept chunk from the same file,
 // so the limited evidence slots cover more distinct code.
 const kept=[];
 for(const document of ranked){
  const duplicate=kept.some(other=>other.path===document.path
   && Number.isFinite(other.startLine)&&Number.isFinite(document.startLine)
   && Math.min(other.endLine,document.endLine)-Math.max(other.startLine,document.startLine)+1
      > Math.min(other.endLine-other.startLine,document.endLine-document.startLine)/2);
  if(!duplicate)kept.push(document);
  if(kept.length>=limit)break;
 }
 return kept;
}
function formatEvidence(rows){
 const fileContext={};
 const sources=[];
 for(const item of rows){
  const full=redactSecrets(item.content);
  const content=full.slice(0,2600);
  const endLine=full.length>2600?Math.min(item.endLine,item.startLine+content.split('\n').length-1):item.endLine;
  const ref=item.path+':L'+item.startLine+'-L'+endLine;
  fileContext[ref]=content;
  sources.push({path:item.path,startLine:item.startLine,endLine,ref});
 }
 return {fileContext,sources};
}

// Add code identifiers from the question to keyword search, so a question
// naming authorizeWorkspace or MAX_CODE_CHUNKS matches that exact code.
function keywordQuery(question){
 const identifiers=question.match(/`([^`]+)`|\b[a-z]+(?:[A-Z][a-z0-9]*)+\b|\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b|\b[a-z]+(?:_[a-z0-9]+)+\b/g)||[];
 const terms=identifiers.map(term=>term.replace(/`/g,''));
 return terms.length?question+' '+Array.from(new Set(terms)).join(' '):question;
}

async function retrieveContext(workspaceId,accessKey,question,{getCollections=collections,embed=embedText}={}){
 if(typeof question!=='string'||question.trim().length<3||question.length>700){
  const err=new Error('Question must be 3-700 characters');err.status=400;throw err;
 }
 const workspace=await authorizeWorkspace(workspaceId,accessKey,getCollections);
 const {chunks}=await getCollections();
 workspaceId=workspace.workspaceId;
 let vectorRows=[];
 let warning=null;
 try {
  const queryVector=await embed(question,'RETRIEVAL_QUERY');
  vectorRows=await chunks.aggregate([
   {$vectorSearch:{index:INDEX_NAME,path:'embedding',queryVector,numCandidates:150,limit:15,filter:{workspaceId}}},
   {$project:{path:1,content:1,startLine:1,endLine:1,workspaceId:1,score:{$meta:'vectorSearchScore'}}}
  ]).toArray();
 }catch(error){
  // Only lexical search remains available when the Atlas vector index is absent/unavailable.
  console.warn('Vector Search unavailable');
  warning='Vector index unavailable; using keyword retrieval only';
 }
 let keywordRows=[];
 let keywordFailed=false;
 try {
  keywordRows=await chunks.find({workspaceId,$text:{$search:keywordQuery(question)}})
   .project({path:1,content:1,startLine:1,endLine:1,workspaceId:1,score:{$meta:'textScore'}}).sort({score:{$meta:'textScore'}}).limit(15).toArray();
 }catch(error){keywordFailed=true;console.warn('Text search unavailable');}
 if(warning&&keywordFailed)throw new Error('Codebase retrieval unavailable');
 if(keywordFailed)warning='Keyword retrieval unavailable; using vector retrieval only';
 vectorRows=vectorRows.filter(row=>row.workspaceId===workspaceId);
 keywordRows=keywordRows.filter(row=>row.workspaceId===workspaceId);
 const merged=mergeRanked(vectorRows,keywordRows);
 return {...formatEvidence(merged),vectorCount:vectorRows.length,retrievalMode:keywordFailed?'vector-only':warning?'keyword-only':'hybrid',warning,sourceUrl:workspace.sourceUrl||null};
}

async function verifyConnectivity(){
  const {workspaces}=await collections();
  await workspaces.findOne({workspaceId:'__repodoc_health__'});
  await embedText('RepoDoc AI connectivity check','RETRIEVAL_QUERY');
  return true;
}

module.exports={authorizeWorkspace,enabled,embedText,chunkEmbeddingText,keywordQuery,indexRepository,retrieveContext,mergeRanked,formatEvidence,verifyConnectivity,toStoredChunk,DEFAULT_MAX_CHUNKS};
