'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { detectApiRoutes } = require('../src/utils/apiRouteDetector');
const { buildProjectContext } = require('../src/utils/codeContextExtractor');

test('detects actual mounted routes in nested apps and ignores test examples', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'repodoc-route-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, text) => {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  };
  write('backend/src/server.js', "const customers = require('./routes/users'); app.use('/api/v1', customers); app.use('/api/v2', customers);");
  write('backend/src/routes/users.js', "router.get('/users', handler); router.post('path', example);");
  write('backend/test/sample.js', "app.get('/fake', handler);");
  write('backend/src/example.test.js', "app.get('/fake2', handler);");
  write('other/routes/users.js', "router.get('/other', handler);");
  assert.deepEqual(detectApiRoutes(root).map(r => r.endpoint), ['/api/v1/users', '/api/v2/users', '/other']);
});

test('readme context contains root README, not nested README', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'repodoc-readme-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'docs'));
  fs.writeFileSync(path.join(root, 'README.md'), '# Root project');
  fs.writeFileSync(path.join(root, 'docs/README.md'), '# Nested project');
  assert.equal(buildProjectContext(root).readme, '# Root project');
});
