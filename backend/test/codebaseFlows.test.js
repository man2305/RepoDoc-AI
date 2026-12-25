'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const processor = require('../src/utils/repoProcessor');
const pipeline = require('../src/utils/analysisPipeline');
const generator = require('../src/utils/readmeGenerator');
const store = require('../src/services/codebaseStore');
const route = require('../src/routes/analyze');

test('rejects GitHub-like malicious hosts before cloning', async () => {
  for (const url of ['https://github.com.evil.example/user/repo', 'http://github.com/user/repo', 'https://github.com@evil.example/user/repo']) {
    await assert.rejects(processor.downloadRepo(url), /Only GitHub repositories/);
  }
});

test('GitHub-only analysis rejects multipart and invalid JSON input without cloning', async t => {
  const clone = t.mock.method(processor, 'downloadRepo', async () => { throw new Error('unexpected clone'); });
  const app = express();
  app.use(express.json());
  app.use('/api', route);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/api/analyze';
  const form = new FormData();
  form.append('repo', new Blob(['not a repository']), 'sample.zip');
  assert.equal((await fetch(endpoint, { method: 'POST', body: form })).status, 415);
  for (const body of [{}, { githubUrl: 42 }, { githubUrl: '   ' }, { githubUrl: 'https://example.com/owner/repo' }, { githubUrl: 'https://github.com/owner/repo?extra=1' }]) {
    const res = await fetch(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    assert.equal(res.status, 400);
  }
  assert.equal(clone.mock.callCount(), 0);
});

test('GitHub URL reaches analysis and indexing before checkout cleanup, including on failure', async t => {
  const url = 'https://github.com/owner/repo';
  let checkout, shouldFail = false;
  const clone = t.mock.method(processor, 'downloadRepo', async received => {
    assert.equal(received, url);
    checkout = fs.mkdtempSync(path.join(os.tmpdir(), 'repodoc-github-test-'));
    fs.writeFileSync(path.join(checkout, 'index.js'), 'export const ok = true;');
    return { path: checkout, name: 'repo' };
  });
  t.after(() => { if (checkout) processor.cleanupTempDir(checkout); });
  t.mock.method(pipeline, 'runAnalysis', async dir => {
    assert.equal(fs.readFileSync(path.join(dir, 'index.js'), 'utf8'), 'export const ok = true;');
    if (shouldFail) throw new Error('mock analysis failure');
    return { projectName: 'repo', techStack: [], features: [], apiRoutes: [], envVariables: [], stats: {} };
  });
  t.mock.method(generator, 'generateReadme', () => '# repo');
  t.mock.method(store, 'enabled', () => true);
  const index = t.mock.method(store, 'indexRepository', async (dir, source) => {
    assert.equal(source, url);
    assert.ok(fs.existsSync(path.join(dir, 'index.js')));
    return { id: 'mock-workspace', status: 'ready' };
  });
  const app = express();
  app.use(express.json());
  app.use('/api', route);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const send = () => fetch('http://127.0.0.1:' + server.address().port + '/api/analyze', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ githubUrl: url })
  });
  const success = await send();
  assert.equal(success.status, 200);
  const result = await success.json();
  assert.equal(result.readme, '# repo');
  assert.equal(result.codebase.status, 'ready');
  assert.equal(fs.existsSync(checkout), false);
  shouldFail = true;
  assert.equal((await send()).status, 500);
  assert.equal(fs.existsSync(checkout), false);
  assert.equal(clone.mock.callCount(), 2);
  assert.equal(index.mock.callCount(), 1);
});
