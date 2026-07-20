/**
 * Tech Stack Detection
 * Deterministic analysis of project technology stack based on actual files
 */

const fs = require('fs');
const path = require('path');

/**
 * @typedef {Object} TechStack
 * @property {string[]} frontend - Frontend frameworks/libraries
 * @property {string[]} backend - Backend frameworks/runtimes
 * @property {string[]} database - Database technologies
 * @property {string[]} styling - CSS frameworks/styling tools
 * @property {string[]} auth - Authentication libraries
 * @property {string[]} other - Other notable tools/libraries
 */

/**
 * Package name to display name mapping
 */
const PACKAGE_DISPLAY_NAMES = {
  // Frontend
  react: 'React',
  'react-dom': 'React DOM',
  'react-router-dom': 'React Router',
  next: 'Next.js',
  nuxt: 'Nuxt.js',
  vue: 'Vue.js',
  'vue-router': 'Vue Router',
  '@angular/core': 'Angular',
  svelte: 'Svelte',
  'solid-js': 'Solid.js',
  preact: 'Preact',
  gatsby: 'Gatsby',
  '@remix-run/react': 'Remix',
  
  // Backend
  express: 'Express.js',
  koa: 'Koa.js',
  fastify: 'Fastify',
  hapi: 'Hapi.js',
  nestjs: 'NestJS',
  '@nestjs/core': 'NestJS',
  flask: 'Flask',
  django: 'Django',
  fastapi: 'FastAPI',
  spring: 'Spring',
  
  // Database
  mongoose: 'MongoDB (Mongoose)',
  sequelize: 'Sequelize (SQL)',
  prisma: 'Prisma',
  typeorm: 'TypeORM',
  knex: 'Knex.js',
  pg: 'PostgreSQL',
  mysql: 'MySQL',
  sqlite3: 'SQLite',
  redis: 'Redis',
  mongodb: 'MongoDB',
  
  // Styling
  tailwindcss: 'Tailwind CSS',
  'styled-components': 'Styled Components',
  '@emotion/react': 'Emotion',
  sass: 'Sass',
  less: 'Less',
  bootstrap: 'Bootstrap',
  'material-ui': 'Material UI',
  '@mui/material': 'MUI',
  antd: 'Ant Design',
  
  // Auth
  passport: 'Passport.js',
  jsonwebtoken: 'JWT',
  bcrypt: 'bcrypt',
  'next-auth': 'NextAuth.js',
  '@auth0/auth0-react': 'Auth0',
  firebase: 'Firebase',
  '@clerk/clerk-react': 'Clerk',
  
  // Build/Dev Tools
  webpack: 'Webpack',
  vite: 'Vite',
  esbuild: 'esbuild',
  parcel: 'Parcel',
  typescript: 'TypeScript',
  '@babel/core': 'Babel',
  eslint: 'ESLint',
  prettier: 'Prettier',
  jest: 'Jest',
  mocha: 'Mocha',
  chai: 'Chai',
  cypress: 'Cypress',
  playwright: 'Playwright',
  
  // Cloud/Deploy
  '@aws-sdk/client-s3': 'AWS S3',
  'google-cloud/storage': 'Google Cloud Storage',
  axios: 'Axios',
  'node-fetch': 'node-fetch',
  
  // Other
  graphql: 'GraphQL',
  'apollo-server': 'Apollo Server',
  '@apollo/client': 'Apollo Client',
  socketio: 'Socket.IO',
  'socket.io': 'Socket.IO',
  bull: 'Bull (Queue)',
  ioredis: 'ioredis',
  dotenv: 'dotenv',
  cors: 'CORS',
  helmet: 'Helmet',
  morgan: 'Morgan',
  winston: 'Winston',
  pino: 'Pino'
};

/**
 * Reads and parses package.json
 * @param {string} projectPath - Path to project root
 * @returns {Object|null} Parsed package.json or null if not found
 */
function readPackageJson(projectPath) {
  const packagePath = path.join(projectPath, 'package.json');
  try {
    if (fs.existsSync(packagePath)) {
      const content = fs.readFileSync(packagePath, 'utf-8');
      return JSON.parse(content);
    }
  } catch (error) {
    console.error(`Error reading package.json: ${error.message}`);
  }
  return null;
}

/**
 * Reads requirements.txt and extracts package names
 * @param {string} projectPath - Path to project root
 * @returns {string[]} List of Python package names
 */
function readRequirementsTxt(projectPath) {
  const reqPath = path.join(projectPath, 'requirements.txt');
  try {
    if (fs.existsSync(reqPath)) {
      const content = fs.readFileSync(reqPath, 'utf-8');
      return content
        .split('\n')
        .map(line => line.split('==')[0].split('>=')[0].split('<=')[0].trim().toLowerCase())
        .filter(line => line && !line.startsWith('#') && !line.startsWith('-'));
    }
  } catch (error) {
    console.error(`Error reading requirements.txt: ${error.message}`);
  }
  return [];
}

/**
 * Reads pom.xml and extracts Java dependencies
 * @param {string} projectPath - Path to project root
 * @returns {string[]} List of Java dependency artifactIds
 */
function readPomXml(projectPath) {
  const pomPath = path.join(projectPath, 'pom.xml');
  try {
    if (fs.existsSync(pomPath)) {
      const content = fs.readFileSync(pomPath, 'utf-8');
      const artifactIds = [];
      const regex = /<artifactId>(.*?)<\/artifactId>/g;
      let match;
      while ((match = regex.exec(content)) !== null) {
        artifactIds.push(match[1].toLowerCase());
      }
      return artifactIds;
    }
  } catch (error) {
    console.error(`Error reading pom.xml: ${error.message}`);
  }
  return [];
}

/**
 * Reads go.mod and extracts Go module dependencies
 * @param {string} projectPath - Path to project root
 * @returns {string[]} List of Go module paths
 */
function readGoMod(projectPath) {
  const goModPath = path.join(projectPath, 'go.mod');
  try {
    if (fs.existsSync(goModPath)) {
      const content = fs.readFileSync(goModPath, 'utf-8');
      const modules = [];
      const regex = /^\s+([\w.-]+(?:\/[\w.-]+)*)/gm;
      let match;
      while ((match = regex.exec(content)) !== null) {
        modules.push(match[1].toLowerCase());
      }
      return modules;
    }
  } catch (error) {
    console.error(`Error reading go.mod: ${error.message}`);
  }
  return [];
}

/**
 * Reads Cargo.toml and extracts Rust dependencies
 * @param {string} projectPath - Path to project root
 * @returns {string[]} List of Rust crate names
 */
function readCargoToml(projectPath) {
  const cargoPath = path.join(projectPath, 'Cargo.toml');
  try {
    if (fs.existsSync(cargoPath)) {
      const content = fs.readFileSync(cargoPath, 'utf-8');
      const crates = [];
      const regex = /^(\w[\w-]*)\s*=/gm;
      let match;
      while ((match = regex.exec(content)) !== null) {
        crates.push(match[1].toLowerCase());
      }
      return crates;
    }
  } catch (error) {
    console.error(`Error reading Cargo.toml: ${error.message}`);
  }
  return [];
}

/**
 * Counts file extensions in the project (excluding ignored folders)
 * @param {string} projectPath - Path to project root
 * @returns {Object} Map of extension to count
 */
function countFileExtensions(projectPath) {
  const extensions = {};
  const ignoredDirs = ['node_modules', '.git', 'dist', 'build', 'coverage', '.next', 'out', 'target', 'vendor', '__pycache__'];
  
  function walkDir(dir) {
    try {
      const items = fs.readdirSync(dir);
      for (const item of items) {
        const itemPath = path.join(dir, item);
        const stat = fs.statSync(itemPath);
        
        if (stat.isDirectory()) {
          if (!ignoredDirs.includes(item)) {
            walkDir(itemPath);
          }
        } else {
          const ext = path.extname(item).toLowerCase();
          if (ext) {
            extensions[ext] = (extensions[ext] || 0) + 1;
          }
        }
      }
    } catch (error) {
      // Skip inaccessible directories
    }
  }
  
  walkDir(projectPath);
  return extensions;
}

/**
 * Detects Docker configuration
 * @param {string} projectPath - Path to project root
 * @returns {string[]} List of Docker-related technologies
 */
function detectDocker(projectPath) {
  const technologies = [];
  
  if (fs.existsSync(path.join(projectPath, 'Dockerfile'))) {
    technologies.push('Docker');
  }
  if (fs.existsSync(path.join(projectPath, 'docker-compose.yml')) || 
      fs.existsSync(path.join(projectPath, 'docker-compose.yaml'))) {
    technologies.push('Docker Compose');
  }
  
  return technologies;
}

/**
 * Detects CI/CD configuration
 * @param {string} projectPath - Path to project root
 * @returns {string[]} List of CI/CD platforms
 */
function detectCICD(projectPath) {
  const technologies = [];
  
  const githubDir = path.join(projectPath, '.github');
  if (fs.existsSync(githubDir)) {
    const workflowsDir = path.join(githubDir, 'workflows');
    if (fs.existsSync(workflowsDir)) {
      technologies.push('GitHub Actions');
    }
  }
  
  if (fs.existsSync(path.join(projectPath, '.travis.yml'))) {
    technologies.push('Travis CI');
  }
  if (fs.existsSync(path.join(projectPath, 'Jenkinsfile'))) {
    technologies.push('Jenkins');
  }
  if (fs.existsSync(path.join(projectPath, '.circleci'))) {
    technologies.push('CircleCI');
  }
  
  return technologies;
}

/**
 * Detects technology stack from Python packages
 * @param {string[]} packages - List of Python package names
 * @returns {TechStack} Detected technologies categorized
 */
function detectFromPythonPackages(packages) {
  const stack = { frontend: [], backend: [], database: [], styling: [], auth: [], other: [] };
  
  const packageMap = {
    flask: { category: 'backend', name: 'Flask' },
    django: { category: 'backend', name: 'Django' },
    fastapi: { category: 'backend', name: 'FastAPI' },
    uvicorn: { category: 'backend', name: 'Uvicorn' },
    gunicorn: { category: 'backend', name: 'Gunicorn' },
    sqlalchemy: { category: 'database', name: 'SQLAlchemy' },
    alembic: { category: 'database', name: 'Alembic' },
    psycopg2: { category: 'database', name: 'PostgreSQL' },
    pymongo: { category: 'database', name: 'PyMongo' },
    celery: { category: 'other', name: 'Celery' },
    redis: { category: 'database', name: 'Redis' },
    requests: { category: 'other', name: 'Requests' },
    httpx: { category: 'other', name: 'HTTPX' },
    pydantic: { category: 'other', name: 'Pydantic' },
    numpy: { category: 'other', name: 'NumPy' },
    pandas: { category: 'other', name: 'Pandas' },
    scikit: { category: 'other', name: 'Scikit-learn' },
    tensorflow: { category: 'other', name: 'TensorFlow' },
    pytorch: { category: 'other', name: 'PyTorch' },
    pytest: { category: 'other', name: 'pytest' },
    black: { category: 'other', name: 'Black' },
    mypy: { category: 'other', name: 'mypy' },
    pylint: { category: 'other', name: 'Pylint' }
  };
  
  for (const pkg of packages) {
    const normalizedPkg = pkg.toLowerCase().replace(/[-_]/g, '');
    for (const [key, value] of Object.entries(packageMap)) {
      if (normalizedPkg.includes(key.toLowerCase())) {
        if (!stack[value.category].includes(value.name)) {
          stack[value.category].push(value.name);
        }
      }
    }
  }
  
  return stack;
}

/**
 * Detects technology stack from Node.js dependencies
 * @param {Object} packageJson - Parsed package.json object
 * @returns {TechStack} Detected technologies categorized
 */
function detectFromPackageJson(packageJson) {
  const stack = { frontend: [], backend: [], database: [], styling: [], auth: [], other: [] };
  
  const allDeps = {
    ...packageJson.dependencies,
    ...packageJson.devDependencies
  };
  
  for (const [pkg, version] of Object.entries(allDeps || {})) {
    if (PACKAGE_DISPLAY_NAMES[pkg]) {
      const displayName = PACKAGE_DISPLAY_NAMES[pkg];
      
      // Categorize based on known mappings
      if (['React', 'React DOM', 'React Router', 'Next.js', 'Nuxt.js', 'Vue.js', 'Vue Router', 
           'Angular', 'Svelte', 'Solid.js', 'Preact', 'Gatsby', 'Remix'].includes(displayName)) {
        if (!stack.frontend.includes(displayName)) stack.frontend.push(displayName);
      } else if (['Express.js', 'Koa.js', 'Fastify', 'Hapi.js', 'NestJS', 'Flask', 'Django', 'FastAPI'].includes(displayName)) {
        if (!stack.backend.includes(displayName)) stack.backend.push(displayName);
      } else if (['MongoDB (Mongoose)', 'Sequelize (SQL)', 'Prisma', 'TypeORM', 'Knex.js', 
                  'PostgreSQL', 'MySQL', 'SQLite', 'Redis', 'MongoDB'].includes(displayName)) {
        if (!stack.database.includes(displayName)) stack.database.push(displayName);
      } else if (['Tailwind CSS', 'Styled Components', 'Emotion', 'Sass', 'Less', 
                  'Bootstrap', 'Material UI', 'MUI', 'Ant Design'].includes(displayName)) {
        if (!stack.styling.includes(displayName)) stack.styling.push(displayName);
      } else if (['Passport.js', 'JWT', 'bcrypt', 'NextAuth.js', 'Auth0', 'Firebase', 'Clerk'].includes(displayName)) {
        if (!stack.auth.includes(displayName)) stack.auth.push(displayName);
      } else {
        if (!stack.other.includes(displayName)) stack.other.push(displayName);
      }
    }
  }
  
  return stack;
}

/**
 * Detects technology stack from Java dependencies
 * @param {string[]} artifacts - List of Java artifactIds
 * @returns {TechStack} Detected technologies categorized
 */
function detectFromJavaArtifacts(artifacts) {
  const stack = { frontend: [], backend: [], database: [], styling: [], auth: [], other: [] };
  
  const artifactMap = {
    'spring-boot': { category: 'backend', name: 'Spring Boot' },
    'spring-web': { category: 'backend', name: 'Spring Web' },
    'spring-data-jpa': { category: 'database', name: 'Spring Data JPA' },
    'spring-security': { category: 'auth', name: 'Spring Security' },
    'spring-boot-starter-web': { category: 'backend', name: 'Spring Boot' },
    'spring-boot-starter-data-jpa': { category: 'database', name: 'Spring Data JPA' },
    'spring-boot-starter-security': { category: 'auth', name: 'Spring Security' },
    'mysql-connector': { category: 'database', name: 'MySQL' },
    'postgresql': { category: 'database', name: 'PostgreSQL' },
    'h2database': { category: 'database', name: 'H2 Database' },
    'lombok': { category: 'other', name: 'Lombok' },
    'junit': { category: 'other', name: 'JUnit' },
    'mockito': { category: 'other', name: 'Mockito' },
    'jackson': { category: 'other', name: 'Jackson' },
    'gson': { category: 'other', name: 'Gson' },
    'maven': { category: 'other', name: 'Maven' },
    'gradle': { category: 'other', name: 'Gradle' }
  };
  
  for (const artifact of artifacts) {
    const normalizedArtifact = artifact.toLowerCase().replace(/[-_.]/g, '');
    for (const [key, value] of Object.entries(artifactMap)) {
      if (normalizedArtifact.includes(key.toLowerCase().replace(/[-_.]/g, ''))) {
        if (!stack[value.category].includes(value.name)) {
          stack[value.category].push(value.name);
        }
      }
    }
  }
  
  return stack;
}

/**
 * Detects technology stack from Go dependencies
 * @param {string[]} modules - List of Go module paths
 * @returns {TechStack} Detected technologies categorized
 */
function detectFromGoModules(modules) {
  const stack = { frontend: [], backend: [], database: [], styling: [], auth: [], other: [] };
  
  const moduleMap = {
    'gin-gonic/gin': { category: 'backend', name: 'Gin' },
    'gorilla/mux': { category: 'backend', name: 'Gorilla Mux' },
    'labstack/echo': { category: 'backend', name: 'Echo' },
    'go-chi/chi': { category: 'backend', name: 'Chi' },
    'lib/pq': { category: 'database', name: 'PostgreSQL' },
    'go-sql-driver/mysql': { category: 'database', name: 'MySQL' },
    'go.mongodb.org/mongo-driver': { category: 'database', name: 'MongoDB' },
    'redis/go-redis': { category: 'database', name: 'Redis' },
    'golang-jwt/jwt': { category: 'auth', name: 'JWT' },
    'gorilla/sessions': { category: 'auth', name: 'Sessions' }
  };
  
  for (const module of modules) {
    for (const [key, value] of Object.entries(moduleMap)) {
      if (module.includes(key)) {
        if (!stack[value.category].includes(value.name)) {
          stack[value.category].push(value.name);
        }
      }
    }
  }
  
  return stack;
}

/**
 * Detects technology stack from Rust dependencies
 * @param {string[]} crates - List of Rust crate names
 * @returns {TechStack} Detected technologies categorized
 */
function detectFromRustCrates(crates) {
  const stack = { frontend: [], backend: [], database: [], styling: [], auth: [], other: [] };
  
  const crateMap = {
    actix: { category: 'backend', name: 'Actix' },
    actix_web: { category: 'backend', name: 'Actix Web' },
    rocket: { category: 'backend', name: 'Rocket' },
    warp: { category: 'backend', name: 'Warp' },
    axum: { category: 'backend', name: 'Axum' },
    diesel: { category: 'database', name: 'Diesel' },
    sqlx: { category: 'database', name: 'SQLx' },
    redis: { category: 'database', name: 'Redis' },
    mongodb: { category: 'database', name: 'MongoDB' },
    serde: { category: 'other', name: 'Serde' },
    tokio: { category: 'other', name: 'Tokio' },
    reqwest: { category: 'other', name: 'Reqwest' }
  };
  
  for (const crate of crates) {
    const normalizedCrate = crate.toLowerCase().replace(/[-]/g, '_');
    for (const [key, value] of Object.entries(crateMap)) {
      if (normalizedCrate.includes(key.toLowerCase())) {
        if (!stack[value.category].includes(value.name)) {
          stack[value.category].push(value.name);
        }
      }
    }
  }
  
  return stack;
}

/**
 * Detects the complete technology stack of a project
 * @param {string} projectPath - Path to project root
 * @returns {TechStack} Complete categorized technology stack
 */
function detectTechStack(projectPath) {
  const stack = { frontend: [], backend: [], database: [], styling: [], auth: [], other: [] };
  
  // Detect from package.json (Node.js)
  const packageJson = readPackageJson(projectPath);
  if (packageJson) {
    const nodeStack = detectFromPackageJson(packageJson);
    stack.frontend.push(...nodeStack.frontend);
    stack.backend.push(...nodeStack.backend);
    stack.database.push(...nodeStack.database);
    stack.styling.push(...nodeStack.styling);
    stack.auth.push(...nodeStack.auth);
    stack.other.push(...nodeStack.other);
  }
  
  // Detect from requirements.txt (Python)
  const pythonPackages = readRequirementsTxt(projectPath);
  if (pythonPackages.length > 0) {
    const pythonStack = detectFromPythonPackages(pythonPackages);
    stack.frontend.push(...pythonStack.frontend);
    stack.backend.push(...pythonStack.backend);
    stack.database.push(...pythonStack.database);
    stack.styling.push(...pythonStack.styling);
    stack.auth.push(...pythonStack.auth);
    stack.other.push(...pythonStack.other);
  }
  
  // Detect from pom.xml (Java)
  const javaArtifacts = readPomXml(projectPath);
  if (javaArtifacts.length > 0) {
    const javaStack = detectFromJavaArtifacts(javaArtifacts);
    stack.frontend.push(...javaStack.frontend);
    stack.backend.push(...javaStack.backend);
    stack.database.push(...javaStack.database);
    stack.styling.push(...javaStack.styling);
    stack.auth.push(...javaStack.auth);
    stack.other.push(...javaStack.other);
  }
  
  // Detect from go.mod (Go)
  const goModules = readGoMod(projectPath);
  if (goModules.length > 0) {
    const goStack = detectFromGoModules(goModules);
    stack.frontend.push(...goStack.frontend);
    stack.backend.push(...goStack.backend);
    stack.database.push(...goStack.database);
    stack.styling.push(...goStack.styling);
    stack.auth.push(...goStack.auth);
    stack.other.push(...goStack.other);
  }
  
  // Detect from Cargo.toml (Rust)
  const rustCrates = readCargoToml(projectPath);
  if (rustCrates.length > 0) {
    const rustStack = detectFromRustCrates(rustCrates);
    stack.frontend.push(...rustStack.frontend);
    stack.backend.push(...rustStack.backend);
    stack.database.push(...rustStack.database);
    stack.styling.push(...rustStack.styling);
    stack.auth.push(...rustStack.auth);
    stack.other.push(...rustStack.other);
  }
  
  // Detect Docker
  const dockerTechs = detectDocker(projectPath);
  if (dockerTechs.length > 0) {
    stack.other.push(...dockerTechs);
  }
  
  // Detect CI/CD
  const cicdTechs = detectCICD(projectPath);
  if (cicdTechs.length > 0) {
    stack.other.push(...cicdTechs);
  }
  
  // Detect from file extensions
  const extensions = countFileExtensions(projectPath);
  
  // Add TypeScript if .ts/.tsx files exist
  if (extensions['.ts'] || extensions['.tsx']) {
    if (!stack.other.includes('TypeScript')) {
      stack.other.push('TypeScript');
    }
  }
  
  // Deduplicate all arrays
  for (const key of Object.keys(stack)) {
    stack[key] = [...new Set(stack[key])];
  }
  
  return stack;
}

module.exports = {
  detectTechStack,
  readPackageJson,
  readRequirementsTxt,
  readPomXml,
  readGoMod,
  readCargoToml,
  countFileExtensions,
  detectDocker,
  detectCICD,
  PACKAGE_DISPLAY_NAMES
};