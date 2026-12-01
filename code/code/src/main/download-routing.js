'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isIP } = require('node:net');

const MAX_RULES = 20;

function extensionRule(value) {
  if (typeof value !== 'string' || value.length > 24) return null;
  const clean = value.trim().toLowerCase().replace(/^\./, '');
  return /^[a-z0-9]{1,12}$/.test(clean) ? clean : null;
}

function nativeDirectory(folder) {
  if (typeof folder !== 'string' || folder.length > 4096 || folder.includes('\0') || !path.isAbsolute(folder)) return null;
  try {
    const resolved = fs.realpathSync.native(folder);
    if (!fs.statSync(resolved).isDirectory()) return null;
    fs.accessSync(resolved, fs.constants.W_OK);
    return resolved;
  } catch { return null; }
}

const pathKey = (p) => process.platform === 'win32' ? p.toLowerCase() : p;

function webHost(value) {
  if (typeof value !== 'string' || value.length > 8192) return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (isIP(host.replace(/^\[|\]$/g, ''))) return host;
    if (host.length > 253 || !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
    return host === 'localhost' || host.includes('.') ? host : null;
  } catch { return null; }
}

function ruleMatch(kind, value) {
  if (kind === 'extension') return extensionRule(value);
  if (kind !== 'site' || typeof value !== 'string' || value.length > 512) return null;
  const input = value.trim();
  if (!input || /[\\\s]/.test(input) || /^\/\//.test(input)) return null;
  return webHost(/^https?:\/\//i.test(input) ? input : 'https://' + input);
}

function ruleKey(rule) {
  return rule.site ? 'site:' + rule.site : 'extension:' + rule.extension;
}

function storedRule(value) {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2 || !Object.hasOwn(value, 'folder')) return null;
  const kind = Object.hasOwn(value, 'extension') ? 'extension' : 'site';
  if (!Object.hasOwn(value, kind)) return null;
  const match = ruleMatch(kind, value[kind]);
  const folder = value.folder;
  if (!match || typeof folder !== 'string' || folder.length > 4096 || folder.includes('\0') || !path.isAbsolute(folder)) return null;
  return { [kind]: match, folder };
}

// Accept the old single-rule record without changing its file on read.
function storedRules(value) {
  const source = Array.isArray(value) ? value.slice(0, MAX_RULES) : [value];
  const rules = [];
  const seen = new Set();
  for (const entry of source) {
    const rule = storedRule(entry);
    if (!rule) continue;
    const key = ruleKey(rule);
    if (!seen.has(key)) {
      rules.push(rule);
      seen.add(key);
    }
  }
  return rules;
}

function matchingRule(rules, safeFilename, initiator, finalUrl) {
  const extension = path.extname(safeFilename).slice(1).toLowerCase();
  let hosts;
  return rules.find(rule => {
    if (!rule.site) return rule.extension === extension;
    hosts ??= [webHost(initiator), webHost(finalUrl)].filter(Boolean);
    const exactOnly = rule.site === 'localhost' || Boolean(isIP(rule.site.replace(/^\[|\]$/g, '')));
    return hosts.some(host => host === rule.site || (!exactOnly && host.endsWith('.' + rule.site)));
  });
}

function upsertRule(rules, rule) {
  const key = ruleKey(rule);
  const existing = rules.findIndex(entry => ruleKey(entry) === key);
  if (existing < 0) return rules.length < MAX_RULES ? [...rules, rule] : null;
  return rules.map((entry, index) => index === existing ? rule : entry);
}

function moveRule(rules, key, delta) {
  if (delta !== -1 && delta !== 1) return rules;
  const from = rules.findIndex(rule => ruleKey(rule) === key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= rules.length) return rules;
  const next = rules.slice();
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

function approvedDirectory(rule) {
  if (!rule) return null;
  const resolved = nativeDirectory(rule.folder);
  // Do not recreate a removed directory or follow a new symlink/junction to
  // somewhere the user did not select. Unmatched/unavailable uses the default.
  return resolved && pathKey(resolved) === pathKey(rule.folder) ? resolved : null;
}

function routedDirectory(rules, safeFilename, initiator, finalUrl) {
  return approvedDirectory(matchingRule(rules, safeFilename, initiator, finalUrl));
}

function safeDownloadName(value) {
  let name = path.win32.basename(path.posix.basename(String(value || '').trim()));
  name = name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 180).replace(/[. ]+$/, '');
  if (/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?: *\.|$)/i.test(name)) name = '_' + name;
  return name || 'download';
}

function uniqueSavePath(dir, safeFilename, running) {
  const ext = path.extname(safeFilename);
  const stem = path.basename(safeFilename, ext);
  const taken = new Set(running.map(p => pathKey(path.resolve(p))));
  for (let n = 0; n <= 1000; n++) {
    const candidate = path.join(dir, n ? `${stem} (${n})${ext}` : safeFilename);
    if (taken.has(pathKey(path.resolve(candidate)))) continue;
    try { fs.lstatSync(candidate); } catch (err) {
      // Dangling symlinks or inaccessible files are not available slots.
      if (err.code === 'ENOENT') return candidate;
      return null;
    }
  }
  return null;
}

module.exports = { MAX_RULES, extensionRule, ruleMatch, ruleKey, nativeDirectory, storedRule, storedRules, matchingRule, upsertRule, moveRule, approvedDirectory, routedDirectory, safeDownloadName, uniqueSavePath };
