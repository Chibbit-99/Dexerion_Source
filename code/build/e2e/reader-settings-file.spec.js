'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { launchDexerion } = require('./app');

test('Reader backup uses the native file choice and only changes the current browsing account', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-reader-settings-'));
  const profile = path.join(root, 'profile');
  fs.mkdirSync(profile);
  const shared = path.join(profile, 'settings.json');
  fs.writeFileSync(shared, JSON.stringify({
    onboardingDecision: 'finished', restoreSession: true, welcomeDaily: false, theme: 'dark', accent: '#663399',
  }));
  const original = { theme: 'dark', size: 'large', spacing: 'relaxed', width: 'narrow' };
  const isolated = { theme: 'light', size: 'small', spacing: 'tight', width: 'wide' };
  const change = { size: 'larger' };
  const expected = { ...original, ...change };
  const prefsPath = id => path.join(profile, 'Accounts', id, 'reader-appearance.json');
  const seed = (id, prefs) => {
    fs.mkdirSync(path.dirname(prefsPath(id)), { recursive: true });
    fs.writeFileSync(prefsPath(id), JSON.stringify(prefs));
  };
  const readFile = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const file = path.join(root, 'backup.json');
  const backup = reader => ({ kind: 'dexerion-reader-appearance', version: 1, reader });
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><title>Reserve field notes</title><main><article><h1>Reserve field notes</h1>' +
      '<p>A wombat crossed the gravel path by the campground, then disappeared under a stringybark tree.</p>' +
      '<p>The next track follows the ridgeline, with a long view of the hills and the spring down in the valley.</p>' +
      '<p>Field observers write their measurements in a notebook and collect photographs of flowers.</p>' +
      '</article></main>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const settings = 'dexerion://settings';
  let run;
  const invoke = (win, name, ...args) => win.evaluate(([ch, values]) => window.dexerion.invoke(ch, ...values), [name, args]);
  const state = win => invoke(win, 'dex:get-state');
  const active = async win => {
    const data = await state(win);
    return data.tabs.find(t => t.id === data.active)?.url;
  };
  const execute = (target, script) => run.app.evaluate(({ webContents }, [target, script]) => {
    const wc = webContents.getAllWebContents().find(w => w.getURL() === target);
    return wc ? wc.executeJavaScript(script) : null;
  }, [target, script]);
  const appearance = url => execute(url, '(() => {' +
    'if (document.querySelector("#reader-appearance")?.disabled !== false) return null;' +
    'const {readerTheme:theme,readerSize:size,readerSpacing:spacing,readerWidth:width}=document.documentElement.dataset;' +
    'return { theme, size, spacing, width };})()');
  async function visit(win, url) {
    await invoke(win, 'dex:new-tab', url, false);
    await expect.poll(() => execute(url, 'document.readyState')).toBe('complete');
    await expect.poll(() => active(win)).toBe(url);
  }
  async function openReader(win, route) {
    await visit(win, base + route);
    expect(await invoke(win, 'dex:browser-command', 'reader')).toMatchObject({ ok: true });
    await expect.poll(() => active(win)).toMatch(/^dexerion:\/\/reader\//);
    const url = await active(win);
    await expect.poll(() => appearance(url)).not.toBeNull();
    return url;
  }
  async function windowFor(accountId) {
    let found;
    await expect.poll(async () => {
      for (const win of run.app.windows().filter(w => !w.isClosed() && w.url().includes('shell.html'))) {
        const data = await state(win).catch(() => null);
        if (data?.account.id === accountId && data.active) { found = win; return true; }
      }
      return false;
    }).toBe(true);
    return found;
  }
  const cancel = value => run.app.evaluate((_electron, value) => { globalThis.readerBackupCancel = value; }, value);
  async function click(action, expected) {
    await execute(settings, 'document.getElementById("reader-settings-' + action + '").click()');
    await expect.poll(() => execute(settings, 'document.getElementById("reader-settings-status").textContent')).toContain(expected);
  }

  try {
    seed('default', original);
    run = await launchDexerion({ attempts: 1, profile });
    const normal = await windowFor('default');
    const other = await invoke(normal, 'dex:account-create', { name: 'Separate Reader settings' });
    seed(other.id, isolated);
    await invoke(normal, 'dex:account-switch', other.id);
    const second = await windowFor(other.id);
    const otherReader = await openReader(second, '/separate');
    expect(await appearance(otherReader)).toEqual(isolated);
    const reader = await openReader(normal, '/original');
    expect(await appearance(reader)).toEqual(original);

    // Simulate only the choice that Electron would receive from the OS.
    await run.app.evaluate(({ dialog }, nativePath) => {
      globalThis.readerBackupDialogs = [];
      const record = (kind, owner, options) => globalThis.readerBackupDialogs.push([kind, owner.webContents.getURL(), options]);
      dialog.showSaveDialog = async (owner, options) => {
        record('save', owner, options);
        return globalThis.readerBackupCancel ? { canceled: true } : { canceled: false, filePath: nativePath };
      };
      dialog.showOpenDialog = async (owner, options) => {
        record('open', owner, options);
        return globalThis.readerBackupCancel ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [nativePath] };
      };
    }, file);
    const denied = 'window.dexerion.invoke("dex:reader-settings-file","export").then(()=>false,()=>true)';
    expect(await execute(reader, denied)).toBe(true);
    await visit(second, base + '/untrusted');
    expect(await execute(base + '/untrusted', denied)).toBe(true);
    expect(await normal.evaluate(denied)).toBe(true);
    await visit(normal, settings);
    expect(await execute(settings, 'window.dexerion.invoke("dex:reader-settings-file","export",{path:"other.json"}).then(()=>false,()=>true)')).toBe(true);

    await cancel(true);
    await click('export', 'No changes made.');
    expect(fs.existsSync(file)).toBe(false);
    await click('import', 'No changes made.');
    expect(readFile(prefsPath('default'))).toEqual(original);

    await cancel(false);
    await click('export', 'Reader appearance exported.');
    expect(readFile(file)).toEqual(backup(original));

    fs.writeFileSync(file, JSON.stringify(backup({ theme: 'light', apiKey: 'not allowed' })));
    await click('import', 'Nothing changed.');
    expect(readFile(prefsPath('default'))).toEqual(original);
    expect(await appearance(reader)).toEqual(original);

    fs.writeFileSync(file, JSON.stringify(backup(change)));
    await click('import', 'Reader appearance imported for this profile.');
    expect(readFile(prefsPath('default'))).toEqual(expected);
    await expect.poll(() => appearance(reader)).toEqual(expected);
    expect(await appearance(otherReader)).toEqual(isolated);
    expect(readFile(prefsPath(other.id))).toEqual(isolated);
    expect(readFile(shared)).toMatchObject({ theme: 'dark', accent: '#663399' });

    const dialogs = await run.app.evaluate(() => globalThis.readerBackupDialogs);
    expect(dialogs.map(([kind]) => kind)).toEqual(['save', 'open', 'save', 'open', 'open']);
    for (const [, owner, options] of dialogs) {
      expect(owner).toContain('shell.html');
      expect(options.filters).toEqual([{ name: 'Dexerion Reader settings', extensions: ['json'] }]);
    }
    expect(dialogs[0][2].defaultPath).toBe('dexerion-reader-appearance.json');
    expect(dialogs[1][2].properties).toEqual(['openFile']);
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
});
