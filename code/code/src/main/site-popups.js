'use strict';

const MAX_RULES = 128;

// User entries identify one whole origin, not a URL pattern or a page.
function popupRuleOrigin(raw) {
  if (typeof raw !== 'string' || raw.length > 512 ||
      !/^https?:\/\/[^/\\?#\s]+\/?$/i.test(raw.trim())) return null;
  try {
    const u = new URL(raw.trim());
    if (u.username || u.password || u.hostname.includes('*') || u.origin.length > 512) return null;
    return u.origin;
  } catch { return null; }
}

function popupBlockList(value) {
  if (!Array.isArray(value)) return new Set();
  return new Set(value.slice(0, MAX_RULES).map(popupRuleOrigin).filter(Boolean));
}

function blocksSeparatePopup(blocks, kind, openerUrl) {
  if (!blocks?.size || (kind !== 'popup' && kind !== 'popup-hidden')) return false;
  try {
    const u = new URL(openerUrl);
    return ['https:', 'http:'].includes(u.protocol) && blocks.has(u.origin);
  } catch { return false; }
}

module.exports = { MAX_RULES, popupRuleOrigin, popupBlockList, blocksSeparatePopup };
