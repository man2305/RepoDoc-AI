const PYTHON_SERVICE_URL = process.env.PYTHON_SERVICE_URL || 'http://127.0.0.1:3002';

function detectIntent(instruction) {
  const lower = instruction.toLowerCase();
  const endsWithQuestion = /\?\s*$/.test(instruction.trim());
  const qPatterns = /\b(what|how|why|which|where|when|who|can you|could you|tell me|explain|describe|summarize|list|show|give me|do we|does|is there|are there|is the|are the)\b/i;
  const modPatterns = /\b(add|remove|delete|replace|change|rename|reorder|move|put|shorten|rewrite|edit|update|make|fix|improve|expand|elaborate|add more|include|tone|style|formal|casual|friendl|professional)\b/i;

  if (endsWithQuestion || qPatterns.test(lower)) return 'question';
  if (modPatterns.test(lower)) return 'modification';
  return 'modification';
}

async function callPythonModify(readme, instruction, intent) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);

  try {
    const response = await fetch(`${PYTHON_SERVICE_URL}/api/llm/modify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ readme, instruction, intent }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (response.status === 429) {
      throw new Error('LLM quota exceeded');
    }
    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err.error || `Python service error: ${response.status}`);
    }

    return await response.json();
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

async function modifyReadme(readme, instruction, context = {}) {
  const intent = detectIntent(instruction);

  try {
    const result = await callPythonModify(readme, instruction, intent);
    return result;
  } catch (err) {
    console.error('Python LLM error:', err.message);

    if (err.name === 'AbortError') {
      return { type: 'answer', content: 'Response took too much time. Try again later.' };
    }
    if (err.message.includes('quota') || err.message.includes('429')) {
      return { type: 'answer', content: 'AI quota exhausted. Try again later.' };
    }
    if (err.cause?.code === 'ECONNREFUSED' || err.message.includes('ECONNREFUSED') || err.message.includes('fetch failed')) {
      return { type: 'answer', content: 'AI service is not available. The Python LLM service failed to start on the server.' };
    }
    return { type: 'answer', content: `AI service error: ${err.message}` };
  }
}

module.exports = { modifyReadme };
