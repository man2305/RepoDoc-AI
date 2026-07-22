/**
 * README Generation Engine
 * Assembles analysis data into a comprehensive, detailed README
 *
 * LLM-generated: Overview (multi-paragraph), Features (title+description), Usage, Improvements, Architecture, API Purposes
 * Deterministic: Title, Badges, Tech Stack, Installation, Structure, Env Vars, API Docs, Contributing, License
 */

function escapeMarkdown(text) {
  if (!text) return '';
  return text.replace(/[|\\`*_{}[\]()#+\-.!]/g, '\\$&');
}

// ============================================================
// DETERMINISTIC SECTIONS
// ============================================================

function generateTitle(projectName) {
  const display = projectName.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  return `# ${display}`;
}

function generateBadges(techStack) {
  const badges = [];

  if (techStack.backend.includes('Express.js') || techStack.frontend.some(f => f.includes('React'))) {
    badges.push('[![Node.js](https://img.shields.io/badge/Node.js-v18+-339933?logo=node.js&logoColor=white)](https://nodejs.org)');
    badges.push('[![npm](https://img.shields.io/badge/npm-v9+-CB3837?logo=npm&logoColor=white)](https://npmjs.com)');
  }
  if (techStack.backend.includes('Flask') || techStack.backend.includes('Django') || techStack.backend.includes('FastAPI')) {
    badges.push('[![Python](https://img.shields.io/badge/Python-v3.8+-3776AB?logo=python&logoColor=white)](https://python.org)');
  }
  if (techStack.backend.includes('Spring Boot')) {
    badges.push('[![Java](https://img.shields.io/badge/Java-v17+-ED8B00?logo=openjdk&logoColor=white)](https://openjdk.org)');
  }
  if (techStack.other.some(t => t.includes('TypeScript'))) {
    badges.push('[![TypeScript](https://img.shields.io/badge/TypeScript-5+-3178C6?logo=typescript&logoColor=white)](https://typescriptlang.org)');
  }
  if (techStack.other.some(t => t.includes('Docker'))) {
    badges.push('[![Docker](https://img.shields.io/badge/Docker-24+-2496ED?logo=docker&logoColor=white)](https://docker.com)');
  }
  if (techStack.database.some(d => d.includes('MongoDB'))) {
    badges.push('[![MongoDB](https://img.shields.io/badge/MongoDB-7+-47A248?logo=mongodb&logoColor=white)](https://mongodb.com)');
  }
  if (techStack.database.some(d => d.includes('PostgreSQL'))) {
    badges.push('[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16+-4169E1?logo=postgresql&logoColor=white)](https://postgresql.org)');
  }

  if (badges.length === 0) return '';
  return badges.join('\n');
}

function generateTechStack(techStack) {
  const categories = [
    { key: 'frontend', label: 'Frontend' },
    { key: 'backend', label: 'Backend' },
    { key: 'database', label: 'Database' },
    { key: 'styling', label: 'Styling' },
    { key: 'auth', label: 'Authentication' },
    { key: 'other', label: 'Tools & Libraries' },
  ];

  const parts = [];
  for (const { key, label } of categories) {
    if (techStack[key] && techStack[key].length > 0) {
      parts.push(`**${label}:** ${techStack[key].join(', ')}`);
    }
  }

  if (parts.length === 0) return '';
  return `## Tech Stack\n\n${parts.join('\n\n')}`;
}

function generateInstallation(data) {
  const { techStack } = data;
  let installCmd = 'npm install';
  let startCmd = 'npm run dev';

  if (techStack.backend.includes('Flask') || techStack.backend.includes('FastAPI')) {
    installCmd = 'pip install -r requirements.txt';
    startCmd = 'python app.py';
  } else if (techStack.backend.includes('Django')) {
    installCmd = 'pip install -r requirements.txt';
    startCmd = 'python manage.py runserver';
  } else if (techStack.backend.includes('Spring Boot')) {
    installCmd = './mvnw install';
    startCmd = './mvnw spring-boot:run';
  } else if (techStack.other.some(t => t.includes('Go'))) {
    installCmd = 'go mod download';
    startCmd = 'go run .';
  } else if (techStack.other.some(t => t.includes('Cargo'))) {
    installCmd = 'cargo build';
    startCmd = 'cargo run';
  }

  let pkgMgr = 'npm';
  if (data.configFiles && data.configFiles['yarn.lock'] !== undefined) pkgMgr = 'yarn';
  else if (data.configFiles && data.configFiles['pnpm-lock.yaml'] !== undefined) pkgMgr = 'pnpm';

  if (pkgMgr === 'yarn') installCmd = installCmd.replace('npm install', 'yarn');
  if (pkgMgr === 'pnpm') installCmd = installCmd.replace('npm install', 'pnpm install');

  const cloneName = (data.projectName || 'project').replace(/\s+/g, '-').toLowerCase();

  let content = `## Installation\n\n`;

  // Prerequisites
  if (techStack.backend.includes('Express.js') || techStack.frontend.some(f => f.includes('React'))) {
    content += `### Prerequisites\n\n- Node.js (v18+)\n- ${pkgMgr}\n\n`;
  } else if (techStack.other.some(t => t.includes('Go'))) {
    content += `### Prerequisites\n\n- Go 1.21+\n\n`;
  } else if (techStack.other.some(t => t.includes('Rust'))) {
    content += `### Prerequisites\n\n- Rust and Cargo\n\n`;
  }

  content += `### Setup\n\n`;
  content += `\`\`\`bash\ngit clone <repository-url>\ncd ${cloneName}\n${installCmd}\n\`\`\`\n`;

  if (startCmd) {
    content += `\n### Start\n\n\`\`\`bash\n${startCmd}\n\`\`\``;
  }

  return content;
}

function generateStructure(folderTree, projectName) {
  if (!folderTree) return '';

  const MAX_TREE = 5000;
  let tree = folderTree;
  if (tree.length > MAX_TREE) {
    tree = tree.substring(0, MAX_TREE) + '└── ... (truncated)\n';
  }

  const rootName = (projectName || 'project').replace(/[-_]/g, '-');
  return `## Project Structure\n\n\`\`\`\n${rootName}/\n${tree}\`\`\``;
}

function generateEnvVars(envVariables) {
  if (!envVariables || envVariables.length === 0) return '';

  let table = '| Variable | Description | Required |';
  table += '\n|----------|-------------|----------|';

  for (const env of envVariables) {
    const required = env.required ? 'Yes' : 'No';
    table += `\n| \`${env.name}\` | ${env.purpose} | ${required} |`;
  }

  return `## Environment Variables\n\n${table}`;
}

function generateApiDocs(apiRoutes) {
  if (!apiRoutes || apiRoutes.length === 0) return '';

  // Group routes by their full prefix (e.g., /api/auth, /api/posts)
  const groups = {};
  for (const route of apiRoutes) {
    const parts = (route.endpoint || '').split('/').filter(Boolean);
    // Build prefix: /api/auth/login → /api/auth, /:id → root
    let prefix;
    if (parts.length >= 2 && parts[0] === 'api') {
      prefix = `/api/${parts[1]}`;
    } else if (parts.length >= 2) {
      prefix = `/${parts[0]}`;
    } else {
      prefix = 'Other';
    }
    if (!groups[prefix]) groups[prefix] = [];
    groups[prefix].push(route);
  }

  // Sort groups: named routes first, then root/other
  const sortedGroups = Object.entries(groups).sort(([a], [b]) => {
    if (a === 'Other') return 1;
    if (b === 'Other') return -1;
    return a.localeCompare(b);
  });

  let content = `## API Documentation\n\n`;

  for (const [group, routes] of sortedGroups) {
    // Method order: GET, POST, PUT, PATCH, DELETE
    const methodOrder = { GET: 0, POST: 1, PUT: 2, PATCH: 3, DELETE: 4 };
    routes.sort((a, b) => (methodOrder[a.method] || 5) - (methodOrder[b.method] || 5));

    content += `### ${group}\n\n`;
    content += `| Method | Endpoint | Description |\n`;
    content += `|--------|----------|-------------|\n`;
    for (const route of routes) {
      const method = route.method || 'ALL';
      const purpose = route.purpose || '-';
      content += `| ${method} | \`${route.endpoint}\` | ${purpose} |\n`;
    }
    content += '\n';
  }

  return content.trim();
}

function generateContributing() {
  return `## Contributing

1. Fork the repository
2. Create a feature branch (\`git checkout -b feature/your-feature\`)
3. Commit changes (\`git commit -m 'Add your feature'\`)
4. Push to the branch (\`git push origin feature/your-feature\`)
5. Open a Pull Request`;
}

function generateLicense(licenseType) {
  if (!licenseType) return '';
  return `## License\n\nDistributed under the ${licenseType} License. See \`LICENSE\` file for details.`;
}

// ============================================================
// LLM-GENERATED SECTIONS — detailed formatting
// ============================================================

function generateOverview(overview) {
  if (!overview) return '';
  return `## Overview\n\n${overview}`;
}

function generateFeatures(features) {
  if (!features || features.length === 0) return '';

  // Support both {title, description} objects and plain strings
  const lines = features.map(f => {
    if (typeof f === 'object' && f.title && f.description) {
      return `### ${f.title}\n\n${f.description}`;
    }
    return `- ${f}`;
  });

  return `## Features\n\n${lines.join('\n\n')}`;
}

function generateArchitecture(architecture) {
  if (!architecture || architecture.length === 0) return '';

  // Support both string (prose) and array of strings
  if (architecture.length === 1 && architecture[0].includes('## ')) {
    return `## Architecture\n\n${architecture[0]}`;
  }

  const list = architecture.map(a => {
    if (typeof a === 'object' && a.area && a.description) {
      return `**${a.area}:** ${a.description}`;
    }
    return `- ${a}`;
  }).join('\n\n');

  return `## Architecture\n\n${list}`;
}

function generateUsage(usage) {
  if (!usage) return '';
  return `## Usage\n\n${usage}`;
}

function generateImprovements(improvements) {
  if (!improvements || improvements.length === 0) return '';

  // Support both {area, description} objects and plain strings
  const lines = improvements.map((imp, i) => {
    if (typeof imp === 'object' && imp.area && imp.description) {
      return `**${i + 1}. ${imp.area}:** ${imp.description}`;
    }
    return `${i + 1}. ${imp}`;
  });

  return `## Future Improvements\n\n${lines.join('\n\n')}`;
}

// ============================================================
// BUILD README
// ============================================================

function buildReadme(data) {
  const sections = [
    generateTitle(data.projectName),
    generateBadges(data.techStack),
    generateOverview(data.overview),
    generateFeatures(data.features),
    generateTechStack(data.techStack),
    generateArchitecture(data.architecture),
    generateInstallation(data),
    generateStructure(data.folderTree, data.projectName),
    generateEnvVars(data.envVariables),
    generateApiDocs(data.apiRoutes),
    generateUsage(data.usage),
    generateImprovements(data.improvements),
    generateContributing(),
    generateLicense(data.license || 'MIT'),
  ];

  return sections.filter(s => s).join('\n\n');
}

const TEMPLATES = {
  professional: { name: 'Professional', generate: buildReadme },
  opensource: { name: 'Open Source', generate: buildReadme },
  minimal: { name: 'Minimal', generate: buildReadme },
};

function generateReadme(data, template = 'professional') {
  const tmpl = TEMPLATES[template] || TEMPLATES.professional;
  return tmpl.generate(data);
}

module.exports = { generateReadme, TEMPLATES };
