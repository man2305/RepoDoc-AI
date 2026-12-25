'use strict';
const express=require('express');
const router=express.Router();
const {enabled:vectorEnabled,retrieveContext}=require('../services/codebaseStore');
const {complete}=require('../services/groqClient');
const {questionMessages}=require('../utils/prompts');
const {redactSecrets}=require('../utils/secretRedaction');
const {validateAnswer,ABSTAIN}=require('../utils/citations');

const writeEvent=(res,payload)=>res.write('data: '+JSON.stringify(payload)+'\n\n');

router.post('/chat',async(req,res)=>{
  const {readme,message,codebase}=req.body || {};
  if(typeof readme!=='string'||!readme.trim()||readme.length>120000||
     typeof message!=='string'||message.trim().length<3||message.length>700){
    return res.status(400).json({error:'Valid README and question (3-700 characters) required'});
  }
  let retrieved=null;
  if(codebase!=null && (!codebase.id||!codebase.accessKey) &&
     !(codebase.status==='empty'&&!codebase.id&&!codebase.accessKey)){
    return res.status(403).json({error:'Codebase access denied'});
  }
  if(codebase?.id && codebase?.accessKey){
    if(!vectorEnabled())return res.status(503).json({error:'Codebase search is not configured'});
    try {
      retrieved=await retrieveContext(codebase.id,codebase.accessKey,message);
    } catch(err) {
      return res.status(err.status||503).json({error:err.status===403?'Codebase access denied':err.status===400?err.message:'Codebase retrieval unavailable'});
    }
  }

  res.setHeader('Content-Type','text/event-stream');
  res.setHeader('Cache-Control','no-cache');
  res.setHeader('X-Accel-Buffering','no');
  res.flushHeaders();
  if(retrieved){
    writeEvent(res,{sources:retrieved.sources,retrievalMode:retrieved.retrievalMode,warning:retrieved.warning});
  }
  writeEvent(res,{type:'answer'});
  if(retrieved && !retrieved.sources.length){
    writeEvent(res,{token:ABSTAIN});
    writeEvent(res,{done:true});
    return res.end();
  }

  // Buffer the provider completion before releasing it, including README-only mode.
  // This prevents leaking partial replies or unvalidated indexed citations.
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  res.once('close',cancel);
  try {
    const prompt=questionMessages(retrieved?'':readme,message,retrieved?.fileContext);
    const answer=redactSecrets(await complete(prompt,{maxTokens:2048,signal:controller.signal}));
    if(res.destroyed)return;
    writeEvent(res,{token:retrieved?validateAnswer(answer,retrieved.sources).answer:answer});
    writeEvent(res,{done:true});
  } catch(err) {
    if(res.destroyed)return;
    const providerStatus=[401,403,429].includes(err.status)?err.status:undefined;
    writeEvent(res,{error:providerStatus===429?'AI quota exhausted. Try again later.':'AI service could not complete the response.',providerStatus});
  } finally {
    res.off('close',cancel);
    if(!res.destroyed)res.end();
  }
});
module.exports=router;
