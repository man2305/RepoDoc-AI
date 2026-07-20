/**
 * LLM Integration
 * Google Gemini via LangChain — detailed prompts for comprehensive README generation
 */

const { ChatGoogleGenerativeAI } = require('@langchain/google-genai');
const { HumanMessage, SystemMessage } = require('@langchain/core/messages');
const { StringOutputParser } = require('@langchain/core/output_parsers');

const RETRY_ATTEMPTS = 2;
const RETRY_DELAY_MS = 2000;

let modelInstance = null;

function getModel() {
  if (modelInstance) return modelInstance;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is required');

  modelInstance = new ChatGoogleGenerativeAI({
    model: 'gemini-2.0-flash',
    apiKey,
    maxOutputTokens: 16384,
    temperature: 0.3,
  });
  return modelInstance;
}

const parser = new StringOutputParser();

/**
 * Invoke with retry
 */
async function invokeWithRetry(messages, attempts = RETRY_ATTEMPTS) {
  const chain = getModel().pipe(parser);
  let lastError;

  for (let i = 0; i <= attempts; i++) {
    try {
      return await chain.invoke(messages);
    } catch (err) {
      lastError = err;
      if (err.message?.includes('429') || err.message?.includes('quota')) {
        throw lastError;
      }
      if (i < attempts) {
        await new Promise(r => setTimeout(r, RETRY_DELAY_MS * (i + 1)));
      }
    }
  }
  throw lastError;
}

/**
 * Extract JSON array from LLM text response
 */
function extractJsonArray(text) {
  const match = text.match(/\[[\s\S]*\]/);
  if (match) {
    try { return JSON.parse(match[0]); } catch {}
  }
  return null;
}

/**
 * Extract JSON object from LLM text response
 */
function extractJsonObject(text) {
  const match = text.match(/\{[\s\S]*\}/);
  if (match) {
    try { return JSON.parse(match[0]); } catch {}
  }
  return null;
}

/**
 * Build a rich context string from all available source files
 */
function buildRichContext(context) {
  const parts = [];

  // Project config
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

  // Route/controller files — full content
  for (const f of context.routeFiles) {
    parts.push(`[ROUTE] ${f.path}:\n${f.content.substring(0, 3000)}`);
  }

  // Model/schema files — full content
  for (const f of context.modelFiles) {
    parts.push(`[MODEL] ${f.path}:\n${f.content.substring(0, 2500)}`);
  }

  // Source files — key logic
  for (const f of context.sourceFiles.slice(0, 15)) {
    parts.push(`[SOURCE] ${f.path}:\n${f.content.substring(0, 2000)}`);
  }

  return parts.join('\n\n---\n\n');
}

// ============================================================
// SECTION GENERATORS — detailed LLM prompts
// ============================================================

/**
 * Generate detailed project overview (5-8 paragraphs)
 */
async function generateOverview(context, techStack) {
  const techList = [
    ...techStack.frontend.map(t => `Frontend: ${t}`),
    ...techStack.backend.map(t => `Backend: ${t}`),
    ...techStack.database.map(t => `Database: ${t}`),
    ...techStack.auth.map(t => `Auth: ${t}`),
    ...techStack.other.map(t => `Tool: ${t}`),
  ].join(', ');

  const richContext = buildRichContext(context);

  const messages = [
    new SystemMessage(`You are a senior technical writer writing a comprehensive project README overview for a software application.

Your task is to write a DETAILED, multi-paragraph overview that thoroughly explains what this project is, what it does, and how it works. This is the most important section of the README — it should give a developer everything they need to understand the project at a glance.

STRUCTURE your overview into these paragraphs (use markdown ## sub-headers for each):

## What [Project Name] Does
Write 2-3 sentences explaining the core purpose of this application. What problem does it solve? Who is it for? What is the main workflow?

## Key Capabilities
Write a detailed paragraph listing and explaining the main capabilities. For example: user management, data storage, API access, authentication, file handling, etc. Be specific to THIS project's actual code.

## Architecture Overview
Explain how the application is structured. Is it MVC? Layered? What are the main components (routes, controllers, services, models, middleware)? How does data flow through the system?

## Data Model
Describe the data entities this application manages. What models/schemas exist? What fields do they have? What are the relationships between them? How is data validated?

## Authentication & Security
How do users authenticate? What security measures are in place (JWT, session, password hashing, CORS, rate limiting, helmet)? What middleware handles security?

## API Design
What API endpoints exist? How many routes? What HTTP methods are used? How are responses structured? What are the main API groups (auth, users, resources)?

## Configuration & Environment
What configuration is needed? What environment variables are required? How do you set up the project locally?

## Who Should Use This
Who is the target audience for this project? What use cases does it serve?

RULES:
- Write EVERY statement based on the actual code provided — never invent features
- Be specific: mention actual route paths, model names, field names, function names
- Write in a clear, professional tone
- Each paragraph should be 3-6 sentences
- Use markdown sub-headers (##) for each section of the overview
- The total overview should be 400-800 words`),
    new HumanMessage(`Project: ${context.projectName}

Tech Stack: ${techList}

Full project context:

${richContext}

Generate the detailed overview now.`)
  ];

  return invokeWithRetry(messages);
}

/**
 * Generate detailed features list with title + description
 */
async function generateFeatures(context, techStack) {
  const richContext = buildRichContext(context);

  const messages = [
    new SystemMessage(`You are a code analyst. Extract ALL features from the provided source code and return a JSON array of feature objects.

Each feature must have:
- "title": Short feature name (2-5 words)
- "description": Detailed 1-2 sentence explanation of what this feature does in context

CATEGORIES to extract:
1. Authentication/Authorization: login, register, logout, password reset, token refresh, email verification, role-based access
2. CRUD Operations: list everything the app can create, read, update, delete
3. API Features: pagination, filtering, sorting, search, file upload/download
4. Data Models: each model/entity with its key fields and purpose
5. Security: CORS, rate limiting, helmet, input validation, password hashing, JWT
6. Middleware: logging, error handling, auth guards, request validation
7. Database: connection pooling, indexes, transactions
8. DevOps: Docker, CI/CD, environment config, scripts
9. Testing: test frameworks, coverage, test categories
10. Email/Notifications: any email sending, notification systems

RULES:
- Extract 12-25 features
- Each description must reference actual code (function names, file paths, field names)
- Be specific: "JWT token refresh with configurable expiry" not "Token management"
- Return ONLY a JSON array — no markdown, no explanation
- Format: [{"title": "Feature Name", "description": "What it does based on code"}]`),
    new HumanMessage(`Project: ${context.projectName}
Tech Stack: ${JSON.stringify(techStack)}

Full project context:

${richContext}

Extract all features as a JSON array of {title, description} objects.`)
  ];

  const response = await invokeWithRetry(messages);
  const parsed = extractJsonArray(response);
  if (parsed && Array.isArray(parsed)) {
    return parsed
      .filter(f => f && f.title && f.description)
      .slice(0, 25);
  }

  // Fallback: try to extract from text
  return response.split('\n')
    .filter(l => l.trim() && l.includes(':') && l.length > 20)
    .map(l => {
      const parts = l.replace(/^[-*\d."]+\s*/, '').split(':');
      return { title: parts[0]?.trim() || 'Feature', description: parts.slice(1).join(':').trim() };
    })
    .slice(0, 15);
}

/**
 * Generate detailed usage instructions
 */
async function generateUsage(context, techStack) {
  let scripts = {};
  try {
    const pkg = context.configFiles['package.json'];
    if (pkg) scripts = JSON.parse(pkg).scripts || {};
  } catch {}

  const scriptList = Object.entries(scripts)
    .map(([k, v]) => `  ${k}: ${v}`)
    .join('\n');

  const routeSummary = context.routeFiles.map(f => {
    const endpoints = (f.content.match(/(?:app|router)\.(get|post|put|delete|patch)\s*\(\s*['"`]([^'"`]+)/g) || [])
      .map(e => e.replace(/.*['"`]/, ''));
    return `${f.path}: ${endpoints.join(', ')}`;
  }).join('\n');

  const envContent = context.configFiles['.env.example'] || '';
  const envVars = envContent.split('\n')
    .filter(l => l.includes('='))
    .map(l => {
      const [key, ...rest] = l.split('=');
      const desc = rest.join('=').trim();
      return `  ${key.trim()}: ${desc || '(set in deployment)'}`;
    }).join('\n');

  const messages = [
    new SystemMessage(`You are a technical writer generating COMPREHENSIVE usage documentation for a software project.

Write detailed usage documentation with these sections:

## Prerequisites
List all required software/versions (Node.js version, database, etc.)

## Installation
Step-by-step setup with actual commands from the project's scripts

## Environment Configuration
List each environment variable and explain what it's for (based on the .env.example and how variables are used in code)

## Running the Application
Show how to start the development server, build for production, run tests, etc.

## API Usage Examples
For each route group (auth, resources, etc.), show:
- The endpoint (method + path)
- What it does
- A curl or fetch example request/response

## Common Workflows
Walk through 2-3 typical use cases step by step (e.g., "Register a new user", "Create and retrieve a resource")

RULES:
- Use actual commands from package.json
- Show real API endpoints detected in the code
- Include request/response examples where possible
- Use markdown code blocks for all commands and examples
- Be specific to THIS project
- Total length: 500-1000 words`),
    new HumanMessage(`Project: ${context.projectName}
Tech Stack: ${JSON.stringify(techStack)}

Available scripts:
${scriptList || 'No package.json scripts found'}

API Routes:
${routeSummary || 'No routes detected'}

Environment Variables:
${envVars || 'No .env.example found'}

Key source files:
${context.sourceFiles.slice(0, 8).map(f => `[${f.path}]\n${f.content.substring(0, 1500)}`).join('\n\n')}

Generate comprehensive usage documentation.`)
  ];

  return invokeWithRetry(messages);
}

/**
 * Generate API route purposes with detailed descriptions
 */
async function enrichRoutes(routes, context) {
  if (routes.length === 0) return routes;

  const routeList = routes.map(r =>
    `${r.method} ${r.endpoint}`
  ).join('\n');

  const srcContext = context.routeFiles.map(f =>
    `[${f.path}]\n${f.content.substring(0, 2500)}`
  ).join('\n\n');

  const messages = [
    new SystemMessage(`You are an API analyst. For each route, write a DETAILED description.

RULES:
- Each description should be 10-30 words
- Explain WHAT the endpoint does, WHAT data it expects, and WHAT it returns
- Use action verbs: "Creates", "Retrieves", "Updates", "Deletes", "Lists", "Authenticates"
- Mention any validation, auth requirements, or special behavior
- Return ONLY a JSON array of objects with "endpoint" and "purpose" keys
- Format: [{"endpoint": "/path", "purpose": "Detailed description"}]`),
    new HumanMessage(`Project: ${context.projectName}

Routes:
${routeList}

Source code context:
${srcContext}

Generate detailed descriptions for each route.`)
  ];

  const response = await invokeWithRetry(messages);
  const parsed = extractJsonArray(response);

  if (parsed && Array.isArray(parsed)) {
    const purposeMap = {};
    for (const item of parsed) {
      if (item.endpoint && item.purpose) {
        purposeMap[item.endpoint] = item.purpose;
      }
    }
    return routes.map(r => ({
      ...r,
      purpose: purposeMap[r.endpoint] || guessRoutePurpose(r.endpoint),
    }));
  }

  return routes.map(r => ({
    ...r,
    purpose: guessRoutePurpose(r.endpoint),
  }));
}

/**
 * Fallback: guess route purpose from path
 */
function guessRoutePurpose(endpoint) {
  if (!endpoint) return '';
  const lower = endpoint.toLowerCase();

  // Auth routes
  if (/\/login|\/signin/i.test(lower)) return 'Authenticate user credentials and return JWT token';
  if (/\/register|\/signup/i.test(lower)) return 'Register a new user account with email and password';
  if (/\/logout/i.test(lower)) return 'Terminate user session and invalidate refresh token';
  if (/\/forgot-password/i.test(lower)) return 'Send password reset email to user';
  if (/\/reset-password/i.test(lower)) return 'Set new password using reset token from email';
  if (/\/verify-email/i.test(lower)) return 'Verify user email address via token';
  if (/\/refresh-token/i.test(lower)) return 'Generate new access token from refresh token';

  // Resource-specific routes (by path segments)
  const segments = lower.split('/').filter(Boolean);

  // /api/posts or /posts
  if (segments.some(s => s === 'posts')) {
    if (/\/:id\/like/i.test(lower)) return 'Increment like count on a post';
    if (/\/:id\/unlike/i.test(lower)) return 'Decrement like count on a post';
    if (/\/:id\/comments/i.test(lower)) return 'Get or add comments on a specific post';
    if (/\/:postid\/comments/i.test(lower)) return 'Get or add comments on a specific post';
    if (/\/:id/i.test(lower)) return 'Get, update, or delete a specific post by ID';
    if (/\/(search|tag|tags)/i.test(lower)) return 'Search or filter posts by tag or query';
    if (/post$/i.test(lower)) return 'Create a new post or list all published posts';
  }

  // /api/comments or /comments
  if (segments.some(s => s === 'comments')) {
    if (/\/:postid/i.test(lower)) return 'List comments for a specific post';
    if (/\/:id/i.test(lower)) return 'Get, update, or delete a specific comment by ID';
    if (/comment$/i.test(lower)) return 'Add a comment to a post or list all comments';
  }

  // /api/users or /users
  if (segments.some(s => s === 'users')) {
    if (/\/:id/i.test(lower)) return 'Get, update, or delete a specific user by ID';
    if (/user$/i.test(lower)) return 'List all users or create a new user';
  }

  // /api/auth or /auth
  if (segments.some(s => s === 'auth')) {
    if (/\/login/i.test(lower)) return 'Authenticate user credentials and return JWT token';
    if (/\/register|\/signup/i.test(lower)) return 'Register a new user account';
    if (/\/logout/i.test(lower)) return 'Terminate user session';
    if (/\/forgot-password/i.test(lower)) return 'Send password reset email';
    if (/\/reset-password/i.test(lower)) return 'Set new password via reset token';
    if (/\/refresh-token/i.test(lower)) return 'Generate new access token from refresh token';
    if (/\/verify/i.test(lower)) return 'Verify user email or token';
  }

  // Generic parameterized routes (order matters — check specific before generic)
  if (/\/:id\/like/i.test(lower)) return 'Like or upvote a resource';
  if (/\/:id\/unlike/i.test(lower)) return 'Unlike or remove upvote from a resource';
  if (/\/:postid/i.test(lower)) return 'List items related to a specific parent resource';
  if (/\/:id\/comments/i.test(lower)) return 'Get or add comments on a resource';
  if (/\/:id/i.test(lower)) return 'Get, update, or delete a specific resource by ID';

  // Common standalone routes
  if (/\/upload/i.test(lower)) return 'Upload file with validation';
  if (/\/search/i.test(lower)) return 'Search resources by query parameters';
  if (/\/admin/i.test(lower)) return 'Admin-only operation requiring elevated privileges';
  if (/\/health/i.test(lower)) return 'Health check endpoint for monitoring';
  if (/\/status/i.test(lower)) return 'Service status check';

  return '';
}

/**
 * Generate future improvements with area + description
 */
async function generateImprovements(context, techStack) {
  const fileList = [
    ...context.routeFiles.map(f => f.path),
    ...context.modelFiles.map(f => f.path),
    ...context.sourceFiles.slice(0, 12).map(f => f.path),
  ].join('\n');

  const richContext = buildRichContext(context);

  const messages = [
    new SystemMessage(`You are a senior software architect reviewing this codebase. Suggest 8-12 specific, actionable improvements.

Each suggestion must have:
- "area": Category (Security, Performance, Testing, DX, Architecture, Monitoring, Deployment, Documentation)
- "description": Specific 1-2 sentence explanation of what to improve and why

RULES:
- Each suggestion must be based on what's MISSING or could be BETTER in the actual code
- Be specific: reference file names, function names, patterns
- Don't suggest things that already exist in the code
- Focus on real gaps: missing validation, missing tests, no error handling, no logging, etc.
- Return ONLY a JSON array of {area, description} objects
- Format: [{"area": "Security", "description": "Add rate limiting..."}]`),
    new HumanMessage(`Project: ${context.projectName}
Tech Stack: ${JSON.stringify(techStack)}
Config files: ${Object.keys(context.configFiles).join(', ')}
Route files: ${context.routeFiles.length}
Model files: ${context.modelFiles.length}
Source files: ${context.sourceFiles.length}

Full project context:

${richContext}

Suggest improvements.`)
  ];

  const response = await invokeWithRetry(messages);
  const parsed = extractJsonArray(response);
  if (parsed && Array.isArray(parsed)) {
    return parsed
      .filter(f => f && f.area && f.description)
      .slice(0, 12);
  }

  return response.split('\n')
    .filter(l => l.trim() && l.length > 15 && l.length < 250)
    .map(l => {
      const text = l.replace(/^[-*\d."]+\s*/, '').trim();
      const parts = text.split(':');
      return { area: parts[0]?.trim() || 'General', description: parts.slice(1).join(':').trim() || text };
    })
    .slice(0, 8);
}

/**
 * Generate detailed architecture description
 */
async function generateArchitecture(context, techStack) {
  const richContext = buildRichContext(context);

  const messages = [
    new SystemMessage(`You are a software architect writing a detailed architecture guide for this project.

Write a COMPREHENSIVE architecture section with these sub-sections:

## Design Pattern
What architectural pattern does this project use? (MVC, layered, service-based, etc.) Explain how the layers interact.

## Request Lifecycle
Trace a typical HTTP request from entry to response:
1. Client sends request
2. Express receives it — what middleware runs first?
3. Route handler receives it
4. What validation/business logic happens?
5. How is the database accessed?
6. How is the response formatted?

## Directory Structure
Explain the purpose of each major directory and key files.

## Key Components
Describe each major component:
- Route handlers: what groups of endpoints exist?
- Models: what entities are defined and how do they relate?
- Services: what business logic is encapsulated?
- Middleware: what cross-cutting concerns are handled?
- Utilities: what helper functions exist?

## Data Flow
How does data move through the application? From API request → validation → controller → service → model → database → response.

## Error Handling
How are errors caught and returned to clients? Is there centralized error handling?

## Security Architecture
What security layers exist? How is authentication/authorization enforced at each layer?

RULES:
- Be specific to THIS project's actual code
- Reference actual file names, function names, patterns
- Write in clear, technical prose
- Use markdown sub-headers (##) for each section
- Total length: 400-700 words`),
    new HumanMessage(`Project: ${context.projectName}
Tech Stack: ${JSON.stringify(techStack)}

Full project context:

${richContext}

Generate the detailed architecture guide.`)
  ];

  const response = await invokeWithRetry(messages);
  const parsed = extractJsonArray(response);
  if (parsed && Array.isArray(parsed)) return parsed;

  // If response is prose (not JSON), return as-is (it's already structured with headers)
  if (response.includes('## ')) return [response];

  return response.split('\n')
    .filter(l => l.trim().startsWith('-') || l.trim().startsWith('*') || l.trim().startsWith('##'))
    .map(l => l.replace(/^[-*]\s*/, '').trim())
    .slice(0, 10);
}

/**
 * Run all LLM analyses in parallel
 */
async function runAllAnalyses(context, techStack) {
  const results = await Promise.allSettled([
    generateOverview(context, techStack),
    generateFeatures(context, techStack),
    generateUsage(context, techStack),
    generateImprovements(context, techStack),
    generateArchitecture(context, techStack),
  ]);

  const get = (idx, fallback) =>
    results[idx].status === 'fulfilled' ? results[idx].value : fallback;

  return {
    overview: get(0, ''),
    features: Array.isArray(get(1, [])) ? get(1, []) : [],
    usage: get(2, ''),
    improvements: Array.isArray(get(3, [])) ? get(3, []) : [],
    architecture: Array.isArray(get(4, [])) ? get(4, []) : [],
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
  getModel,
  invokeWithRetry,
  extractJsonArray,
  extractJsonObject,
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
