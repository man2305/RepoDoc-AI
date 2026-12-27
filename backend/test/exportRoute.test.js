'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const route = require('../src/routes/export');

test('GitHub export uses repository-scoped refs, handles existing/new README and reports failures', async t => {
  const app = express();
  app.use(express.json());
  app.use('/api', route);
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const realFetch = global.fetch;
  const calls = [];
  let existing = true, failPr = false, failCommit = false;
  const path = '/repos/owner/repo';
  let branch;
  const mock = t.mock.method(global, 'fetch', async (url, options) => {
    const u = new URL(url);
    assert.equal(u.origin, 'https://api.github.com');
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    calls.push([options.method || 'GET', u.pathname]);
    const body = options.body && JSON.parse(options.body);
    if (u.pathname === '/user') return Response.json({ login: 'owner' });
    if (u.pathname === path) return Response.json({ default_branch: 'release/v2' });
    if (u.pathname === path + '/git/ref/heads/release/v2') return Response.json({ object: { sha: 'base' } });
    if (u.pathname === path + '/contents/README.md' && !body) {
      assert.equal(u.searchParams.get('ref'), 'base');
      return existing ? Response.json({ type: 'file', sha: 'old-blob' }) : Response.json({}, { status: 404 });
    }
    if (u.pathname === path + '/git/refs') {
      branch = body.ref.replace('refs/heads/', '');
      assert.match(branch, /^repodoc-readme-/);
      assert.equal(body.sha, 'base');
      return Response.json({}, { status: 201 });
    }
    if (u.pathname === path + '/contents/README.md' && options.method === 'PUT') {
      assert.equal(body.branch, branch);
      assert.equal(body.sha, existing ? 'old-blob' : undefined);
      assert.equal(Buffer.from(body.content, 'base64').toString(), '# Test repository');
      return Response.json({}, { status: failCommit ? 422 : 201 });
    }
    if (u.pathname === path + '/pulls') {
      assert.equal(body.head, branch);
      assert.equal(body.base, 'release/v2');
      return failPr ? Response.json({ message: 'No commits between branches' }, { status: 422 })
        : Response.json({ html_url: 'https://github.com/owner/repo/pull/1', number: 1 }, { status: 201 });
    }
    assert.fail('Unexpected GitHub path: ' + u.pathname);
  });
  const send = (overrides = {}) => realFetch('http://127.0.0.1:' + server.address().port + '/api/export', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'test-token', owner: 'owner', repo: 'repo', readme: '# Test repository', ...overrides })
  });
  const before = mock.mock.callCount();
  assert.equal((await send({ repo: '../invalid' })).status, 400);
  assert.equal((await send({ readme: ['wrong type'] })).status, 400);
  assert.equal(mock.mock.callCount(), before);
  for (existing of [true, false]) {
    const res = await send();
    assert.equal(res.status, 200);
    assert.equal((await res.json()).prNumber, 1);
  }
  failPr = true;
  const failedPr = await send();
  assert.equal(failedPr.status, 400);
  assert.equal((await failedPr.json()).success, undefined);
  failCommit = true;
  const failedCommit = await send();
  assert.equal(failedCommit.status, 400);
  assert.deepEqual(calls.at(-1), ['PUT', path + '/contents/README.md']);
});
