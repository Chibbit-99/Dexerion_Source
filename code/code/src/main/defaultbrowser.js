// Windows default-browser registration (HKCU only — no admin needed).
// Writes the ProgId + StartMenuInternet client + RegisteredApplications
// keys that make Dexerion appear in Settings > Apps > Default apps as a
// real browser. Windows 10/11 deliberately block apps from flipping the
// UserChoice themselves, so "make default" = ensure registration, then open
// the Default apps page for the user to pick Dexerion.
const { execFile } = require('child_process');

const PROG_ID = 'DexerionHTML';
const CLIENT = 'Dexerion';

function reg(args) {
  return new Promise((resolve, reject) => {
    execFile('reg.exe', args, { windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error('reg ' + args[0] + ' failed: ' + ((stderr || '').trim() || err.message)));
      else resolve(stdout || '');
    });
  });
}

function registrationEntries(exePath) {
  if (!exePath) throw new Error('no exe path');
  const id = `HKCU\\Software\\Classes\\${PROG_ID}`;
  const cli = `HKCU\\Software\\Clients\\StartMenuInternet\\${CLIENT}`;
  const cap = cli + '\\Capabilities';
  return [
    [id, '', 'Dexerion HTML Document'],
    [id + '\\DefaultIcon', '', `"${exePath}",0`],
    [id + '\\shell\\open\\command', '', `"${exePath}" "%1"`],
    [cli, '', CLIENT],
    [cli + '\\DefaultIcon', '', `"${exePath}",0`],
    [cli + '\\shell\\open\\command', '', `"${exePath}"`],
    [cap, 'ApplicationName', CLIENT],
    [cap, 'ApplicationDescription', 'Dexerion — standalone Chromium-based desktop web browser.'],
    [cap, 'ApplicationIcon', `"${exePath}",0`],
    ...['http', 'https'].map(scheme => [cap + '\\URLAssociations', scheme, PROG_ID]),
    ...['.htm', '.html', '.xhtml'].map(ext => [cap + '\\FileAssociations', ext, PROG_ID]),
    [cap + '\\StartMenu', 'StartMenuInternet', CLIENT],
    ['HKCU\\Software\\RegisteredApplications', CLIENT, `Software\\Clients\\StartMenuInternet\\${CLIENT}\\Capabilities`],
  ];
}

// These entries are compiled from the fixed manifest above, never pathname-
// derived keys. A .reg import is one subprocess instead of one per value.
function encodeRegistration(entries) {
  const quote = value => {
    if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value) || value.length > 33000) {
      throw new Error('Cannot safely represent registry value');
    }
    return '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"';
  };
  let body = '\ufeffWindows Registry Editor Version 5.00\r\n';
  let previous = '';
  for (const [key, name, data] of entries) {
    if (key !== previous) {
      body += '\r\n[HKEY_CURRENT_USER' + key.slice('HKCU'.length) + ']\r\n';
      previous = key;
    }
    body += (name ? quote(name) : '@') + '=' + quote(data) + '\r\n';
  }
  if (body.length > 262144) throw new Error('Registry import exceeds its fixed budget');
  return Buffer.from(body + '\r\n', 'utf16le');
}

async function writeBrowserRegistration(exePath, runReg) {
  const entries = registrationEntries(exePath);
  try {
    const payload = encodeRegistration(entries);
    const fs = require('node:fs/promises');
    const path = require('node:path');
    const dir = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'dexerion-reg-'));
    try {
      const file = path.join(dir, 'browser.reg');
      await fs.writeFile(file, payload, { flag: 'wx', mode: 0o600 });
      await runReg(['import', file]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 25 }).catch(() => {});
    }
  } catch {
    // Policies or restricted temporary storage can deny importing files.
    // Repeat the same writes with the already-supported sequential path.
    for (const [key, name, data] of entries) {
      await runReg(['add', key, ...(name ? ['/v', name] : ['/ve']), '/t', 'REG_SZ', '/d', data, '/f']);
    }
  }
  return true;
}

async function registerBrowser(exePath) {
  if (process.platform !== 'win32') throw new Error('Windows only');
  return writeBrowserRegistration(exePath, reg);
}

async function queryUserChoiceProgId(scheme) {
  try {
    const out = await reg(['query',
      `HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\${scheme}\\UserChoice`,
      '/v', 'ProgId']);
    const m = out.match(/ProgId\s+REG_SZ\s+([^\r\n]+)/);
    return m ? m[1].trim() : '';
  } catch {
    return '';
  }
}

async function defaultStatus() {
  if (process.platform !== 'win32') return { supported: false, registered: false, isDefault: false, platform: process.platform };
  let registered = false;
  try {
    const out = await reg(['query',
      `HKCU\\Software\\Clients\\StartMenuInternet\\${CLIENT}\\Capabilities`, '/v', 'ApplicationName']);
    registered = /dexerion/i.test(out);
  } catch {
    registered = false;
  }
  const http = await queryUserChoiceProgId('http');
  const https = await queryUserChoiceProgId('https');
  return { supported: true, registered, http, https, isDefault: http === PROG_ID && https === PROG_ID };
}

// CLI arguments that look like pages: invoked with a link/file when
// Dexerion is the default browser (or "open with"). Skips flags.
function findLaunchUrls(argv) {
  const fs = require('node:fs');
  const { pathToFileURL } = require('node:url');
  const urls = [];
  for (const a of (argv || []).slice(1)) {
    if (urls.length === 100) break;
    if (!a || a.startsWith('-')) continue;
    if (/^(?:https?|file):\/\//i.test(a)) {
      try { urls.push(new URL(a).href); } catch {}
      continue;
    }
    if (/\.html?$/i.test(a)) {
      try {
        if (fs.statSync(a).isFile()) urls.push(pathToFileURL(a).href);
      } catch {}
    }
  }
  return urls;
}

module.exports = { registerBrowser, defaultStatus, findLaunchUrls, PROG_ID, writeBrowserRegistration };
