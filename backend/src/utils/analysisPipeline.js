/**
 * Analysis Pipeline
 * Deep code analysis for precise, project-specific README generation
 */

const fs = require('fs');
const {redactSecrets} = require('./secretRedaction');
const path = require('path');
const { detectTechStack } = require('./techStackDetector');
const { buildProjectContext } = require('./codeContextExtractor');
const { detectApiRoutes } = require('./apiRouteDetector');
const { detectEnvVariables } = require('./envDetector');
const { getFolderTree, isExcluded } = require('./repoProcessor');
const {
  enrichRoutes,
  runAllAnalyses,
  guessRoutePurpose,
} = require('./llmClient');

// ============================================================
// DEEP CODE ANALYSIS — reads actual files for precision
// ============================================================

function readFileContent(filePath, maxBytes = 20000) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    return redactSecrets(content).substring(0, maxBytes);
  } catch {
    return '';
  }
}

/**
 * Analyze controller files to understand what each does
 */
function analyzeControllers(projectPath, routeFiles) {
  const controllers = [];

  for (const file of routeFiles) {
    const fullPath = path.join(projectPath, file.path);
    const content = readFileContent(fullPath);
    if (!content) continue;

    const fileName = path.basename(file.path).replace(/\.(controller|route|router)\.(js|ts)$/, '');
    const funcs = [];

    // Find exported functions / handler names
    const funcMatches = content.match(/(?:module\.exports\.|exports\.|const\s+\w+\s*=\s*async\s*\(|(?:app|router)\.(get|post|put|delete|patch)\s*\()/g);
    if (funcMatches) funcs.push(...funcMatches.map(f => f.replace(/[=().]/g, '').trim()));

    // Find actual handler function names
    const handlerNames = content.match(/(?:const|function)\s+(\w+Handler|\w+Controller|\w+Service|\w+)/g);
    if (handlerNames) {
      const names = handlerNames.map(h => h.replace(/(?:const|function)\s+/, '')).filter(n =>
        !['index', 'module', 'exports', 'router', 'app', 'express', 'fs', 'path'].includes(n)
      );
      funcs.push(...names);
    }

    // Find HTTP methods and their paths
    const httpMethods = [];
    const routePattern = /(?:app|router)\.(get|post|put|delete|patch)\s*\(\s*['"`]([^'"`]+)['"`]/g;
    let match;
    while ((match = routePattern.exec(content)) !== null) {
      httpMethods.push({ method: match[1].toUpperCase(), path: match[2] });
    }

    // Find what it imports (understand dependencies)
    const imports = [];
    const importPattern = /require\s*\(\s*['"`]([^'"`]+)['"`]\s*\)|from\s+['"`]([^'"`]+)['"`]/g;
    while ((match = importPattern.exec(content)) !== null) {
      const imp = match[1] || match[2];
      if (imp && !imp.startsWith('.') && !imp.includes('node_modules')) {
        imports.push(imp);
      }
    }

    // Find status codes (understand response patterns)
    const statusCodes = [...new Set((content.match(/res\.status\((\d+)\)/g) || []).map(s => s.match(/\d+/)?.[0]))];

    controllers.push({
      name: fileName,
      functions: [...new Set(funcs)].slice(0, 10),
      httpMethods,
      imports: [...new Set(imports)].slice(0, 10),
      statusCodes,
      lines: content.split('\n').length,
    });
  }

  return controllers;
}

/**
 * Analyze model files to understand data structures
 */
function analyzeModels(projectPath, modelFiles) {
  const models = [];

  for (const file of modelFiles) {
    const fullPath = path.join(projectPath, file.path);
    const content = readFileContent(fullPath);
    if (!content) continue;

    const fileName = path.basename(file.path).replace(/\.(model|schema|entity)\.(js|ts)$/, '');

    // Find field definitions
    const fields = [];
    const fieldPattern = /(\w+)\s*:\s*\{[^}]*type\s*:\s*(\w+)/g;
    let match;
    while ((match = fieldPattern.exec(content)) !== null) {
      fields.push({ name: match[1], type: match[2] });
    }

    // Find mongoose schema type
    const isMongoose = /mongoose|Schema|model\s*\(/.test(content);
    const isSequelize = /sequelize|DataTypes|define\s*\(/.test(content);
    const isPrisma = /prisma|@prisma/.test(content);
    const isTypeORM = /typeorm|Entity|Column/.test(content);

    // Find validation rules
    const hasValidation = /required|validate| minlength| maxlength|min\s*:|max\s*:/.test(content);

    // Find methods defined on schema
    const methods = [];
    const methodPattern = /(\w+)\s*\([^)]*\)\s*\{/g;
    while ((match = methodPattern.exec(content)) !== null) {
      const m = match[1];
      if (m && !['function', 'if', 'for', 'while', 'switch', 'catch', 'try', 'return'].includes(m)) {
        methods.push(m);
      }
    }

    models.push({
      name: fileName,
      fields,
      orm: isMongoose ? 'Mongoose' : isSequelize ? 'Sequelize' : isPrisma ? 'Prisma' : isTypeORM ? 'TypeORM' : 'Unknown',
      hasValidation,
      methods: [...new Set(methods)].slice(0, 10),
      lines: content.split('\n').length,
    });
  }

  return models;
}

/**
 * Analyze service files to understand business logic
 */
function analyzeServices(projectPath) {
  const services = [];
  const srcDir = path.join(projectPath, 'src');
  const servicesDir = path.join(srcDir, 'services');

  if (!fs.existsSync(servicesDir)) return services;

  try {
    const files = fs.readdirSync(servicesDir).filter(f =>
      f.endsWith('.js') || f.endsWith('.ts')
    );

    for (const file of files) {
      const content = readFileContent(path.join(servicesDir, file));
      if (!content) continue;

      const funcs = [];
      const funcPattern = /(?:const|async\s+function)\s+(\w+)/g;
      let match;
      while ((match = funcPattern.exec(content)) !== null) {
        const name = match[1];
        if (name && !['index', 'module', 'exports'].includes(name)) {
          funcs.push(name);
        }
      }

      services.push({
        name: file.replace(/\.(js|ts)$/, ''),
        functions: [...new Set(funcs)].slice(0, 15),
        lines: content.split('\n').length,
      });
    }
  } catch {}

  return services;
}

/**
 * Analyze config files for project setup details
 */
function analyzeConfig(projectPath, configFiles) {
  const details = {};

  // Parse package.json
  const pkgContent = configFiles['package.json'];
  if (pkgContent) {
    try {
      const pkg = JSON.parse(pkgContent);
      details.name = pkg.name;
      details.description = pkg.description;
      details.scripts = pkg.scripts || {};
      details.dependencies = Object.keys(pkg.dependencies || {});
      details.devDependencies = Object.keys(pkg.devDependencies || {});
      details.nodeVersion = pkg.engines?.node || null;
      details.main = pkg.main || null;
    } catch {}
  }

  // Check for README
  details.hasReadme = !!configFiles['README.md'];
  details.readmeContent = (configFiles['README.md'] || '').substring(0, 5000);

  // Check for env example
  details.hasEnvExample = !!configFiles['.env.example'];
  details.envExampleContent = (configFiles['.env.example'] || '').substring(0, 3000);

  // Check for Docker
  details.hasDockerfile = !!configFiles['Dockerfile'];
  details.hasDockerCompose = !!(configFiles['docker-compose.yml'] || configFiles['docker-compose.yaml']);

  // Check for CI/CD
  details.hasGitHubActions = !!configFiles['.github/workflows'];
  details.hasTravis = !!configFiles['.travis.yml'];

  // Check for tests
  const testFiles = [];
  function findTestFiles(dir) {
    try {
      const items = fs.readdirSync(dir);
      for (const item of items) {
        if (isExcluded(item)) continue;
        const itemPath = path.join(dir, item);
        try {
          const stat = fs.statSync(itemPath);
          if (stat.isDirectory()) findTestFiles(itemPath);
          else if (/\.(test|spec)\.(js|ts)$/.test(item)) testFiles.push(item);
        } catch {}
      }
    } catch {}
  }
  findTestFiles(path.join(projectPath, 'tests'));
  findTestFiles(path.join(projectPath, 'test'));
  details.testFiles = testFiles;

  return details;
}

/**
 * Generate precise overview from deep analysis — detailed multi-paragraph
 */
function generatePreciseOverview(name, techStack, controllers, models, services, config, context, apiRoutes, envVariables) {
  const paragraphs = [];

  // --- Paragraph 1: Core purpose ---
  if (config.description) {
    paragraphs.push(`${config.description}.`);
  } else if (config.hasReadme && config.readmeContent.length > 50) {
    const readmeParagraph = config.readmeContent
      .split('\n\n')
      .find(p => p.length > 30 && !p.startsWith('#') && !p.startsWith('!') && !p.startsWith('['));
    if (readmeParagraph) {
      paragraphs.push(readmeParagraph.replace(/\n/g, ' ').trim());
    }
  }

  if (paragraphs.length === 0) {
    const techDesc = techStack.backend.length > 0
      ? techStack.backend.join('/')
      : techStack.frontend.length > 0
        ? techStack.frontend.join('/')
        : 'software';

    const modelResources = models
      .filter(m => !['index', 'plugin'].includes(m.name.toLowerCase()))
      .map(m => m.name);

    if (modelResources.length > 0) {
      paragraphs.push(`${name} is a ${techDesc} application that manages ${modelResources.join(', ')} resources. It provides a RESTful API for creating, reading, updating, and deleting data, with built-in authentication and authorization to protect sensitive operations.`);
    } else if (apiRoutes.length > 0) {
      paragraphs.push(`${name} is a ${techDesc} application providing ${apiRoutes.length} API endpoints for data management and business operations.`);
    } else {
      paragraphs.push(`${name} is a ${techDesc} application.`);
    }
  }

  // --- Paragraph 2: Key capabilities ---
  const capabilities = [];
  if (controllers.some(c => /auth|login|register/i.test(c.name))) {
    capabilities.push('user authentication with JWT tokens');
  }
  if (models.length > 0) {
    const resourceNames = models.filter(m => !['index', 'plugin'].includes(m.name.toLowerCase())).map(m => m.name);
    if (resourceNames.length > 0) capabilities.push(`${resourceNames.length} data models (${resourceNames.join(', ')})`);
  }
  if (apiRoutes.length > 0) capabilities.push(`${apiRoutes.length} API endpoints`);
  if (techStack.auth.length > 0) capabilities.push(`${techStack.auth.join(' and ')} authentication`);

  if (capabilities.length > 0) {
    paragraphs.push(`Key capabilities include ${capabilities.join(', ')}.`);
  }

  // --- Paragraph 3: Architecture ---
  if (controllers.length > 0) {
    const controllerNames = controllers.map(c => c.name);
    const totalFunctions = controllers.reduce((sum, c) => sum + c.functions.length, 0);
    paragraphs.push(`The application is organized into ${controllers.length} route handlers (${controllerNames.join(', ')}) with ${totalFunctions} functions handling business logic. ${services.length > 0 ? `Service modules encapsulate domain logic, keeping route handlers thin and focused on HTTP concerns.` : `Each route handler manages validation, authorization, and response formatting.`}`);
  }

  // --- Paragraph 4: Data model ---
  const modelDetails = models
    .filter(m => !['index', 'plugin'].includes(m.name.toLowerCase()));
  if (modelDetails.length > 0) {
    const modelDescriptions = modelDetails.map(m => {
      const fieldNames = m.fields.map(f => f.name);
      if (fieldNames.length > 0) {
        return `${m.name} (${fieldNames.join(', ')})`;
      }
      return m.name;
    });
    paragraphs.push(`The data layer consists of ${modelDetails.length} ${modelDetails[0]?.orm || 'ORM'} models: ${modelDescriptions.join('; ')}. ${modelDetails.some(m => m.hasValidation) ? 'Schema validation enforces data integrity at the database level.' : ''}`);
  }

  // --- Paragraph 5: Authentication & Security ---
  const securityFeatures = [];
  if (techStack.auth.includes('JWT')) securityFeatures.push('JWT-based authentication');
  if (techStack.auth.includes('Passport.js')) securityFeatures.push('Passport.js strategy-based authentication');
  if (techStack.other.some(t => t.includes('Helmet'))) securityFeatures.push('HTTP security headers via Helmet');
  if (techStack.other.some(t => t.includes('CORS'))) securityFeatures.push('CORS policy');
  if (techStack.other.some(t => t.includes('bcrypt'))) securityFeatures.push('bcrypt password hashing');
  if (securityFeatures.length > 0) {
    paragraphs.push(`Security is handled through ${securityFeatures.join(', ')}. ${models.some(m => m.fields.some(f => /password|secret/i.test(f.name))) ? 'Passwords are securely hashed before storage, and sensitive fields are excluded from API responses.' : ''}`);
  }

  // --- Paragraph 6: Data flow ---
  if (apiRoutes.length > 0) {
    const methodGroups = {};
    for (const r of apiRoutes) {
      const m = r.method?.toUpperCase();
      if (!methodGroups[m]) methodGroups[m] = 0;
      methodGroups[m]++;
    }
    const methods = Object.entries(methodGroups).map(([m, c]) => `${c} ${m}`).join(', ');
    paragraphs.push(`The API exposes ${apiRoutes.length} endpoints (${methods}) with middleware handling authentication, request validation, and error responses. Protected routes require a valid JWT token in the Authorization header.`);
  }

  return paragraphs.join('\n\n');
}

/**
 * Generate precise features from deep analysis — returns {title, description} objects
 */
function generatePreciseFeatures(controllers, models, services, techStack, apiRoutes, config, context) {
  const features = [];

  // Features from controllers
  for (const ctrl of controllers) {
    const funcs = ctrl.functions.filter(f =>
      !['index', 'module', 'exports', 'router', 'app'].includes(f)
    );

    // Auth-related — check both function names AND route endpoints
    const routeEndpoints = ctrl.httpMethods.map(m => m.path).join(' ');
    if (/auth|login|register|user/i.test(ctrl.name) || /auth|login|register/i.test(routeEndpoints)) {
      if (funcs.some(f => /login|signin/i.test(f)) || /\/login/.test(routeEndpoints)) features.push({ title: 'User Login', description: `Authenticate users via ${ctrl.name} with credential verification and JWT token generation.` });
      if (funcs.some(f => /register|signup|create/i.test(f)) || /\/register|\/signup/.test(routeEndpoints)) features.push({ title: 'User Registration', description: `Register new accounts through ${ctrl.name} with input validation and secure password hashing.` });
      if (funcs.some(f => /logout/i.test(f)) || /\/logout/.test(routeEndpoints)) features.push({ title: 'Session Management', description: `Terminate user sessions via logout with token invalidation.` });
      if (funcs.some(f => /forgot|reset|password/i.test(f)) || /\/forgot-password|\/reset-password/.test(routeEndpoints)) features.push({ title: 'Password Reset', description: `Password reset flow with email verification tokens for secure account recovery.` });
      if (funcs.some(f => /refresh|token/i.test(f)) || /\/refresh-token/.test(routeEndpoints)) features.push({ title: 'Token Refresh', description: `Refresh authentication tokens for session persistence without re-login.` });
      if (funcs.some(f => /verify|email/i.test(f)) || /\/verify-email/.test(routeEndpoints)) features.push({ title: 'Email Verification', description: `Verify user email addresses for account activation and security.` });
    }

    // CRUD operations
    const postCount = ctrl.httpMethods.filter(m => m.method === 'POST').length;
    const putCount = ctrl.httpMethods.filter(m => m.method === 'PUT' || m.method === 'PATCH').length;
    const delCount = ctrl.httpMethods.filter(m => m.method === 'DELETE').length;
    if (postCount > 0) features.push({ title: `${ctrl.name} — Create`, description: `${postCount} POST endpoint(s) in ${ctrl.name} for creating new resources.` });
    if (delCount > 0) features.push({ title: `${ctrl.name} — Delete`, description: `DELETE endpoints in ${ctrl.name} for removing resources by ID.` });
    if (putCount > 0) features.push({ title: `${ctrl.name} — Update`, description: `${putCount} PUT/PATCH endpoint(s) in ${ctrl.name} for updating existing resources.` });
  }

  // Features from models
  for (const model of models) {
    if (['index', 'plugin'].includes(model.name.toLowerCase())) continue;

    const fieldNames = model.fields.map(f => f.name).join(', ');
    const extras = [];
    if (model.hasValidation) extras.push('schema validation');
    if (model.fields.some(f => /password|secret|token/i.test(f.name))) extras.push('secure field handling');
    if (model.fields.some(f => /timestamp|created|updated/i.test(f.name))) extras.push('automatic timestamps');

    const desc = model.fields.length > 0
      ? `${model.name} model (${model.fields.length} fields: ${fieldNames})${extras.length > 0 ? ' with ' + extras.join(' and ') : ''}.`
      : `${model.name} model using ${model.orm}.`;

    features.push({ title: `Data Model: ${model.name}`, description: desc });
  }

  // Features from services
  for (const svc of services) {
    if (svc.functions.length > 0) {
      features.push({
        title: `${svc.name} Service Layer`,
        description: `Encapsulates ${svc.functions.length} business logic operations (${svc.functions.slice(0, 4).join(', ')}${svc.functions.length > 4 ? '...' : ''}).`
      });
    }
  }

  // Features from tech stack — with specific library names
  if (techStack.auth.includes('JWT')) features.push({ title: 'JWT Authentication', description: 'Stateless authentication using JSON Web Tokens with access and refresh token support, enabling secure API access without server-side sessions.' });
  if (techStack.auth.includes('Passport.js')) features.push({ title: 'Passport.js Strategies', description: 'Pluggable authentication via Passport.js with support for multiple strategies (local, OAuth, social login).' });
  if (techStack.database.some(d => d.includes('MongoDB'))) features.push({ title: 'MongoDB Database', description: 'MongoDB with Mongoose ODM providing schema-based data modeling, built-in validation, type casting, and query building.' });
  if (techStack.database.some(d => d.includes('PostgreSQL'))) features.push({ title: 'PostgreSQL Database', description: 'PostgreSQL relational database with support for complex queries, transactions, and data integrity constraints.' });
  if (techStack.other.some(t => t.includes('Docker'))) features.push({ title: 'Docker Support', description: 'Dockerfile and docker-compose configuration for consistent development, staging, and production environments.' });
  if (techStack.other.some(t => t.includes('Helmet'))) features.push({ title: 'Security Headers', description: 'Helmet middleware automatically sets secure HTTP headers (X-Content-Type-Options, X-Frame-Options, Strict-Transport-Security) to protect against common vulnerabilities.' });
  if (techStack.other.some(t => t.includes('CORS'))) features.push({ title: 'CORS Configuration', description: 'Cross-Origin Resource Sharing policy configured to allow controlled access from specified frontend origins.' });
  if (techStack.other.some(t => t.includes('Morgan'))) features.push({ title: 'HTTP Request Logging', description: 'Morgan middleware logs all incoming HTTP requests with method, URL, status code, and response time for monitoring and debugging.' });
  if (techStack.other.some(t => t.includes('Winston'))) features.push({ title: 'Structured Logging', description: 'Winston logger with configurable transports (console, file, external services) for application-level logging.' });
  if (techStack.other.some(t => t.includes('express-validator'))) features.push({ title: 'Input Validation', description: 'express-validator middleware validates and sanitizes request bodies, query parameters, and URL parameters before they reach route handlers.' });
  if (techStack.other.some(t => t.includes('bcrypt'))) features.push({ title: 'Password Hashing', description: 'bcrypt with configurable salt rounds hashes passwords before storage, ensuring plaintext passwords are never persisted.' });
  if (techStack.other.some(t => t.includes('dotenv'))) features.push({ title: 'Environment Configuration', description: 'dotenv loads environment variables from .env files, keeping secrets and configuration separate from code.' });
  if (techStack.other.some(t => t.includes('Rate') || t.includes('rate'))) features.push({ title: 'Rate Limiting', description: 'API rate limiting with configurable windows and max requests per window to prevent abuse and ensure fair usage.' });
  if (config.hasDockerCompose) features.push({ title: 'Multi-Service Orchestration', description: 'Docker Compose configuration for running the application stack (API, database, cache) together.' });
  if (config.hasTravis || config.hasGitHubActions) features.push({ title: 'CI/CD Pipeline', description: 'Continuous integration and deployment via GitHub Actions or Travis CI for automated testing and releases.' });
  if (config.testFiles.length > 0) features.push({ title: 'Test Coverage', description: `${config.testFiles.length} test file(s) providing unit and integration test coverage for core business logic and API endpoints.` });

  if (features.length === 0) features.push({ title: 'Modular Architecture', description: 'Well-structured codebase with organized directory layout.' });
  return features.slice(0, 25);
}

/**
 * Generate precise architecture from deep analysis — detailed description
 */
function generatePreciseArchitecture(controllers, models, services, techStack, context, apiRoutes) {
  const points = [];

  // Determine architecture pattern
  if (services.length > 0 && controllers.length > 0) {
    points.push(`**Service-Layer Architecture:** The application follows a service-layer pattern with ${controllers.length} route handlers delegating to ${services.length} service modules. Route handlers manage HTTP concerns (request parsing, validation, response formatting) while services encapsulate business logic and database operations.`);
  } else if (controllers.length > 0) {
    points.push(`**Route-Handler Architecture:** The application organizes its ${controllers.length} API route modules (${controllers.map(c => c.name).join(', ')}) as the primary code organization pattern, with each handler managing its own validation, authorization, and database interactions.`);
  }

  // Middleware pipeline
  const middlewareFiles = [...context.routeFiles, ...context.sourceFiles]
    .filter(f => /middleware/i.test(f.path));
  if (middlewareFiles.length > 0) {
    const names = middlewareFiles.map(f => path.basename(f.path));
    points.push(`**Middleware Pipeline:** Requests pass through a security and utility middleware chain before reaching route handlers. This includes ${names.join(', ')} handling authentication (JWT verification), request logging (Morgan), security headers (Helmet), and CORS policy enforcement.`);
  }

  // Data layer
  if (models.length > 0) {
    const orm = models[0]?.orm || 'ORM';
    const modelNames = models.filter(m => !['index', 'plugin'].includes(m.name.toLowerCase())).map(m => m.name);
    points.push(`**Data Layer:** The database layer uses ${orm} with ${models.length} schema definitions (${modelNames.join(', ')}). Each model defines field types, validation rules, indexes, and relationships. Models handle data integrity through schema-level constraints and middleware hooks (e.g., password hashing on save).`);
  }

  // Validation
  const validFiles = context.sourceFiles.filter(f => /valid/i.test(f.path));
  if (validFiles.length > 0) {
    const names = validFiles.map(f => path.basename(f.path));
    points.push(`**Request Validation:** Incoming requests are validated at the route level using ${names.join(', ')}. Validation checks run before route handlers, rejecting malformed requests with descriptive error messages before they reach business logic.`);
  }

  // Configuration
  const configFiles = Object.keys(context.configFiles).filter(k =>
    /config|settings|\.env/i.test(k)
  );
  if (configFiles.length > 0) {
    points.push(`**Configuration Management:** Environment-specific settings are loaded from ${configFiles.length} configuration file(s) via dotenv, keeping secrets and deployment-specific values separate from the codebase.`);
  }

  // Error handling
  points.push(`**Error Handling:** A centralized Express error handler catches errors from route handlers and middleware, returning consistent JSON error responses with appropriate HTTP status codes. Errors are logged for debugging while generic messages are sent to clients to avoid information leakage.`);

  // Response flow
  if (apiRoutes && apiRoutes.length > 0) {
    points.push(`**Request Lifecycle:** Client → CORS check → Security headers → Request logging → JSON parsing → Route matching → Auth middleware (if protected) → Validation → Controller logic → Database query → JSON response.`);
  }

  if (points.length === 0) {
    points.push(`Organized ${techStack.backend.join('/') || 'codebase'} with ${context.totalFiles} files in a modular structure.`);
  }

  return points;
}

// ============================================================
// MAIN PIPELINE
// ============================================================

async function runAnalysis(projectPath, options = {}) {
  const startTime = Date.now();
  const onProgress = typeof options.onProgress === 'function'
    ? options.onProgress
    : () => {};
  const progress = (message, percent) => onProgress(message, percent);

  // --- Deterministic analysis ---
  progress('Detecting tech stack...', 10);
  const techStack = detectTechStack(projectPath);
  progress('Building project context...', 15);
  const context = buildProjectContext(projectPath);
  progress('Scanning API routes...', 20);
  let apiRoutes = detectApiRoutes(projectPath);
  progress('Detecting environment variables...', 25);
  const envVariables = detectEnvVariables(projectPath);
  progress('Mapping folder structure...', 28);
  const folderTree = getFolderTree(projectPath);

  // --- Deep code analysis ---
  progress('Analyzing controllers...', 35);
  const controllers = analyzeControllers(projectPath, context.routeFiles);
  progress('Analyzing data models...', 40);
  const models = analyzeModels(projectPath, context.modelFiles);
  progress('Analyzing service modules...', 45);
  const services = analyzeServices(projectPath);
  progress('Parsing project configuration...', 50);
  const config = analyzeConfig(projectPath, context.configFiles);

  const name = context.projectName.replace(/[-_]/g, ' ');

  // --- Generate deterministic content ---
  const fbOverview = generatePreciseOverview(name, techStack, controllers, models, services, config, context, apiRoutes, envVariables);
  const fbFeatures = generatePreciseFeatures(controllers, models, services, techStack, apiRoutes, config, context);
  const fbArchitecture = generatePreciseArchitecture(controllers, models, services, techStack, context, apiRoutes);

  const fbUsage = (() => {
    const scripts = config.scripts || {};
    const dev = scripts['dev'] ? 'npm run dev' :
                scripts['start'] ? 'npm start' : 'npm run dev';
    const build = scripts['build'] ? 'npm run build' : null;
    const test = scripts['test'] ? 'npm test' : null;
    const lint = scripts['lint'] ? 'npm run lint' : null;

    let pkgMgr = 'npm';
    if (context.configFiles['yarn.lock']) pkgMgr = 'yarn';
    else if (context.configFiles['pnpm-lock.yaml']) pkgMgr = 'pnpm';

    const install = pkgMgr === 'yarn' ? 'yarn' : pkgMgr === 'pnpm' ? 'pnpm install' : 'npm install';
    const cloneName = name.replace(/\s+/g, '-').toLowerCase();

    const lines = ['```bash', `git clone <repository-url>`, `cd ${cloneName}`, install, dev, '```'];
    if (build) lines.push(`\n**Build for production:**\n\n\`\`\`bash\n${build}\n\`\`\``);
    if (test) lines.push(`\n**Run tests:**\n\n\`\`\`bash\n${test}\n\`\`\``);
    if (lint) lines.push(`\n**Lint code:**\n\n\`\`\`bash\n${lint}\n\`\`\``);
    return lines.join('\n');
  })();

  const fbImprovements = (() => {
    const imp = [];
    const hasValidation = context.sourceFiles.some(f => /valid/i.test(f.path));
    const hasTest = config.testFiles.length > 0;
    const hasAuth = apiRoutes.some(r => /auth|login|register|user/i.test(r.endpoint));
    const hasLogging = context.sourceFiles.some(f => /morgan|winston|logger/i.test(f.path));

    if (!hasValidation && apiRoutes.length > 0) imp.push({ area: 'Security', description: 'Add input validation middleware (e.g., express-validator, Joi) for all API endpoints to prevent injection attacks and malformed data.' });
    if (!hasAuth && apiRoutes.length > 0) imp.push({ area: 'Security', description: 'Implement authentication and authorization middleware to protect sensitive routes and enforce access control.' });
    if (!hasTest && context.totalFiles > 5) imp.push({ area: 'Testing', description: 'Add unit and integration test coverage using Jest or Mocha for core business logic and API endpoints.' });
    if (techStack.other.some(t => t.includes('TypeScript'))) {
      imp.push({ area: 'Architecture', description: 'Enable strict TypeScript compiler options (strictNullChecks, noImplicitAny) for better type safety and code quality.' });
    } else if (context.totalFiles > 10) {
      imp.push({ area: 'Architecture', description: 'Consider migrating to TypeScript for static type checking, better IDE support, and improved maintainability.' });
    }
    if (techStack.other.some(t => t.includes('Docker'))) {
      imp.push({ area: 'Deployment', description: 'Optimize Docker image with multi-stage builds and .dockerignore to reduce final image size and attack surface.' });
    }
    if (!config.hasTravis && !config.hasGitHubActions) {
      imp.push({ area: 'DevOps', description: 'Set up CI/CD pipeline with GitHub Actions for automated testing, linting, and deployment on push.' });
    }
    if (apiRoutes.length > 3) imp.push({ area: 'Security', description: 'Add API rate limiting with express-rate-limit to prevent abuse and ensure fair resource usage.' });
    if (!hasLogging) imp.push({ area: 'Monitoring', description: 'Add structured logging with Winston or Pino including request IDs for better debugging and observability.' });
    imp.push({ area: 'Documentation', description: 'Add JSDoc comments to all exported functions and generate API documentation from code annotations.' });
    return imp.slice(0, 10);
  })();

  // --- LLM analysis (parallel, with fallbacks) ---
  let llmResults = { overview: '', features: [], usage: '', improvements: [], architecture: [] };

  if (!options.skipLlm) {
    try {
      progress('Generating README with AI...', 55);
      llmResults = await runAllAnalyses(context, techStack);
      progress('Polishing content...', 85);
    } catch (error) {
      console.error('LLM analysis failed:', error.message);
    }
  }

  apiRoutes = apiRoutes.map(r => ({ ...r, purpose: guessRoutePurpose(r.endpoint) }));

  // Condensed file contents for file-level chat
  const fileContext = {};
  const allFiles = [
    ...Object.entries(context.configFiles).map(([p, c]) => ({ p, c })),
    ...context.routeFiles.map(f => ({ p: f.path, c: f.content })),
    ...context.modelFiles.map(f => ({ p: f.path, c: f.content })),
    ...context.sourceFiles.map(f => ({ p: f.path, c: f.content })),
  ];
  for (const f of allFiles.slice(0, 15)) {
    fileContext[f.p] = (f.c || '').substring(0, 1500);
  }

  const elapsed = Date.now() - startTime;
  console.log(`Analysis completed in ${elapsed}ms`);
  progress('Analysis complete', 90);

  return {
    projectName: context.projectName,
    overview: llmResults.overview || fbOverview,
    features: (Array.isArray(llmResults.features) && llmResults.features.length > 0) ? llmResults.features : fbFeatures,
    usage: llmResults.usage || fbUsage,
    improvements: (Array.isArray(llmResults.improvements) && llmResults.improvements.length > 0) ? llmResults.improvements : fbImprovements,
    architecture: (Array.isArray(llmResults.architecture) && llmResults.architecture.length > 0) ? llmResults.architecture : fbArchitecture,
    techStack,
    apiRoutes,
    envVariables,
    folderTree,
    fileContext,
    stats: {
      totalFiles: context.totalFiles,
      totalSize: context.totalSize,
      configFiles: Object.keys(context.configFiles).length,
      sourceFiles: context.sourceFiles.length,
      routeFiles: context.routeFiles.length,
      modelFiles: context.modelFiles.length,
      analysisTimeMs: elapsed,
    },
  };
}

module.exports = { runAnalysis };
