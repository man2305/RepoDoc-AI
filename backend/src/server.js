/**
 * RepoDoc AI - Backend Server
 * Main entry point for the Express server
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const http = require('http');
const healthRoutes = require('./routes/health');
const analyzeRoutes = require('./routes/analyze');
const chatRoutes = require('./routes/chat');
const exportRoutes = require('./routes/export');
const { handleUpgrade } = require('./utils/progressEvents');

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err.message);
});
process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err?.message || err);
});

// Ensure temp directories exist
const tempDir = path.join(__dirname, '../temp');
const uploadsDir = path.join(tempDir, 'uploads');
if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors({
  origin: (origin, callback) => {
    const { isAllowedOrigin } = require('./utils/corsOrigins');
    if (isAllowedOrigin(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Routes
app.use('/api', healthRoutes);
app.use('/api', analyzeRoutes);
app.use('/api', chatRoutes);
app.use('/api', exportRoutes);

// Multer error handling
app.use((err, req, res, next) => {
  if (err instanceof require('multer').MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: 'File too large',
        message: `Maximum file size is ${process.env.MAX_UPLOAD_SIZE_MB || 50}MB`
      });
    }
    return res.status(400).json({
      error: 'Upload error',
      message: err.message
    });
  }
  next(err);
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    error: 'Internal server error',
    message: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

// Start server
const server = http.createServer(app);
server.on('upgrade', handleUpgrade);

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  // Optional single-shot diagnostics: never expose connection strings or API keys.
  if (process.env.RAG_STARTUP_CHECK === '1') {
    const { enabled, verifyConnectivity } = require('./services/codebaseStore');
    if (!enabled()) {
      console.warn('RAG startup check skipped: required environment variables are absent.');
    } else {
      verifyConnectivity().then(() => {
        console.info('RAG startup check passed: Atlas and Gemini embeddings are reachable.');
      }).catch(err => {
        const status = /Embedding API error (\d+)/.exec(String(err.message))?.[1];
        console.warn('RAG startup check failed:', status ? 'Gemini embedding API HTTP ' + status : err.name);
      });
    }
  }
});

// Graceful shutdown
process.on('SIGTERM', () => {
  process.exit(0);
});
process.on('SIGINT', () => {
  process.exit(0);
});

module.exports = app;
