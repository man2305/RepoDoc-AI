const express = require('express');
const router = express.Router();
const { detectIntent, findTargetSection, applySectionChanges, removeSection, isSectionDeletion } = require('../utils/chatModifier');
const { enabled: vectorEnabled, retrieveContext } = require('../services/codebaseStore');

const PYTHON_SERVICE_URL = process.env.PYTHON_SERVICE_URL || 'http://127.0.0.1:3002';
const CHAT_TIMEOUT_MS = 120000;

const writeEvent = (res, payload) => {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
};

router.post('/chat', async (req, res) => {
  const { readme, message, fileContext, codebase } = req.body;

  if (!readme || !message) {
    return res.status(400).json({ error: 'readme and message are required' });
  }

  if (typeof readme !== 'string' || typeof message !== 'string' || message.length > 700 || readme.length > 120000) {
    return res.status(400).json({error:'Invalid README or message size'});
  }
  const intent = detectIntent(message);
  let retrieved = null;
  if(intent === 'question' && codebase?.id && codebase?.accessKey){
    if(!vectorEnabled())return res.status(503).json({error:'Codebase search is not configured'});
    try{
      retrieved = await retrieveContext(codebase.id,codebase.accessKey,message);
    }catch(err){
      return res.status(err.status||503).json({error:err.status===403?'Codebase access denied':err.status===400?err.message:'Codebase retrieval unavailable'});
    }
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  if(retrieved){
    writeEvent(res,{sources:retrieved.sources,retrievalMode:retrieved.retrievalMode,warning:retrieved.warning});
    if(retrieved.sources.length===0){
      writeEvent(res,{type:'answer'});
      writeEvent(res,{token:'I could not find relevant source code in the indexed repository. Please ask about a specific file or function.'});
      writeEvent(res,{done:true});
      return res.end();
    }
  }

  let mode = 'full';
  let pyReadme = readme;
  let targetSection = null;

  if (intent === 'modification') {
    targetSection = findTargetSection(readme, message);
    if (targetSection && isSectionDeletion(message)) {
      // Deterministic section removal — no LLM round-trip needed
      const finalReadme = removeSection(readme, targetSection);
      writeEvent(res, { type: 'readme' });
      writeEvent(res, { final: finalReadme });
      writeEvent(res, { done: true });
      return res.end();
    }
    if (targetSection) {
      mode = 'section';
      pyReadme = targetSection.content.join('\n');
    }
  }

  let fullContent = '';
  let responded = false;

  const timer = setTimeout(() => {
    if (responded) return;
    responded = true;
    writeEvent(res, { error: 'Request timed out. Please try again later.' });
    res.end();
  }, CHAT_TIMEOUT_MS);

  try {
    const pyResp = await fetch(`${PYTHON_SERVICE_URL}/api/llm/chat-stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        readme: pyReadme,
        instruction: message,
        intent,
        mode,
        // Never trust browser-provided source context when an indexed workspace exists.
        fileContext: retrieved ? retrieved.fileContext : (fileContext || {}),
      }),
    });

    if (!pyResp.ok) {
      clearTimeout(timer);
      const err = await pyResp.json().catch(() => ({}));
      responded = true;
      writeEvent(res, { error: err.error || `Python service error: ${pyResp.status}` });
      return res.end();
    }

    const reader = pyResp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (!responded) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n\n')) !== -1) {
        const event = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const line = event.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;

        try {
          const data = JSON.parse(payload);
          if (data.type) {
            writeEvent(res, { type: data.type });
          }
          if (data.token) {
            fullContent += data.token;
            writeEvent(res, { token: data.token });
          }
          if (data.error) {
            clearTimeout(timer);
            responded = true;
            writeEvent(res, { error: data.error });
            return res.end();
          }
        } catch {}
      }
    }

    clearTimeout(timer);
    if (responded) return;

    if (intent === 'modification') {
      let finalReadme;
      if (mode === 'section' && targetSection) {
        finalReadme = applySectionChanges(readme, targetSection, fullContent);
      } else {
        finalReadme = fullContent;
      }
      writeEvent(res, { final: finalReadme });
    }

    writeEvent(res, { done: true });
    res.end();
  } catch (err) {
    clearTimeout(timer);
    console.error('Chat error:', err.message);
    if (responded) return;
    responded = true;
    if (err.cause?.code === 'ECONNREFUSED' || err.message.includes('fetch failed')) {
      writeEvent(res, { error: 'AI service is not available. The Python LLM service failed to start on the server.' });
    } else if (err.name === 'AbortError') {
      writeEvent(res, { error: 'Response took too much time. Try again later.' });
    } else {
      writeEvent(res, { error: err.message });
    }
    res.end();
  }
});

module.exports = router;
