'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { launchDexerion } = require('./app');

test('multiple file type rules retain legacy choices, avoid collisions, and stay isolated per account', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-download-route-'));
  const profile = path.join(root, 'profile');
  const normal = path.join(root, 'Default downloads');
  const routed = path.join(root, 'Chosen destination');
  const moved = path.join(root, 'Moved folder');
  const routedText = path.join(root, 'Text destination');
  const elsewhere = path.join(root, 'Not approved');
  for (const folder of [profile, normal, routed, routedText, elsewhere]) fs.mkdirSync(folder);
  const approved = fs.realpathSync.native(routed);
  const approvedText = fs.realpathSync.native(routedText);
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
    downloadDir: normal, onboardingDecision: 'finished', restoreSession: true, welcomeDaily: false,
  }));
  fs.writeFileSync(path.join(routed, 'submitted.PDF'), 'already present');
  const held = new Set();
  const requested = new Set();
  const heldStart = 'fixture data\n'.repeat(2048);
  const heldEnd = 'file complete';
  const server = http.createServer((req, res) => {
    requested.add(req.url);
    if (req.url === '/page') {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><title>Downloads fixture</title>');
      return;
    }
    const filename = req.url.startsWith('/notes') ? 'notes.txt' : 'submitted.PDF';
    const streaming = req.url.startsWith('/held');
    const body = streaming ? heldStart+heldEnd : 'file ' + req.url;
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="'+filename+'"',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': Buffer.byteLength(body),
    });
    if (streaming) {
      held.add(res);
      res.on('close', () => held.delete(res));
      res.write(heldStart);
    } else res.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const settings = 'dexerion://settings';
  let run;
  const invoke = (win, name, ...args) => win.evaluate(([n, a]) => window.dexerion.invoke(n, ...a), [name, args]);
  const state = win => invoke(win, 'dex:get-state');
  const file = id => path.join(profile, 'Accounts', id, 'download-rule.json');
  const legacy = { extension: 'pdf', folder: approved };
  const textRule = { extension: 'txt', folder: approvedText };
  fs.mkdirSync(path.dirname(file('default')), { recursive: true });
  fs.writeFileSync(file('default'), JSON.stringify(legacy));
  const page = (url, script, defaultAccount = true) => run.app.evaluate(({ webContents, session }, [url, script, defaultAccount]) => {
    const wc = webContents.getAllWebContents().find(wc => wc.getURL() === url && (wc.session === session.defaultSession) === defaultAccount);
    return wc ? wc.executeJavaScript(script) : null;
  }, [url, script, defaultAccount]);
  const setting = (source, defaultAccount = true) => page(settings, source, defaultAccount);
  async function accountWindow(id) {
    let found;
    await expect.poll(async () => {
      for (const win of run.app.windows().filter(w => !w.isClosed() && w.url().includes('shell.html'))) {
        const s = await state(win).catch(() => null);
        if (s?.account.id === id && s.active) { found = win; return true; }
      }
      return false;
    }).toBe(true);
    return found;
  }
  async function showSettings(win, builtin = true) {
    const tab = (await state(win)).tabs.find(t => t.url === settings);
    if (tab) await invoke(win, 'dex:activate-tab', tab.id);
    else await invoke(win, 'dex:new-tab', settings, false);
    await expect.poll(() => setting('document.getElementById("download-rule-ext")?.disabled', builtin)).toBe(false);
  }
  async function download(win, relative) {
    await invoke(win, 'dex:start-download', base + relative);
  }
  async function records(win, relatives, state) {
    let rows;
    await expect.poll(async () => {
      const all = await invoke(win, 'dex:downloads');
      rows = relatives.map(relative => all.find(d => d.url === base + relative));
      return rows.map((row, index) => row?.state || (requested.has(relatives[index]) ? 'request received, no item' : 'no request'));
    }).toEqual(relatives.map(() => state));
    return rows;
  }
  try {
    run = await launchDexerion({ attempts: 1, profile });
    const win = await accountWindow('default');
    await showSettings(win);
    expect(await setting('window.dexerion.invoke("dex:download-rule")')).toEqual([legacy]);
    expect(await setting('document.querySelector("#download-rule-current span").textContent')).toBe('.pdf → ' + approved);
    expect(JSON.parse(fs.readFileSync(file('default'), 'utf8'))).toEqual(legacy);

    // Use the real app handler and native dialog contract on each OS. Only
    // selection is simulated; no API can pass a destination into the handler.
    await run.app.evaluate(({ dialog }, location) => {
      globalThis.routingFixtureDialogs = [];
      dialog.showOpenDialog = async (owner, options) => {
        globalThis.routingFixtureDialogs.push({ owner: owner.webContents.getURL(), options });
        if (options.title.endsWith('.csv')) return { canceled: true, filePaths: [] };
        return { canceled: false, filePaths: [location] };
      };
    }, approvedText);
    expect(await setting('window.dexerion.invoke("dex:download-rule-choose",{extension:"pdf",folder:"/arbitrary"}).then(()=>false,()=>true)')).toBe(true);
    await setting(`(() => {
      document.querySelector('#download-rule-ext').value = '.TXT';
      document.querySelector('#download-rule-choose').click();
    })()`);
    await expect.poll(() => setting('document.querySelector("#download-rule-status").textContent')).toBe('Download rule saved.');
    expect(JSON.parse(fs.readFileSync(file('default'), 'utf8'))).toEqual([legacy, textRule]);
    expect(await setting('Array.from(document.querySelectorAll("#download-rule-current span"), n=>n.textContent)'))
      .toEqual(['.pdf → '+approved, '.txt → '+approvedText]);
    await setting(`(() => {
      document.querySelector('#download-rule-ext').value = 'csv';
      document.querySelector('#download-rule-choose').click();
    })()`);
    await expect.poll(() => setting('document.querySelector("#download-rule-status").textContent')).toBe('No change.');
    expect(await setting('window.dexerion.invoke("dex:download-rule")')).toEqual([legacy, textRule]);
    const dialogs = await run.app.evaluate(() => globalThis.routingFixtureDialogs);
    expect(dialogs.map(d => d.options.title)).toEqual(['Choose a download folder for .txt', 'Choose a download folder for .csv']);
    expect(dialogs.every(d => d.owner.includes('shell.html') && d.options.properties.join() === 'openDirectory')).toBe(true);

    await invoke(win, 'dex:new-tab', base + '/page', false);
    await expect.poll(() => page(base + '/page', 'document.readyState')).toBe('complete');
    expect(await page(base + '/page', 'window.dexerion.invoke("dex:download-rule").then(()=>false,()=>true)')).toBe(true);
    expect(await invoke(win, 'dex:download-rule').then(() => false, () => true)).toBe(true);
    await download(win, '/held-1');
    await records(win, ['/held-1'], 'progressing');
    await download(win, '/held-2');
    const pending = await records(win, ['/held-1', '/held-2'], 'progressing');
    expect(pending.map(rec => rec.path)).toEqual([path.join(approved, 'submitted (1).PDF'), path.join(approved, 'submitted (2).PDF')]);
    for (const res of held) res.end(heldEnd);
    await records(win, ['/held-1', '/held-2'], 'completed');
    expect(fs.readFileSync(path.join(routed, 'submitted.PDF'), 'utf8')).toBe('already present');
    expect(fs.readFileSync(pending[1].path, 'utf8')).toBe(heldStart+heldEnd);
    await download(win, '/notes');
    const [notes] = await records(win, ['/notes'], 'completed');
    expect(notes.path).toBe(path.join(approvedText, 'notes.txt'));

    const other = await invoke(win, 'dex:account-create', { name: 'Download rule isolation fixture' });
    await invoke(win, 'dex:account-switch', other.id);
    const otherWindow = await accountWindow(other.id);
    await showSettings(otherWindow, false);
    expect(await setting('window.dexerion.invoke("dex:download-rule")', false)).toEqual([]);
    await download(otherWindow, '/second-account');
    const [second] = await records(otherWindow, ['/second-account'], 'completed');
    expect(second.path).toBe(path.join(fs.realpathSync.native(normal), 'submitted.PDF'));
    expect(fs.existsSync(file(other.id))).toBe(false);

    await run.app.close();
    run = null;
    // Hosted runners can lose the Electron attach handshake after the app
    // has booted. Retry only that launch, reusing the directory whose saved
    // routing and account state the assertions below must still verify.
    run = await launchDexerion({ attempts: 2, profile });
    const restarted = await accountWindow('default');
    await showSettings(restarted);
    expect(await setting('window.dexerion.invoke("dex:download-rule")')).toEqual([legacy, textRule]);
    fs.renameSync(routed, moved);
    fs.symlinkSync(elsewhere, routed, process.platform === 'win32' ? 'junction' : 'dir');
    await download(restarted, '/redirected-folder');
    const [fallback] = await records(restarted, ['/redirected-folder'], 'completed');
    expect(fallback.path).toBe(path.join(fs.realpathSync.native(normal), 'submitted (1).PDF'));
    expect(fs.readdirSync(elsewhere)).toEqual([]);

    await showSettings(restarted);
    await setting(`document.querySelector('[aria-label="Remove .txt rule"]').click()`);
    await expect.poll(() => setting('document.querySelector("#download-rule-status").textContent')).toBe('Download rule removed.');
    expect(JSON.parse(fs.readFileSync(file('default'), 'utf8'))).toEqual([legacy]);
    await download(restarted, '/notes-after-removal');
    const [removed] = await records(restarted, ['/notes-after-removal'], 'completed');
    expect(removed.path).toBe(path.join(fs.realpathSync.native(normal), 'notes.txt'));
  } finally {
    for (const res of held) res.destroy();
    try { if (run) await run.app.close(); }
    finally {
      await new Promise(resolve => server.close(resolve));
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
});
