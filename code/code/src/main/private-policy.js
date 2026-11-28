'use strict';

// The private browser has no internal protocols. Typed web addresses and
// explicit search submissions are the only entries into its page views.
function canNavigatePrivate(value, frame = true) {
  if (typeof value !== 'string' || value.length > 8192) return false;
  if (value === 'about:blank' || (!frame && /^(?:about:srcdoc|data:|blob:)/i.test(value))) return true;
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password;
  } catch { return false; }
}

const SEARCH = {
  google: 'https://www.google.com/search?q=',
  bing: 'https://www.bing.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
};

function resolvePrivateAddress(value, engine = 'duckduckgo') {
  if (typeof value !== 'string' || value.length > 8192) return null;
  const text = value.trim();
  if (!text) return null;
  if (canNavigatePrivate(text)) return new URL(text).href;
  if (/^(?:[\w-]+(?:\.[\w-]+)+|localhost)(?::\d+)?(?:[/?#]\S*)?$/i.test(text)) {
    const address = 'https://' + text;
    return canNavigatePrivate(address) ? new URL(address).href : null;
  }
  // Do not pass forbidden protocols, full file paths or malformed URLs to a
  // search provider. They are rejected locally rather than sent elsewhere.
  if (/^[a-z][a-z\d+.-]*:/i.test(text) || /^(?:\/|\\|~\/)/.test(text)) return null;
  return (Object.hasOwn(SEARCH, engine) ? SEARCH[engine] : SEARCH.duckduckgo) + encodeURIComponent(text);
}

module.exports = { canNavigatePrivate, resolvePrivateAddress };
