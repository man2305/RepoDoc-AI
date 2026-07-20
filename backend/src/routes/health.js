/**
 * Health Routes
 * Handles health check endpoints
 */

const express = require('express');
const router = express.Router();

/**
 * GET /api/health
 * Returns server status
 * @returns {Object} { status: 'ok', timestamp: string }
 */
router.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

module.exports = router;