'use strict';
const {redactData} = require('../utils/secretRedaction');

// One request, no retries: provider failures and incomplete output are explicit.
async function complete(messages, {maxTokens=4096, signal, fetcher=global.fetch}={}) {
  const key=process.env.LLM_API_KEY || process.env.GROQ_API_KEY;
  if (!key) throw new Error('LLM_API_KEY/GROQ_API_KEY is not configured');
  const base=(process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
  const model=process.env.LLM_MODEL || process.env.GROQ_CHAT_MODEL || 'openai/gpt-oss-120b';
  const timeout=AbortSignal.timeout(60000);
  const response=await fetcher(base+'/chat/completions', {
    method:'POST',
    headers:{
      'Content-Type':'application/json',
      Authorization:'Bearer '+key,
      'User-Agent':'RepoDoc-AI/1.0 (repository documentation assistant)'
    },
    redirect:'error',
    signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
    body:JSON.stringify({model,messages:redactData(messages),max_completion_tokens:maxTokens,temperature:0.2,stream:false})
  });
  if (!response.ok) {
    const error=new Error('LLM API HTTP '+response.status);
    error.status=response.status;
    throw error;
  }
  const data=await response.json();
  const choice=data.choices?.[0];
  const content=choice?.message?.content;
  if (choice?.finish_reason!=='stop' || typeof content!=='string' || !content.trim() || content.length>150000) {
    throw new Error('Incomplete or invalid LLM response');
  }
  return content.trim();
}
module.exports={complete};
