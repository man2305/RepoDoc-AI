'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { WebSocket } = require('ws');
const { handleUpgrade, emitProgress } = require('../src/utils/progressEvents');

test('progress socket accepts only its intended path, job and allowed origin', async t => {
  const server = http.createServer();
  server.on('upgrade', handleUpgrade);
  server.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'ws://127.0.0.1:' + server.address().port;
  for (const [path, origin] of [['/other?jobId=j', 'http://localhost:5173'], ['/ws', 'http://localhost:5173'], ['/ws?jobId=j', 'https://not-allowed.invalid']]) {
    const ws = new WebSocket(base + path, { origin });
    await new Promise((resolve, reject) => {
      ws.once('error', resolve);
      ws.once('open', () => { ws.close(); reject(Error('Unexpected connection')); });
    });
  }
  const ws = new WebSocket(base + '/ws?jobId=j', { origin: 'https://repo-doc-ai.vercel.app' });
  const ready = await new Promise((resolve, reject) => { ws.once('message', data => resolve(JSON.parse(data))); ws.once('error', reject); });
  assert.equal(ready.type, 'ready');
  const receive = new Promise(resolve => ws.once('message', data => resolve(JSON.parse(data))));
  emitProgress('j', 'Scanning', 25);
  assert.deepEqual(await receive, { type: 'progress', message: 'Scanning', percent: 25 });
  ws.close();
  await new Promise(resolve => ws.once('close', resolve));
});
