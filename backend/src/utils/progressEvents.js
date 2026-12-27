/**
 * Progress Events
 * WebSocket-based progress broadcasting for long-running analyses.
 * Client connects to /ws?jobId=xxx and receives real progress updates.
 */

const { WebSocketServer } = require('ws');
const { isAllowedOrigin } = require('./corsOrigins');

const wss = new WebSocketServer({ noServer: true });

// Map of jobId -> Set of connected sockets
const clients = new Map();

wss.on('connection', (socket, req) => {
  const url = new URL(req.url, 'http://localhost');
  const jobId = url.searchParams.get('jobId');
  if (!jobId) {
    socket.close(4001, 'jobId query param required');
    return;
  }

  if (!clients.has(jobId)) clients.set(jobId, new Set());
  clients.get(jobId).add(socket);

  socket.send(JSON.stringify({ type: 'ready' }));

  socket.on('close', () => {
    const set = clients.get(jobId);
    if (set) {
      set.delete(socket);
      if (set.size === 0) clients.delete(jobId);
    }
  });
});

/**
 * Emit a progress event to all sockets subscribed to a jobId
 */
function emitProgress(jobId, message, percent) {
  const set = clients.get(jobId);
  if (!set || set.size === 0) return;
  const payload = JSON.stringify({ type: 'progress', message, percent });
  for (const socket of set) {
    if (socket.readyState === 1) {
      socket.send(payload);
    }
  }
}

/**
 * Emit a terminal event (done/failed) to all sockets subscribed to a jobId
 */
function emitStatus(jobId, status, message) {
  const set = clients.get(jobId);
  if (!set || set.size === 0) return;
  const payload = JSON.stringify({ type: 'status', status, message });
  for (const socket of set) {
    if (socket.readyState === 1) {
      socket.send(payload);
    }
  }
}

/**
 * Handle an upgrade request by attaching a WebSocket for the requested jobId
 */
function handleUpgrade(req, socket, head) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/ws' || !url.searchParams.get('jobId') || !isAllowedOrigin(req.headers.origin)) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
}

module.exports = { emitProgress, emitStatus, handleUpgrade };
