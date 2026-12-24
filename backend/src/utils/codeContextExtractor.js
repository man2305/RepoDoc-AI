const {redactSecrets, SENSITIVE_PATH} = require('./secretRedaction');
/**
 * Code Context Extraction
 * Selects relevant files and builds a condensed context for LLM processing
 */

const fs = require('fs');
const path = require('path');
const { isExcluded } = require('./repoProcessor');

const MAX_FILE_SIZE_BYTES = 100 * 1024; // 100KB per file
const MAX_CONTEXT_CHARS = 80000; // Bound the LLM context size

/**
 * File patterns that are most relevant for understanding a project
 */
const HIGH_PRIORITY_PATTERNS = [
  'package.json',
  'requirements.txt',
  'pom.xml',
  'go.mod',
  'Cargo.toml',
  'Dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  '.env.example',
  'README.md',
  'readme.md',
  'tsconfig.json',
  'vite.config.*',
  'webpack.config.*',
  'next.config.*',
  'nuxt.config.*',
  'angular.json',
  'svelte.config.*',
  'jest.config.*',
  'vitest.config.*',
  '.eslintrc*',
  'pyproject.toml',
  'setup.py',
  'setup.cfg'
];

/**
 * Source code file extensions to include
 */
const SOURCE_EXTENSIONS = [
  '.js', '.jsx', '.ts', '.tsx',
  '.py', '.java', '.go', '.rs',
  '.rb', '.php', '.cs', '.swift',
  '.vue', '.svelte'
];

/**
 * Route/controller patterns to look for
 */
const ROUTE_PATTERNS = [
  '**/routes/**',
  '**/controllers/**',
  '**/api/**',
  '**/views/**',
  '**/handlers/**',
  '**/endpoints/**',
  '**/routers/**',
  '**/app.py',
  '**/main.py',
  '**/server.py',
  '**/application.py'
];

/**
 * Model/schema patterns
 */
const MODEL_PATTERNS = [
  '**/models/**',
  '**/schemas/**',
  '**/entities/**',
  '**/types/**',
  '**/interfaces/**',
  '**/schemas.py',
  '**/models.py',
  '**/entities.py',
  '**/domain/**'
];

/**
 * Checks if a file matches any of the given glob-like patterns
 * @param {string} filePath - Path to check
 * @param {string[]} patterns - Array of patterns
 * @returns {boolean} true if file matches any pattern
 */
function matchesPatterns(filePath, patterns) {
  const fileName = path.basename(filePath);
  const relativePath = filePath.replace(/\\/g, '/');
  
  return patterns.some(pattern => {
    const cleanPattern = pattern.replace(/\*\*/g, '').replace(/\*/g, '').replace(/\//g, '');
    if (pattern.includes('**')) {
      return relativePath.includes(pattern.replace(/\*\*/g, '').replace(/\//g, '/'));
    }
    if (fileName.includes(cleanPattern)) return true;
    if (pattern.includes('*')) {
      const regex = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
      return regex.test(fileName);
    }
    return fileName === pattern;
  });
}

/**
 * Checks if a file is a source code file
 * @param {string} filePath - Path to check
 * @returns {boolean} true if file is source code
 */
function isSourceFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return SOURCE_EXTENSIONS.includes(ext);
}

/**
 * Reads a file with error handling and size limit
 * @param {string} filePath - Path to file
 * @returns {string|null} File content or null if unreadable
 */
function readFileSafely(filePath) {
  try {
    // Example environment files may contain names but not real credential values.
    if (SENSITIVE_PATH.test(filePath.replace(/\\/g, '/')) && path.basename(filePath) !== '.env.example') return null;
    const stat = fs.lstatSync(filePath);
    if (stat.size > MAX_FILE_SIZE_BYTES) {
      return `[File too large: ${(stat.size / 1024).toFixed(1)}KB]`;
    }
    if (stat.size === 0) return null;
    
    if (!stat.isFile()) return null;
    const content = fs.readFileSync(filePath, 'utf-8');
    if (path.basename(filePath) === '.env.example') return content.split('\n').map(line => {
      const name = /^([A-Z_][A-Z0-9_]*)\s*=/.exec(line.trim());
      return name ? name[1] + '=[REDACTED]' : '';
    }).join('\n');
    return redactSecrets(content);
  } catch (error) {
    return null;
  }
}

/**
 * Generates a clean project tree structure
 * @param {string} projectPath - Root path
 * @param {number} maxDepth - Maximum tree depth
 * @returns {string} Formatted tree
 */
function generateProjectTree(projectPath, maxDepth = 3) {
  let tree = '';
  
  function walk(dir, prefix = '', depth = 0) {
    if (depth > maxDepth) return;
    
    try {
      const items = fs.readdirSync(dir)
        .filter(item => !isExcluded(item))
        .sort((a, b) => {
          const aIsDir = fs.lstatSync(path.join(dir, a)).isDirectory();
          const bIsDir = fs.lstatSync(path.join(dir, b)).isDirectory();
          if (aIsDir && !bIsDir) return -1;
          if (!aIsDir && bIsDir) return 1;
          return a.localeCompare(b);
        });
      
      const limitedItems = items.slice(0, 50); // Limit to 50 items per directory
      
      limitedItems.forEach((item, index) => {
        const isLast = index === limitedItems.length - 1;
        const connector = isLast ? '└── ' : '├── ';
        const itemPath = path.join(dir, item);
        
        try {
          const isDir = fs.lstatSync(itemPath).isDirectory();
          tree += `${prefix}${connector}${item}${isDir ? '/' : ''}\n`;
          
          if (isDir) {
            const newPrefix = prefix + (isLast ? '    ' : '│   ');
            walk(itemPath, newPrefix, depth + 1);
          }
        } catch {
          tree += `${prefix}${connector}${item}\n`;
        }
      });
      
      if (items.length > 50) {
        tree += `${prefix}└── ... (${items.length - 50} more items)\n`;
      }
    } catch {
      // Skip inaccessible directories
    }
  }
  
  tree = path.basename(projectPath) + '/\n';
  walk(projectPath);
  return tree;
}

/**
 * Extracts relevant files and builds context for LLM processing
 * @param {string} projectPath - Path to project root
 * @returns {Object} Context object with organized information
 */
function buildProjectContext(projectPath) {
  // Extract clean project name (remove temp directory suffixes)
  const rawName = path.basename(projectPath);
  const projectName = rawName.replace(/-\d{13}-[a-z0-9]+$/, '').replace(/[-_]/g, ' ');
  
  const context = {
    projectName,
    projectTree: '',
    configFiles: {},
    sourceFiles: [],
    routeFiles: [],
    modelFiles: [],
    readme: null,
    totalFiles: 0,
    totalSize: 0
  };

  // Try to get a better project name from package.json or other config files
  const pkgJsonPath = path.join(projectPath, 'package.json');
  if (fs.existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(readFileSafely(pkgJsonPath) || '{}');
      if (pkg.name && typeof pkg.name === 'string') {
        context.projectName = pkg.name.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      }
    } catch {}
  }
  
  let currentContextSize = 0;
  
  // Generate project tree
  context.projectTree = generateProjectTree(projectPath);
  currentContextSize += context.projectTree.length;
  
  /**
   * Processes a directory recursively
   * @param {string} dir - Current directory
   */
  function processDir(dir) {
    try {
      const items = fs.readdirSync(dir);
      
      for (const item of items) {
        if (isExcluded(item)) continue;
        
        const itemPath = path.join(dir, item);
        
        try {
          const stat = fs.lstatSync(itemPath);
          
          if (stat.isDirectory()) {
            processDir(itemPath);
          } else if (stat.isFile()) {
            context.totalFiles++;
            context.totalSize += stat.size;
            
            const relativePath = path.relative(projectPath, itemPath).replace(/\\/g, '/');
            
            // Check if it's a high-priority config file
            if (matchesPatterns(itemPath, HIGH_PRIORITY_PATTERNS)) {
              const content = readFileSafely(itemPath);
              if (content && currentContextSize + content.length < MAX_CONTEXT_CHARS) {
                context.configFiles[relativePath] = content;
                currentContextSize += content.length;
              }
            }
            // Check if it's a README
            else if (item.toLowerCase() === 'readme.md' || item.toLowerCase() === 'readme') {
              const content = readFileSafely(itemPath);
              if (content) {
                context.readme = content.substring(0, 5000); // Limit README to 5KB
                currentContextSize += context.readme.length;
              }
            }
            // Check if it's a route/controller file
            else if (matchesPatterns(itemPath, ROUTE_PATTERNS) && isSourceFile(itemPath)) {
              const content = readFileSafely(itemPath);
              if (content && currentContextSize + content.length < MAX_CONTEXT_CHARS) {
                context.routeFiles.push({
                  path: relativePath,
                  content: content.substring(0, 10000) // Limit to 10KB per file
                });
                currentContextSize += Math.min(content.length, 10000);
              }
            }
            // Check if it's a model/schema file
            else if (matchesPatterns(itemPath, MODEL_PATTERNS) && isSourceFile(itemPath)) {
              const content = readFileSafely(itemPath);
              if (content && currentContextSize + content.length < MAX_CONTEXT_CHARS) {
                context.modelFiles.push({
                  path: relativePath,
                  content: content.substring(0, 10000) // Limit to 10KB per file
                });
                currentContextSize += Math.min(content.length, 10000);
              }
            }
            // Check if it's a source code file (lower priority)
            else if (isSourceFile(itemPath)) {
              const content = readFileSafely(itemPath);
              if (content && currentContextSize + content.length < MAX_CONTEXT_CHARS) {
                context.sourceFiles.push({
                  path: relativePath,
                  content: content.substring(0, 5000) // Limit to 5KB per file
                });
                currentContextSize += Math.min(content.length, 5000);
              }
            }
            
            // Check if we've exceeded context limit
            if (currentContextSize >= MAX_CONTEXT_CHARS) {
              return;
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
  
  processDir(projectPath);
  
  // Limit source files to most relevant (first 20)
  context.sourceFiles = context.sourceFiles.slice(0, 20);
  context.routeFiles = context.routeFiles.slice(0, 15);
  context.modelFiles = context.modelFiles.slice(0, 15);
  
  return context;
}

module.exports = {
  buildProjectContext,
  generateProjectTree,
  readFileSafely,
  matchesPatterns,
  isSourceFile,
  HIGH_PRIORITY_PATTERNS,
  SOURCE_EXTENSIONS,
  ROUTE_PATTERNS,
  MODEL_PATTERNS,
  MAX_CONTEXT_CHARS
};