const PYTHON_SERVICE_URL = process.env.PYTHON_SERVICE_URL || 'http://127.0.0.1:3002';

async function modifyReadme(readme, instruction, context = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch(`${PYTHON_SERVICE_URL}/api/llm/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ readme, instruction }),
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (response.status === 429) {
      const err = new Error('LLM quota exceeded');
      err.retryable = true;
      throw err;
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

module.exports = { modifyReadme };
