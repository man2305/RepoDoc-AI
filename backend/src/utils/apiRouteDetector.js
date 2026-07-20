/**
 * API Route Detection
 * Deterministic parsing of route files to list Method/Endpoint/Purpose
 */

const fs = require('fs');
const path = require('path');

/**
 * @typedef {Object} ApiRoute
 * @property {string} method - HTTP method (GET, POST, PUT, DELETE, PATCH)
 * @property {string} endpoint - Route path
 * @property {string} purpose - Description of what the endpoint does
 * @property {string} file - Source file where route is defined
 */

/**
 * Express.js route pattern: router.METHOD('path', ...) or app.METHOD('path', ...)
 */
const EXPRESS_ROUTE_REGEX = /(?:router|app|server)\s*\.\s*(get|post|put|delete|patch|options|head|all)\s*\(\s*['"`]([^'"`]+)['"`]/gi;

/**
 * Express mount pattern: app.use('/prefix', router)
 */
const EXPRESS_MOUNT_REGEX = /app\s*\.\s*use\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*(\w+)/g;

/**
 * Flask/FastAPI route pattern: @app.route('path', methods=['METHOD'])
 */
const FLASK_ROUTE_REGEX = /@\w+\s*\.\s*route\s*\(\s*['"`]([^'"`]+)['"`](?:.*?methods\s*=\s*\[([^\]]+)\])?/gi;

/**
 * FastAPI decorator pattern: @app.get('path'), @app.post('path'), etc.
 */
const FASTAPI_DECORATOR_REGEX = /@\w+\s*\.\s*(get|post|put|delete|patch)\s*\(\s*['"`]([^'"`]+)['"`]/gi;

/**
 * Django URL pattern: path('route', view, name='name')
 */
const DJANGO_URL_REGEX = /path\s*\(\s*['"`]([^'"`]+)['"`]/gi;

/**
 * Spring Boot annotation pattern: @GetMapping, @PostMapping, etc.
 */
const SPRING_MAPPING_REGEX = /@(Get|Post|Put|Delete|Patch)Mapping\s*\(\s*(?:value\s*=\s*)?['"`]([^'"`]+)['"`]/gi;

/**
 * Spring Boot @RequestMapping pattern
 */
const SPRING_REQUEST_MAPPING_REGEX = /@RequestMapping\s*\(\s*(?:value\s*=\s*)?['"`]([^'"`]+)['"`]/gi;

/**
 * Go HTTP handler pattern: r.HandleFunc('/path', handler).Methods('METHOD')
 */
const GO_ROUTE_REGEX = /(?:HandleFunc|Handle|Get|Post|Put|Delete|Patch)\s*\(\s*['"`]([^'"`]+)['"`]/gi;

/**
 * Reads a file and returns its content
 * @param {string} filePath - Path to the file
 * @returns {string|null} File content or null
 */
function readFileContent(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size > 200 * 1024) return null; // Skip files > 200KB
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return null;
  }
}

/**
 * Detects Express.js routes in a file
 * @param {string} content - File content
 * @param {string} filePath - Relative file path
 * @returns {ApiRoute[]} Detected routes
 */
function detectExpressRoutes(content, filePath) {
  const routes = [];
  let match;
  
  EXPRESS_ROUTE_REGEX.lastIndex = 0;
  while ((match = EXPRESS_ROUTE_REGEX.exec(content)) !== null) {
    const method = match[1].toUpperCase();
    const endpoint = match[2];
    
    // Skip health check and static routes
    if (endpoint === '/' || endpoint === '/*') continue;
    
    routes.push({
      method,
      endpoint,
      purpose: '',
      file: filePath
    });
  }
  
  return routes;
}

/**
 * Detects Flask/FastAPI routes in a file
 * @param {string} content - File content
 * @param {string} filePath - Relative file path
 * @returns {ApiRoute[]} Detected routes
 */
function detectFlaskRoutes(content, filePath) {
  const routes = [];
  let match;
  
  // Check for Flask-style @app.route
  FLASK_ROUTE_REGEX.lastIndex = 0;
  while ((match = FLASK_ROUTE_REGEX.exec(content)) !== null) {
    const endpoint = match[1];
    const methodsStr = match[2];
    
    let methods = ['GET'];
    if (methodsStr) {
      methods = methodsStr.replace(/['"]/g, '').split(',').map(m => m.trim().toUpperCase());
    }
    
    for (const method of methods) {
      routes.push({
        method,
        endpoint,
        purpose: '',
        file: filePath
      });
    }
  }
  
  // Check for FastAPI-style @app.get, @app.post, etc.
  FASTAPI_DECORATOR_REGEX.lastIndex = 0;
  while ((match = FASTAPI_DECORATOR_REGEX.exec(content)) !== null) {
    const method = match[1].toUpperCase();
    const endpoint = match[2];
    
    routes.push({
      method,
      endpoint,
      purpose: '',
      file: filePath
    });
  }
  
  return routes;
}

/**
 * Detects Django URL patterns in a file
 * @param {string} content - File content
 * @param {string} filePath - Relative file path
 * @returns {ApiRoute[]} Detected routes
 */
function detectDjangoRoutes(content, filePath) {
  const routes = [];
  let match;
  
  DJANGO_URL_REGEX.lastIndex = 0;
  while ((match = DJANGO_URL_REGEX.exec(content)) !== null) {
    const endpoint = match[1];
    
    routes.push({
      method: 'ALL',
      endpoint: '/' + endpoint,
      purpose: '',
      file: filePath
    });
  }
  
  return routes;
}

/**
 * Detects Spring Boot routes in a file
 * @param {string} content - File content
 * @param {string} filePath - Relative file path
 * @returns {ApiRoute[]} Detected routes
 */
function detectSpringRoutes(content, filePath) {
  const routes = [];
  let match;
  
  SPRING_MAPPING_REGEX.lastIndex = 0;
  while ((match = SPRING_MAPPING_REGEX.exec(content)) !== null) {
    const method = match[1].toUpperCase();
    const endpoint = match[2];
    
    routes.push({
      method,
      endpoint,
      purpose: '',
      file: filePath
    });
  }
  
  SPRING_REQUEST_MAPPING_REGEX.lastIndex = 0;
  while ((match = SPRING_REQUEST_MAPPING_REGEX.exec(content)) !== null) {
    const endpoint = match[1];
    
    routes.push({
      method: 'ALL',
      endpoint,
      purpose: '',
      file: filePath
    });
  }
  
  return routes;
}

/**
 * Detects Go HTTP routes in a file
 * @param {string} content - File content
 * @param {string} filePath - Relative file path
 * @returns {ApiRoute[]} Detected routes
 */
function detectGoRoutes(content, filePath) {
  const routes = [];
  let match;
  
  GO_ROUTE_REGEX.lastIndex = 0;
  while ((match = GO_ROUTE_REGEX.exec(content)) !== null) {
    const endpoint = match[1];
    
    routes.push({
      method: 'ALL',
      endpoint,
      purpose: '',
      file: filePath
    });
  }
  
  return routes;
}

/**
 * Detects Express mount prefixes from main server/app file
 * e.g., app.use('/api/auth', authRoutes) → { authRoutes: '/api/auth' }
 * @param {string} projectPath - Path to project root
 * @returns {Object} Mapping from router variable name to mount prefix
 */
function detectMountPrefixes(projectPath) {
  const prefixes = {};

  // Common server file locations
  const serverFiles = [
    'src/server.js', 'src/app.js', 'src/index.js',
    'server.js', 'app.js', 'index.js',
    'src/main.js', 'src/main.ts',
  ];

  for (const file of serverFiles) {
    const fullPath = path.join(projectPath, file);
    const content = readFileContent(fullPath);
    if (!content) continue;

    let match;
    EXPRESS_MOUNT_REGEX.lastIndex = 0;
    while ((match = EXPRESS_MOUNT_REGEX.exec(content)) !== null) {
      const prefix = match[1];
      const varName = match[2];
      // Skip non-route imports (express, cors, helmet, etc.)
      if (['express', 'cors', 'helmet', 'morgan', 'bodyParser', 'json', 'urlencoded'].includes(varName)) continue;
      prefixes[varName] = prefix;
    }
  }

  return prefixes;
}

/**
 * Detects API routes from route/controller files
 * @param {string} projectPath - Path to project root
 * @returns {ApiRoute[]} Array of detected API routes
 */
function detectApiRoutes(projectPath) {
  const allRoutes = [];
  const seenRoutes = new Set();

  // Detect mount prefixes from server file
  const mountPrefixes = detectMountPrefixes(projectPath);
  
  const routePatterns = [
    '**/routes/**',
    '**/controllers/**',
    '**/api/**',
    '**/routers/**',
    '**/views/**',
    '**/handlers/**',
    '**/endpoints/**'
  ];
  
  const sourceExtensions = ['.js', '.jsx', '.ts', '.tsx', '.py', '.java', '.go', '.rb'];
  
  /**
   * Walks a directory to find route files
   * @param {string} dir - Current directory
   */
  function walkDir(dir) {
    try {
      const items = fs.readdirSync(dir);
      
      for (const item of items) {
        if (['node_modules', '.git', 'dist', 'build', 'coverage', '__pycache__', 'venv'].includes(item)) {
          continue;
        }
        
        const itemPath = path.join(dir, item);
        
        try {
          const stat = fs.statSync(itemPath);
          
          if (stat.isDirectory()) {
            walkDir(itemPath);
          } else if (stat.isFile()) {
            const ext = path.extname(item).toLowerCase();
            if (!sourceExtensions.includes(ext)) continue;
            
            const relativePath = path.relative(projectPath, itemPath).replace(/\\/g, '/');
            const content = readFileContent(itemPath);
            if (!content) continue;
            
            let routes = [];
            
            // Detect routes based on file type
            if (ext === '.js' || ext === '.ts' || ext === '.jsx' || ext === '.tsx') {
              routes = detectExpressRoutes(content, relativePath);
            } else if (ext === '.py') {
              routes = detectFlaskRoutes(content, relativePath);
            } else if (ext === '.java') {
              routes = detectSpringRoutes(content, relativePath);
            } else if (ext === '.go') {
              routes = detectGoRoutes(content, relativePath);
            }
            
            // Deduplicate routes and prepend mount prefix
            for (const route of routes) {
              // Find matching mount prefix from server file
              const fileName = path.basename(relativePath, path.extname(relativePath));
              // Try multiple suffix combinations: auth, authRoutes, authRouter, postRoutes, postsRoutes
              const mountPrefix = mountPrefixes[fileName]
                || mountPrefixes[fileName + 'Routes']
                || mountPrefixes[fileName + 'Router']
                || mountPrefixes[fileName.slice(0, -1) + 'Routes']  // posts → postRoutes
                || mountPrefixes[fileName.slice(0, -1) + 'Router']
                || Object.entries(mountPrefixes).find(([k]) => k.toLowerCase() === fileName.toLowerCase())?.[1]
                || Object.entries(mountPrefixes).find(([k]) => k.toLowerCase().startsWith(fileName.toLowerCase()))?.[1]
                || '';
              const fullEndpoint = mountPrefix + route.endpoint;

              const key = `${route.method}:${fullEndpoint}`;
              if (!seenRoutes.has(key)) {
                seenRoutes.add(key);
                allRoutes.push({ ...route, endpoint: fullEndpoint });
              }
            }
          }
        } catch {
          // Skip inaccessible files
        }
      }
    } catch {
      // Skip inaccessible directories
    }
  }
  
  walkDir(projectPath);
  
  // Sort routes by endpoint for readability
  allRoutes.sort((a, b) => a.endpoint.localeCompare(b.endpoint));
  
  return allRoutes;
}

module.exports = {
  detectApiRoutes,
  detectExpressRoutes,
  detectFlaskRoutes,
  detectDjangoRoutes,
  detectSpringRoutes,
  detectGoRoutes,
  readFileContent
};