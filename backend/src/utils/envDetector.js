/**
 * Environment Variable Detection
 * Scans .env.example and source files for environment variable usage
 */

const fs = require('fs');
const path = require('path');

/**
 * @typedef {Object} EnvVariable
 * @property {string} name - Variable name
 * @property {string} purpose - Inferred purpose/description
 * @property {string} source - Where it was found (.env.example, source code, etc.)
 * @property {boolean} required - Whether it appears to be required
 */

/**
 * Common patterns for environment variable access
 */
const ENV_PATTERNS = {
  node: [
    /process\.env\.([A-Z_][A-Z0-9_]*)/g,
    /process\.env\[['"]([A-Z_][A-Z0-9_]*)['"]\]/g
  ],
  python: [
    /os\.environ\.get\(['"]([A-Z_][A-Z0-9_]*)['"]/g,
    /os\.environ\[['"]([A-Z_][A-Z0-9_]*)['"]\]/g,
    /os\.getenv\(['"]([A-Z_][A-Z0-9_]*)['"]/g,
    /environ\.get\(['"]([A-Z_][A-Z0-9_]*)['"]/g
  ],
  java: [
    /System\.getenv\(['"]([A-Z_][A-Z0-9_]*)['"]\)/g,
    /@Value\(['"]\$\{([A-Z_][A-Z0-9_]*)\}['"]\)/g
  ],
  go: [
    /os\.Getenv\(['"]([A-Z_][A-Z0-9_]*)['"]\)/g,
    /os\.LookupEnv\(['"]([A-Z_][A-Z0-9_]*)['"]\)/g
  ]
};

/**
 * Common environment variable purposes (for inference)
 */
const COMMON_VAR_PURPOSES = {
  'PORT': 'Server port number',
  'HOST': 'Server host address',
  'NODE_ENV': 'Runtime environment (development/production)',
  'DEBUG': 'Debug mode toggle',
  'SECRET': 'Secret key for cryptographic operations',
  'JWT_SECRET': 'Secret key for JWT token signing',
  'API_KEY': 'API key for external service',
  'API_SECRET': 'API secret for external service',
  'DATABASE_URL': 'Database connection URL',
  'DB_HOST': 'Database host',
  'DB_PORT': 'Database port',
  'DB_NAME': 'Database name',
  'DB_USER': 'Database user',
  'DB_PASSWORD': 'Database password',
  'REDIS_URL': 'Redis connection URL',
  'MONGODB_URI': 'MongoDB connection URI',
  'MONGO_URI': 'MongoDB connection URI',
  'AWS_ACCESS_KEY_ID': 'AWS access key',
  'AWS_SECRET_ACCESS_KEY': 'AWS secret key',
  'AWS_REGION': 'AWS region',
  'S3_BUCKET': 'AWS S3 bucket name',
  'GOOGLE_CLIENT_ID': 'Google OAuth client ID',
  'GOOGLE_CLIENT_SECRET': 'Google OAuth client secret',
  'FACEBOOK_APP_ID': 'Facebook app ID',
  'FACEBOOK_APP_SECRET': 'Facebook app secret',
  'GITHUB_CLIENT_ID': 'GitHub OAuth client ID',
  'GITHUB_CLIENT_SECRET': 'GitHub OAuth client secret',
  'SENDGRID_API_KEY': 'SendGrid email service API key',
  'MAIL_HOST': 'Email server host',
  'MAIL_PORT': 'Email server port',
  'MAIL_USER': 'Email server user',
  'MAIL_PASSWORD': 'Email server password',
  'STRIPE_SECRET_KEY': 'Stripe payment API key',
  'STRIPE_PUBLISHABLE_KEY': 'Stripe publishable key',
  'PAYPAL_CLIENT_ID': 'PayPal client ID',
  'PAYPAL_CLIENT_SECRET': 'PayPal client secret',
  'CORS_ORIGIN': 'Allowed CORS origin',
  'MAX_UPLOAD_SIZE': 'Maximum file upload size',
  'LOG_LEVEL': 'Logging level',
  'APP_URL': 'Application URL',
  'CLIENT_URL': 'Frontend application URL',
  'SESSION_SECRET': 'Session cookie secret',
  'ENCRYPTION_KEY': 'Encryption key for data',
  'GEMINI_API_KEY': 'Google Gemini API key',
  'OPENAI_API_KEY': 'OpenAI API key',
  'ANTHROPIC_API_KEY': 'Anthropic API key'
};

/**
 * Reads and parses .env.example file
 * @param {string} projectPath - Path to project root
 * @returns {EnvVariable[]} Array of environment variables from .env.example
 */
function parseEnvExample(projectPath) {
  const variables = [];
  const envFiles = ['.env.example', '.env.sample', '.env.template', '.env'];
  
  for (const envFile of envFiles) {
    const envPath = path.join(projectPath, envFile);
    
    try {
      if (fs.existsSync(envPath)) {
        const content = fs.readFileSync(envPath, 'utf-8');
        const lines = content.split('\n');
        
        for (const line of lines) {
          const trimmed = line.trim();
          
          // Skip empty lines and comments
          if (!trimmed || trimmed.startsWith('#')) continue;
          
          // Parse KEY=VALUE format
          const match = trimmed.match(/^([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
          if (match) {
            const name = match[1];
            const value = match[2].trim();
            
            variables.push({
              name,
              purpose: COMMON_VAR_PURPOSES[name] || inferPurpose(name),
              source: envFile,
              required: !value || value === '' || value === 'your-key-here'
            });
          }
        }
        
        // If we found variables in this file, don't check others
        if (variables.length > 0) break;
      }
    } catch {
      // Skip unreadable files
    }
  }
  
  return variables;
}

/**
 * Scans source files for environment variable usage
 * @param {string} projectPath - Path to project root
 * @returns {EnvVariable[]} Array of environment variables found in source code
 */
function scanSourceForEnvVars(projectPath) {
  const variables = [];
  const seenVars = new Set();
  
  const sourceExtensions = ['.js', '.jsx', '.ts', '.tsx', '.py', '.java', '.go', '.rb', '.php'];
  const ignoredDirs = ['node_modules', '.git', 'dist', 'build', 'coverage', '__pycache__', 'venv', '.next', 'out'];
  
  /**
   * Scans a file for environment variables
   * @param {string} filePath - Path to file
   */
  function scanFile(filePath) {
    try {
      const stat = fs.statSync(filePath);
      if (stat.size > 500 * 1024) return; // Skip files > 500KB
      
      const content = fs.readFileSync(filePath, 'utf-8');
      const ext = path.extname(filePath).toLowerCase();
      const relativePath = path.relative(projectPath, filePath).replace(/\\/g, '/');
      
      let patterns = [];
      if (ext === '.js' || ext === '.ts' || ext === '.jsx' || ext === '.tsx') {
        patterns = ENV_PATTERNS.node;
      } else if (ext === '.py') {
        patterns = ENV_PATTERNS.python;
      } else if (ext === '.java') {
        patterns = ENV_PATTERNS.java;
      } else if (ext === '.go') {
        patterns = ENV_PATTERNS.go;
      }
      
      for (const pattern of patterns) {
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(content)) !== null) {
          const varName = match[1];
          if (!seenVars.has(varName)) {
            seenVars.add(varName);
            variables.push({
              name: varName,
              purpose: COMMON_VAR_PURPOSES[varName] || inferPurpose(varName),
              source: `source code (${relativePath})`,
              required: true
            });
          }
        }
      }
    } catch {
      // Skip unreadable files
    }
  }
  
  /**
   * Walks a directory recursively
   * @param {string} dir - Current directory
   */
  function walkDir(dir) {
    try {
      const items = fs.readdirSync(dir);
      
      for (const item of items) {
        if (ignoredDirs.includes(item)) continue;
        
        const itemPath = path.join(dir, item);
        
        try {
          const stat = fs.statSync(itemPath);
          
          if (stat.isDirectory()) {
            walkDir(itemPath);
          } else if (stat.isFile()) {
            const ext = path.extname(item).toLowerCase();
            if (sourceExtensions.includes(ext)) {
              scanFile(itemPath);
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
  return variables;
}

/**
 * Infers purpose from variable name
 * @param {string} name - Variable name
 * @returns {string} Inferred purpose
 */
function inferPurpose(name) {
  const lowerName = name.toLowerCase();
  
  if (lowerName.includes('url') || lowerName.includes('uri')) return 'Connection URL';
  if (lowerName.includes('host')) return 'Server host';
  if (lowerName.includes('port')) return 'Server port';
  if (lowerName.includes('key')) return 'API/authentication key';
  if (lowerName.includes('secret')) return 'Secret credential';
  if (lowerName.includes('password') || lowerName.includes('pass')) return 'Password credential';
  if (lowerName.includes('token')) return 'Authentication token';
  if (lowerName.includes('email') || lowerName.includes('mail')) return 'Email configuration';
  if (lowerName.includes('path')) return 'File system path';
  if (lowerName.includes('name')) return 'Name identifier';
  if (lowerName.includes('id')) return 'Identifier';
  
  return 'Configuration variable';
}

/**
 * Detects all environment variables in a project
 * @param {string} projectPath - Path to project root
 * @returns {EnvVariable[]} Combined and deduplicated list of environment variables
 */
function detectEnvVariables(projectPath) {
  const envFromFiles = parseEnvExample(projectPath);
  const envFromSource = scanSourceForEnvVars(projectPath);
  
  // Merge and deduplicate
  const merged = new Map();
  
  for (const env of envFromFiles) {
    merged.set(env.name, env);
  }
  
  for (const env of envFromSource) {
    if (!merged.has(env.name)) {
      merged.set(env.name, env);
    } else {
      // Update source info
      const existing = merged.get(env.name);
      if (!existing.source.includes(env.source)) {
        existing.source += `, ${env.source}`;
      }
    }
  }
  
  return Array.from(merged.values()).sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = {
  detectEnvVariables,
  parseEnvExample,
  scanSourceForEnvVars,
  inferPurpose,
  COMMON_VAR_PURPOSES
};