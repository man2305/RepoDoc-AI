/**
 * LLM Integration
 * Calls Python Flask service which handles LangChain + Gemini
 */

const PYTHON_SERVICE_URL = process.env.PYTHON_SERVICE_URL || 'http://127.0.0.1:3002';

/**
 * Build a rich context string from all available source files
 */
function buildRichContext(context) {
  const parts = [];

  if (context.configFiles['package.json']) {
    try {
      const pkg = JSON.parse(context.configFiles['package.json']);
      parts.push(`package.json: name=${pkg.name}, description="${pkg.description || 'none'}", scripts=${JSON.stringify(pkg.scripts || {})}`);
    } catch {}
  }
  if (context.configFiles['README.md']) {
    parts.push(`Existing README:\n${context.configFiles['README.md'].substring(0, 4000)}`);
  }
  if (context.configFiles['.env.example']) {
    parts.push(`.env.example:\n${context.configFiles['.env.example'].substring(0, 2000)}`);
  }

  for (const f of context.routeFiles) {
    parts.push(`[ROUTE] ${f.path}:\n${f.content.substring(0, 3000)}`);
  }
  for (const f of context.modelFiles) {
    parts.push(`[MODEL] ${f.path}:\n${f.content.substring(0, 2500)}`);
  }
  for (const f of context.sourceFiles.slice(0, 15)) {
    parts.push(`[SOURCE] ${f.path}:\n${f.content.substring(0, 2000)}`);
  }

  return parts.join('\n\n---\n\n');
}

/**
 * Call Python service for a section generation
 */
async function callPythonGenerate(section, context, techStack, llmConfig = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);

  try {
    const response = await fetch(`${PYTHON_SERVICE_URL}/api/llm/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ section, context, techStack, ...llmConfig }),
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

    const data = await response.json();
    return data.result;
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

/**
 * Call Python service for route enrichment
 */
async function callPythonEnrichRoutes(routes, context, llmConfig = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(`${PYTHON_SERVICE_URL}/api/llm/enrich-routes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routes, context, ...llmConfig }),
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

    const data = await response.json();
    return data.result;
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

// ============================================================
// SECTION GENERATORS — call Python service
// ============================================================

async function generateOverview(context, techStack, llmConfig) {
  return callPythonGenerate('overview', context, techStack, llmConfig);
}

async function generateFeatures(context, techStack, llmConfig) {
  return callPythonGenerate('features', context, techStack, llmConfig);
}

async function generateUsage(context, techStack, llmConfig) {
  return callPythonGenerate('usage', context, techStack, llmConfig);
}

async function generateImprovements(context, techStack, llmConfig) {
  return callPythonGenerate('improvements', context, techStack, llmConfig);
}

async function generateArchitecture(context, techStack, llmConfig) {
  return callPythonGenerate('architecture', context, techStack, llmConfig);
}

async function enrichRoutes(routes, context, llmConfig) {
  if (routes.length === 0) return routes;
  try {
    return await callPythonEnrichRoutes(routes, context, llmConfig);
  } catch (err) {
    console.error('Enrich routes failed, using fallback:', err.message);
    return routes.map(r => ({
      ...r,
      purpose: guessRoutePurpose(r.endpoint),
    }));
  }
}

/**
 * Fallback: guess route purpose from path
 */
function guessRoutePurpose(endpoint) {
  if (!endpoint) return '';
  const lower = endpoint.toLowerCase();

  if (/\/login|\/signin/i.test(lower)) return 'Authenticate user credentials and return JWT token';
  if (/\/register|\/signup/i.test(lower)) return 'Register a new user account with email and password';
  if (/\/logout/i.test(lower)) return 'Terminate user session and invalidate refresh token';
  if (/\/forgot-password/i.test(lower)) return 'Send password reset email to user';
  if (/\/reset-password/i.test(lower)) return 'Set new password using reset token from email';
  if (/\/verify-email/i.test(lower)) return 'Verify user email address via token';
  if (/\/refresh-token/i.test(lower)) return 'Generate new access token from refresh token';

  const segments = lower.split('/').filter(Boolean);

  if (segments.some(s => s === 'posts')) {
    if (/\/:id\/like/i.test(lower)) return 'Increment like count on a post';
    if (/\/:id\/unlike/i.test(lower)) return 'Decrement like count on a post';
    if (/\/:id\/comments/i.test(lower)) return 'Get or add comments on a specific post';
    if (/\/:postid\/comments/i.test(lower)) return 'Get or add comments on a specific post';
    if (/\/:id/i.test(lower)) return 'Get, update, or delete a specific post by ID';
    if (/\/(search|tag|tags)/i.test(lower)) return 'Search or filter posts by tag or query';
    if (/post$/i.test(lower)) return 'Create a new post or list all published posts';
  }

  if (segments.some(s => s === 'comments')) {
    if (/\/:postid/i.test(lower)) return 'List comments for a specific post';
    if (/\/:id/i.test(lower)) return 'Get, update, or delete a specific comment by ID';
    if (/comment$/i.test(lower)) return 'Add a comment to a post or list all comments';
  }

  if (segments.some(s => s === 'users')) {
    if (/\/:id/i.test(lower)) return 'Get, update, or delete a specific user by ID';
    if (/user$/i.test(lower)) return 'List all users or create a new user';
  }

  if (segments.some(s => s === 'auth')) {
    if (/\/login/i.test(lower)) return 'Authenticate user credentials and return JWT token';
    if (/\/register|\/signup/i.test(lower)) return 'Register a new user account';
    if (/\/logout/i.test(lower)) return 'Terminate user session';
    if (/\/forgot-password/i.test(lower)) return 'Send password reset email';
    if (/\/reset-password/i.test(lower)) return 'Set new password via reset token';
    if (/\/refresh-token/i.test(lower)) return 'Generate new access token from refresh token';
    if (/\/verify/i.test(lower)) return 'Verify user email or token';
  }

  if (/\/:id\/like/i.test(lower)) return 'Like or upvote a resource';
  if (/\/:id\/unlike/i.test(lower)) return 'Unlike or remove upvote from a resource';
  if (/\/:postid/i.test(lower)) return 'List items related to a specific parent resource';
  if (/\/:id\/comments/i.test(lower)) return 'Get or add comments on a resource';
  if (/\/:id/i.test(lower)) return 'Get, update, or delete a specific resource by ID';

  if (/\/upload/i.test(lower)) return 'Upload file with validation';
  if (/\/search/i.test(lower)) return 'Search resources by query parameters';
  if (/\/admin/i.test(lower)) return 'Admin-only operation requiring elevated privileges';
  if (/\/health/i.test(lower)) return 'Health check endpoint for monitoring';
  if (/\/status/i.test(lower)) return 'Service status check';

  return '';
}

/**
 * Run all LLM analyses in parallel
 */
async function runAllAnalyses(context, techStack, llmConfig = {}) {
  const results = await Promise.allSettled([
    generateOverview(context, techStack, llmConfig),
    generateFeatures(context, techStack, llmConfig),
    generateUsage(context, techStack, llmConfig),
  ]);

  const get = (idx, fallback) =>
    results[idx].status === 'fulfilled' ? results[idx].value : fallback;

  return {
    overview: get(0, ''),
    features: Array.isArray(get(1, [])) ? get(1, []) : [],
    usage: get(2, ''),
    improvements: [],
    architecture: [],
  };
}

function extractScripts(packageJsonStr) {
  try {
    const pkg = JSON.parse(packageJsonStr);
    return JSON.stringify(pkg.scripts || {}, null, 2);
  } catch {
    return '';
  }
}

module.exports = {
  buildRichContext,
  generateOverview,
  generateFeatures,
  enrichRoutes,
  generateUsage,
  generateImprovements,
  generateArchitecture,
  runAllAnalyses,
  guessRoutePurpose,
  extractScripts,
};
