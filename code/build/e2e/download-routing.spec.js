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

test('website and extension rules share an order and use the real download hosts', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-site-download-'));
  const profile = path.join(root, 'profile');
  const defaultDir = path.join(root, 'Default');
  const pdfDir = path.join(root, 'PDFs');
  const siteDir = path.join(root, 'Website');
  for (const dir of [profile, defaultDir, pdfDir, siteDir]) fs.mkdirSync(dir);
  const [regular, pdf, site] = [defaultDir, pdfDir, siteDir].map(p => fs.realpathSync.native(p));
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
    downloadDir: regular, onboardingDecision: 'finished', restoreSession: true, welcomeDaily: false,
  }));
  const host = name => 'http://' + name + ':' + server.address().port;
  const portal = () => host('portal.fixture.test') + '/portal';
  const frameUrl = () => host('team.rules.fixture.test') + '/frame';
  const direct = () => host('files.other.fixture.test');
  const final = () => host('files.rules.fixture.test');
  const lookalike = () => host('notrules.fixture.test');
  const file = path.join(profile, 'Accounts', 'default', 'download-rule.json');
  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.url === '/portal' || req.url === '/frame') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(req.url === '/portal' ? '<!doctype html><iframe src="' + frameUrl() + '"></iframe>' :
        '<!doctype html><a href="' + direct() + '/from-frame">Download</a>');
      return;
    }
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: final() + '/after-redirect' });
      res.end();
      return;
    }
    if (!['/from-frame', '/first-type', '/after-redirect', '/lookalike', '/missing', '/restored'].includes(req.url)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="' + req.url.slice(1) + '.pdf"',
    });
    res.end('fixture download');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const settings = 'dexerion://settings';
  const args = ['--host-resolver-rules=MAP *.fixture.test 127.0.0.1', '--no-proxy-server'];
  let run;
  const invoke = (name, ...data) => run.win.evaluate(([n, a]) => window.dexerion.invoke(n, ...a), [name, data]);
  const page = (url, source) => run.app.evaluate(({ webContents }, [url, source]) => {
    const wc = webContents.getAllWebContents().find(item => item.getURL() === url);
    return wc ? wc.executeJavaScript(source) : null;
  }, [url, source]);
  const status = expectText => expect.poll(() => page(settings, 'document.getElementById("download-rule-status")?.textContent')).toBe(expectText);
  async function verifyDownload(url, dir, filename) {
    let found;
    await expect.poll(async () => {
      found = (await invoke('dex:downloads')).find(d => d.url === url);
      return found?.state;
    }).toBe('completed');
    expect(found.path).toBe(path.join(dir, filename));
    expect(fs.readFileSync(found.path, 'utf8')).toBe('fixture download');
  }
  try {
    run = await launchDexerion({ attempts: 2, profile, args });
    await invoke('dex:new-tab', settings, false);
    await expect.poll(() => page(settings, 'document.getElementById("download-rule-ext")?.disabled')).toBe(false);
    await run.app.evaluate(({ dialog }, [pdf, site]) => {
      dialog.showOpenDialog = async (_owner, options) => ({
        canceled: false, filePaths: [options.title.endsWith('.pdf') ? pdf : site],
      });
    }, [pdf, site]);
    await page(settings, `(() => {
      document.getElementById('download-rule-ext').value='pdf';
      document.getElementById('download-rule-choose').click();
    })()`);
    await status('Download rule saved.');
    await page(settings, `(() => {
      const kind=document.getElementById('download-rule-kind');
      kind.value='site';
      kind.dispatchEvent(new Event('change'));
      document.getElementById('download-rule-ext').value='https://rules.fixture.test/files';
      document.getElementById('download-rule-choose').click();
    })()`);
    await status('Download rule saved.');
    const fileRule = { extension: 'pdf', folder: pdf };
    const siteRule = { site: 'rules.fixture.test', folder: site };
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual([fileRule, siteRule]);
    await invoke('dex:start-download', final() + '/first-type');
    await verifyDownload(final() + '/first-type', pdf, 'first-type.pdf');

    await page(settings, 'document.querySelector(\'[aria-label="Move up rules.fixture.test rule"]\').click()');
    await status('Download rules reordered.');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual([siteRule, fileRule]);
    await invoke('dex:new-tab', portal(), false);
    await expect.poll(() => run.app.evaluate(async ({ webContents }, [portalUrl, url]) => {
      const outer = webContents.getAllWebContents().find(wc => wc.getURL() === portalUrl);
      const frame = outer?.mainFrame.frames.find(frame => frame.url === url);
      if (!frame) return false;
      try { return await frame.executeJavaScript('Boolean(document.querySelector("a"))'); }
      catch { return false; }
    }, [portal(), frameUrl()])).toBe(true);
    // An embedded frame on the matching host starts a download from an
    // unmatched file host, while the top-level page also doesn't match.
    const clicked = await run.app.evaluate(async ({ webContents }, [portalUrl, url]) => {
      const outer = webContents.getAllWebContents().find(wc => wc.getURL() === portalUrl);
      return outer.mainFrame.frames.find(frame => frame.url === url).executeJavaScript(
        '(() => { const link=document.querySelector("a"); if (!link) return false; link.click(); return true; })()', true);
    }, [portal(), frameUrl()]);
    expect(clicked).toBe(true);
    await verifyDownload(direct() + '/from-frame', site, 'from-frame.pdf');
    await invoke('dex:start-download', direct() + '/redirect');
    await verifyDownload(final() + '/after-redirect', site, 'after-redirect.pdf');
    await invoke('dex:start-download', lookalike() + '/lookalike');
    await verifyDownload(lookalike() + '/lookalike', pdf, 'lookalike.pdf');

    await run.app.close();
    run = null;
    run = await launchDexerion({ attempts: 2, profile, args });
    const visibleSettings = (await invoke('dex:get-state')).tabs.find(tab => tab.url === settings);
    if (visibleSettings) await invoke('dex:activate-tab', visibleSettings.id);
    else await invoke('dex:new-tab', settings, false);
    await expect.poll(() => page(settings, 'document.getElementById("download-rule-ext")?.disabled')).toBe(false);
    await invoke('dex:start-download', final() + '/restored');
    await verifyDownload(final() + '/restored', site, 'restored.pdf');
    fs.renameSync(siteDir, path.join(root, 'Website moved'));
    await invoke('dex:start-download', final() + '/missing');
    await verifyDownload(final() + '/missing', regular, 'missing.pdf');
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
});
