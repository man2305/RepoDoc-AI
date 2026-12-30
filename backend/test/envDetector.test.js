'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { detectEnvVariables, parseEnvExample, scanSourceForEnvVars, inferPurpose } =
  require('../src/utils/envDetector');

function tempProject(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repodoc-env-'));
  for (const [name, content] of Object.entries(files)) {
    const filePath = path.join(dir, name);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content);
  }
  return dir;
}

test('parseEnvExample reads keys, skips comments and marks placeholders required', () => {
  const dir = tempProject({
    '.env.example': [
      '# server settings',
      'PORT=3000',
      'API_KEY=your-key-here',
      'CUSTOM_WEBHOOK_URL=',
      'not-a-valid-line',
      '',
    ].join('\n'),
  });

  const vars = parseEnvExample(dir);
  assert.deepEqual(vars.map(v => v.name), ['PORT', 'API_KEY', 'CUSTOM_WEBHOOK_URL']);
  assert.deepEqual(vars[0], {
    name: 'PORT', purpose: 'Server port number', source: '.env.example', required: false,
  });
  assert.equal(vars[1].required, true);
  assert.equal(vars[1].purpose, 'API key for external service');
  assert.equal(vars[2].required, true);
  assert.equal(vars[2].purpose, 'Connection URL');
});

test('scanSourceForEnvVars finds Node and Python usage once, ignoring node_modules', () => {
  const dir = tempProject({
    'src/server.js': 'const port = process.env.PORT;\nconst again = process.env["PORT"];\n',
    'app.py': 'import os\nkey = os.getenv("API_KEY")\n',
    'node_modules/pkg/index.js': 'process.env.SHOULD_NOT_APPEAR;',
  });

  const vars = scanSourceForEnvVars(dir);
  assert.deepEqual(vars.map(v => v.name).sort(), ['API_KEY', 'PORT']);
  const port = vars.find(v => v.name === 'PORT');
  assert.equal(port.source, 'source code (src/server.js)');
  assert.equal(port.required, true);
});

test('detectEnvVariables merges env-file and source hits, sorted by name', () => {
  const dir = tempProject({
    '.env.example': 'PORT=3000\n',
    'src/server.js': 'process.env.PORT; process.env.JWT_SECRET;',
  });

  const vars = detectEnvVariables(dir);
  assert.deepEqual(vars.map(v => v.name), ['JWT_SECRET', 'PORT']);
  assert.match(vars[1].source, /\.env\.example/);
  assert.match(vars[1].source, /source code \(src\/server\.js\)/);
});

test('inferPurpose falls back to a generic description for unknown names', () => {
  assert.equal(inferPurpose('SMTP_EMAIL'), 'Email configuration');
  assert.equal(inferPurpose('FEATURE_FLAG_X'), 'Configuration variable');
});
