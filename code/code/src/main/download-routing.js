'use strict';

const fs = require('node:fs');
const path = require('node:path');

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

function storedRule(value) {
  if (!value || Object.keys(value).length !== 2 || !Object.hasOwn(value, 'extension') || !Object.hasOwn(value, 'folder')) return null;
  const extension = extensionRule(value.extension);
  const folder = value.folder;
  if (!extension || typeof folder !== 'string' || folder.length > 4096 || folder.includes('\0') || !path.isAbsolute(folder)) return null;
  return { extension, folder };
}

function routedDirectory(rule, safeFilename) {
  if (!rule || path.extname(safeFilename).slice(1).toLowerCase() !== rule.extension) return null;
  const resolved = nativeDirectory(rule.folder);
  // Do not recreate a removed directory or follow a new symlink/junction to
  // somewhere the user did not select. Unmatched/unavailable uses the default.
  return resolved && pathKey(resolved) === pathKey(rule.folder) ? resolved : null;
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

module.exports = { extensionRule, nativeDirectory, storedRule, routedDirectory, safeDownloadName, uniqueSavePath };
