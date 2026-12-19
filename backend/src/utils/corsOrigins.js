'use strict';

// Only explicitly allowed frontends may call cookie-capable API endpoints.
// Keep the original CORS_ORIGIN setting intact; include the official Render frontend.
const OFFICIAL_FRONTEND = 'https://repodoc-ai-frontend.onrender.com';

function isAllowedOrigin(origin, configured = process.env.CORS_ORIGIN || 'http://localhost:5173') {
  if (!origin) return true; // server-to-server and direct API calls
  if (typeof origin !== 'string') return false;
  try {
    const url = new URL(origin);
    if (url.origin !== origin) return false;
    const configuredOrigins = new Set(configured.split(',').map(s => s.trim()).filter(Boolean));
    configuredOrigins.add(OFFICIAL_FRONTEND);
    return configuredOrigins.has(origin);
  } catch {
    return false;
  }
}

module.exports = { isAllowedOrigin, OFFICIAL_FRONTEND };
