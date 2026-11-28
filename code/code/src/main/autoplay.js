'use strict';

const MAX_AUTOPLAY_HOSTS = 200;
const IPV6 = /^\[[0-9a-f:.]+\]$/i;
const HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function hostnameForUrl(url) {
  if (typeof url !== 'string' || url.length > 8192) return null;
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    const host = parsed.hostname.replace(/\.$/, '').toLowerCase();
    if (IPV6.test(host)) return host;
    return host.length && host.length <= 253 && host.split('.').every(label => HOST.test(label)) ? host : null;
  } catch { return null; }
}

function normalizeAutoplayHost(raw) {
  const host = typeof raw === 'string' ? raw.trim() : '';
  if (!host || host.length > 253 || /[\s/?#@*%\\]/.test(host) || (host.includes(':') && !IPV6.test(host))) return null;
  return hostnameForUrl('https://' + host);
}

function readAutoplaySettings(settings) {
  const hosts = input => Array.isArray(input)
    ? [...new Set(input.slice(0, MAX_AUTOPLAY_HOSTS).map(normalizeAutoplayHost).filter(Boolean))]
    : [];
  const autoplayBlockedHosts = hosts(settings.autoplayBlockedHosts);
  const blocked = new Set(autoplayBlockedHosts);
  return {
    autoplayDefault: settings.autoplayDefault === 'block' ? 'block' : 'allow',
    autoplayAllowedHosts: hosts(settings.autoplayAllowedHosts).filter(host => !blocked.has(host)),
    autoplayBlockedHosts,
  };
}

function autoplayPatch(input) {
  const patch = {};
  if (Object.hasOwn(input, 'autoplayDefault')) {
    if (!['allow', 'block'].includes(input.autoplayDefault)) throw new Error('Choose an autoplay default.');
    patch.autoplayDefault = input.autoplayDefault;
  }
  for (const key of ['autoplayAllowedHosts', 'autoplayBlockedHosts']) {
    if (!Object.hasOwn(input, key)) continue;
    if (!Array.isArray(input[key]) || input[key].length > MAX_AUTOPLAY_HOSTS) {
      throw new Error('Add at most 200 host names per autoplay list.');
    }
    const hosts = input[key].map(normalizeAutoplayHost);
    if (hosts.some(host => !host)) throw new Error('Enter a host name only (such as example.com), without a path or port.');
    patch[key] = [...new Set(hosts)];
  }
  return patch;
}

function compileAutoplay(input) {
  const { autoplayDefault, autoplayAllowedHosts, autoplayBlockedHosts } = readAutoplaySettings(input);
  const allowed = new Set(autoplayAllowedHosts);
  const blocked = new Set(autoplayBlockedHosts);
  return {
    needed: autoplayDefault === 'block' || blocked.size > 0,
    holds(url) {
      const host = hostnameForUrl(url);
      return Boolean(host && (blocked.has(host) || (autoplayDefault === 'block' && !allowed.has(host))));
    },
  };
}

module.exports = { autoplayPatch, compileAutoplay, readAutoplaySettings, hostnameForUrl, normalizeAutoplayHost };
