'use strict';

// Electron's Linux "basic_text" fallback does not keep a secret in a user
// credential store. It must not be accepted as at-rest password protection.
const LINUX_KEYRINGS = new Set(['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6']);
const FORMAT = 'dex-os-credential-v1';
const MAX_USERNAME = 512;
const MAX_PASSWORD = 4096;
const MAX_ENVELOPE = 65536;

function credentialOrigin(raw) {
  if (typeof raw !== 'string' || raw.length > 8192) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.username || url.password) return null;
  if (url.protocol === 'https:') return url.origin;
  // Keep local development sign-ins usable without allowing network HTTP.
  if (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return url.origin;
  return null;
}

function scopeKey({ profileId, origin, username } = {}) {
  if (typeof profileId !== 'string' || !profileId || profileId.length > 128 ||
      typeof username !== 'string' || username.length > MAX_USERNAME ||
      !origin || credentialOrigin(origin) !== origin) return null;
  return [profileId, origin, username];
}

// This is metadata only: no vault operations are performed to construct an
// offer. An ambiguous or stale record is never chosen by array order.
function matchingLoginChoices(records, origin, identifierOnly = false) {
  const matches = new Map();
  for (const record of records) {
    if (record?.origin !== origin || record.secret?.format !== FORMAT ||
        typeof record.username !== 'string' || record.username.length > MAX_USERNAME) continue;
    if (matches.has(record.username)) matches.set(record.username, null);
    else matches.set(record.username, record);
  }
  // Cap data shared with chrome; typing an exact username still resolves a
  // match using the ordinary autofill path when this list has too many rows.
  const options = [...matches.values()].filter(record => record && (!identifierOnly || record.username));
  return options.length >= (identifierOnly ? 1 : 2) && options.length <= 50 ? options : [];
}

function createCredentialVault(safeStorage, platform = process.platform) {
  function available() {
    try {
      if (!safeStorage.isEncryptionAvailable()) return false;
      return platform !== 'linux' || LINUX_KEYRINGS.has(safeStorage.getSelectedStorageBackend());
    } catch { return false; }
  }
  function seal(scope, password) {
    const key = scopeKey(scope);
    if (!key || typeof password !== 'string' || !password || password.length > MAX_PASSWORD || !available()) return null;
    try {
      const encrypted = safeStorage.encryptString(JSON.stringify([FORMAT, ...key, password]));
      return Buffer.isBuffer(encrypted) && encrypted.length > 0 && encrypted.length <= MAX_ENVELOPE
        ? { format: FORMAT, data: encrypted.toString('base64') } : null;
    } catch { return null; }
  }
  function open(scope, secret) {
    const key = scopeKey(scope);
    if (!key || secret?.format !== FORMAT || typeof secret.data !== 'string' ||
        secret.data.length > Math.ceil(MAX_ENVELOPE / 3) * 4 || !available()) return null;
    try {
      const bytes = Buffer.from(secret.data, 'base64');
      if (!bytes.length || bytes.length > MAX_ENVELOPE || bytes.toString('base64') !== secret.data) return null;
      const a = JSON.parse(safeStorage.decryptString(bytes));
      if (!Array.isArray(a) || a.length !== 5 || a[0] !== FORMAT || !key.every((item, i) => item === a[i + 1])) return null;
      return typeof a[4] === 'string' && a[4].length > 0 && a[4].length <= MAX_PASSWORD ? a[4] : null;
    } catch { return null; }
  }
  return { available, seal, open };
}

module.exports = { credentialOrigin, createCredentialVault, matchingLoginChoices };
