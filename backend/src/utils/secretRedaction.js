'use strict';

const SENSITIVE_PATH = /(^|\/)(\.env(?:\..*)?|\.npmrc|\.pypirc|id_rsa|id_ed25519|.*\.(?:pem|key|p12|pfx)|credentials(?:\.json)?|secrets?(?:\.json|\.ya?ml)?)$/i;

// Best-effort detection, not a general secret scanner. Preserve line numbering.
function redactSecrets(text) {
  return text
    .replace(/-----BEGIN [^-\n]*PRIVATE KEY-----[\s\S]*?-----END [^-\n]*PRIVATE KEY-----/g,
      match => '[REDACTED PRIVATE KEY]' + (match.match(/\n/g) || []).join(''))
    .replace(/\b(?:AIza[\w-]{35}|gh[pousr]_[\w]{20,}|github_pat_[\w]{20,}|gsk_[\w]{20,}|sk-[\w-]{20,}|AKIA[A-Z0-9]{16})\b/g, '[REDACTED]')
    .replace(/\beyJ[\w-]+\.eyJ[\w-]+\.[\w-]+\b/g, '[REDACTED]')
    .replace(/(\bBearer\s+)[\w.=-]{12,}/gi, '$1[REDACTED]')
    .replace(/(\b[a-z][a-z+.-]*:\/\/[^\s:/@]+:)[^\s/@]+(@)/gi, '$1[REDACTED]$2')
    .replace(/(\b[\w-]*(?:api[_-]?key|token|password|passwd|secret|access[_-]?key)\b["']?\s*[:=]\s*)(["'])([^"'\n]+)\2/gi,
      (match, prefix, quote, value) => /^(?:\$\{|<|\[REDACTED|your[_-]|example|process\.env)/i.test(value) ? match : prefix + quote + '[REDACTED]' + quote)
    .replace(/^(\s*[\w-]*(?:api[_-]?key|token|password|passwd|secret|access[_-]?key)\s*=\s*)([^\s"'#$;(),]+)[ \t]*$/gim, (match, prefix, value) => /^(?:your[_-]|example|process\.env|os\.getenv|\[REDACTED)/i.test(value) ? match : prefix + '[REDACTED]');
}

function redactData(value) {
  if (typeof value === 'string') return redactSecrets(value);
  if (Array.isArray(value)) return value.map(redactData);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, val]) => [key, redactData(val)]));
  return value;
}

module.exports = { redactSecrets, redactData, SENSITIVE_PATH };
