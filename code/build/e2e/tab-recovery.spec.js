'use strict';

const { test, expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchDexerion } = require('./app');

test('failed top-level navigation and terminated renderers recover without replaying a POST', async () => {
  const visits = [];
  const policyHost = 'dex-client-block.test';
  let allowGet = false;
  const fixture = http.createServer((req, res) => {
    const route = new URL(req.url, 'http://localhost').pathname;
    visits.push([req.method, route]);
    if (route === '/broken-frame' || (route === '/recover' && (req.method === 'POST' || !allowGet))) {
      // A real connection failure, not an HTTP error page or mocked IPC.
      req.socket.destroy();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    if (route === '/policy-start') {
      res.end('<title>HTTPS-only fixture</title><form method="post" action="/policy-block"><button>Submit</button></form>');
      return;
    }
    res.end(route === '/recover' ? '<title>Healthy after retry</title><main>Page rendered</main>' :
      '<title>Recovery start</title><iframe src="/broken-frame"></iframe>' +
      '<form method="post" action="/recover?private=fixture-private-marker"><button>Submit</button></form>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + fixture.address().port;
  const start = origin + '/start', target = origin + '/recover?private=fixture-private-marker';
  let run;
  try {
    run = await launchDexerion({
      attempts: 1,
      args: ['--no-proxy-server', '--host-resolver-rules=MAP ' + policyHost + ' 127.0.0.1'],
    });
    const { app, win } = run;
    const invoke = (channel, ...args) => win.evaluate(([name, data]) => window.dexerion.invoke(name, ...data), [channel, args]);
    const failure = win.locator('#tab-failure');
    const alert = failure.getByRole('alert');
    const retry = failure.getByRole('button', { name: 'Try again' });
    const count = (method, route = '/recover') => visits.filter(([verb, path]) => verb === method && route === path).length;
    const liveTitle = (url) => app.evaluate(({ BrowserWindow }, wanted) => {
      const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
      const tab = win.contentView.children.find(view => view.webContents?.getURL() === wanted);
      return tab?.getVisible() ? tab.webContents.getTitle() : null;
    }, url);
    const pageEval = (url, script) => app.evaluate(({ webContents }, [wanted, js]) => {
      const wc = webContents.getAllWebContents().find(w => w.getURL() === wanted);
      return wc?.executeJavaScript(js);
    }, [url, script]);

    await expect.poll(async () => Boolean((await invoke('dex:get-state')).active)).toBe(true);
    const tested = await invoke('dex:new-tab', start, false);
    await expect.poll(() => liveTitle(start)).toBe('Recovery start');
    await expect.poll(() => count('GET', '/broken-frame')).toBeGreaterThan(0);
    await expect(failure).toBeHidden(); // an iframe failure is not a tab failure

    await pageEval(start, 'document.querySelector("form").requestSubmit()');
    await expect(alert).toHaveText('This page could not load.');
    expect(await invoke('dex:get-state').then(s => s.tabFailure)).toEqual({ kind: 'navigation', canRetry: true });
    expect(await failure.textContent()).not.toContain('fixture-private-marker');
    // Chromium may retry a dead connection during the initial navigation.
    // What must not add another POST is Dexerion's explicit recovery action.
    const posted = count('POST');
    expect(posted).toBeGreaterThan(0);
    expect(count('GET')).toBe(0);
    allowGet = true;
    await retry.click();
    await expect.poll(() => liveTitle(target)).toBe('Healthy after retry');
    await expect(failure).toBeHidden();
    expect(count('POST')).toBe(posted); // Retry issued GET, not a form replay.

    // Use Electron's own test-only renderer-termination API. No 3-dot menu is
    // opened in this test: the app must handle this failure independently.
    const loaded = count('GET');
    await app.evaluate(({ webContents }, wanted) => {
      webContents.getAllWebContents().find(w => w.getURL() === wanted).forcefullyCrashRenderer();
    }, target);
    await expect(alert).toHaveText('This tab stopped unexpectedly.');
    expect(await invoke('dex:get-state').then(s => s.tabFailure)).toEqual({ kind: 'renderer', canRetry: true });
    const unaffected = await invoke('dex:new-tab', 'about:blank', false);
    await expect(failure).toBeHidden();
    expect((await invoke('dex:get-state')).active).toBe(unaffected);
    await invoke('dex:activate-tab', tested);
    await expect(alert).toHaveText('This tab stopped unexpectedly.');
    expect(count('GET')).toBe(loaded); // merely selecting it does not retry
    await retry.click();
    await expect.poll(() => liveTitle(target)).toBe('Healthy after retry');
    await expect.poll(() => count('GET')).toBeGreaterThan(loaded);
    await expect(failure).toBeHidden();

    // First exercise the actual HTTPS-only policy, before the test replaces
    // the disposable session's request hook below. The hostname maps only
    // to the fixture; literal loopback addresses are exempt from this policy.
    const privacyTab = await invoke('dex:new-tab', 'dexerion://privacy', false);
    const privacy = patch => pageEval('dexerion://privacy',
      'window.dexerion.invoke("dex:privacy-settings", ' + JSON.stringify(patch) + ')');
    await expect.poll(() => pageEval('dexerion://privacy',
      'document.querySelector("#controls")?.disabled')).toBe(false);
    expect(await privacy({ httpsOnly: false })).toMatchObject({ httpsOnly: false });
    const policyPage = 'http://' + policyHost + ':' + fixture.address().port + '/policy-start';
    const policyTab = await invoke('dex:new-tab', policyPage, false);
    await expect.poll(() => liveTitle(policyPage)).toBe('HTTPS-only fixture');
    expect(count('GET', '/policy-start')).toBe(1);
    expect(await privacy({ httpsOnly: true })).toMatchObject({ httpsOnly: true });
    await pageEval(policyPage, 'document.querySelector("form").requestSubmit()');
    await expect(alert).toHaveText('A browser setting or extension blocked this page.');
    expect(await invoke('dex:get-state').then(s => s.tabFailure)).toEqual({ kind: 'blocked', canRetry: false });
    await expect(retry).toBeHidden();
    expect(await invoke('dex:nav', policyTab, 'reload')).toBe(false);
    expect(visits.filter(([, route]) => route === '/policy-block')).toEqual([]);
    expect(await privacy({ httpsOnly: false })).toMatchObject({ httpsOnly: false });
    await invoke('dex:close-tab', policyTab);
    await invoke('dex:close-tab', privacyTab);
    await invoke('dex:activate-tab', tested);
    await expect.poll(() => liveTitle(target)).toBe('Healthy after retry');
    await expect(failure).toBeHidden();

    // Use a real Chromium request cancellation in this disposable profile.
    // This reproduces the client-block status without contacting an external
    // site or modifying any installed extension. Only this fixture matches.
    const blocked = origin + '/client-block?private=fixture-blocked-marker';
    const fixtureWcId = await app.evaluate(({ webContents }, [current, pattern]) => {
      const wc = webContents.getAllWebContents().find(contents => contents.getURL() === current);
      wc.dexFixtureBlocks = [];
      wc.session.webRequest.onBeforeRequest({ urls: [pattern] }, (details, respond) => {
        wc.dexFixtureBlocks.push(details.resourceType);
        respond({ cancel: true });
      });
      return wc.id;
    }, [target, origin + '/client-block*']);
    const blockedTypes = () => app.evaluate(({ webContents }, wanted) => {
      return webContents.getAllWebContents().find(contents => contents.id === wanted)?.dexFixtureBlocks;
    }, fixtureWcId);
    await pageEval(target, `(() => {
      const frame = document.createElement('iframe');
      frame.src = ${JSON.stringify(blocked)};
      document.body.append(frame);
    })()`);
    await expect.poll(blockedTypes).toEqual(['subFrame']);
    // The next top-level request must be identified separately from the
    // subframe and must not receive an automatic or button-triggered replay.
    await expect(failure).toBeHidden();
    await pageEval(target, `(() => {
      const form = document.createElement('form');
      form.method = 'post';
      form.action = ${JSON.stringify(blocked)};
      document.body.append(form);
      form.requestSubmit();
    })()`);
    await expect(alert).toHaveText('A browser setting or extension blocked this page.');
    expect(await invoke('dex:get-state').then(s => s.tabFailure)).toEqual({ kind: 'blocked', canRetry: false });
    await expect(retry).toBeHidden();
    expect(await failure.textContent()).not.toContain('fixture-blocked-marker');
    expect(await invoke('dex:nav', tested, 'reload')).toBe(false);
    expect(await blockedTypes()).toEqual(['subFrame', 'mainFrame']);
    expect(visits.filter(([, route]) => route === '/client-block')).toEqual([]);
    await win.locator('#omnibox').fill(start);
    await win.locator('#omnibox').press('Enter');
    await expect.poll(() => liveTitle(start)).toBe('Recovery start');
    await expect(failure).toBeHidden();
  } finally {
    if (run) { await run.app.close(); fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
    await new Promise(resolve => fixture.close(resolve));
  }
});

test('an explicit first HTTP 204 or 205 explains the empty tab and Refresh retries only on request', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-first-document-'));
  const profile = path.join(root, 'profile'), downloads = path.join(root, 'downloads');
  for (const folder of [profile, downloads]) fs.mkdirSync(folder);
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
    downloadDir: downloads, onboardingDecision: 'finished', welcomeDaily: false,
  }));
  const visits = [], noContent = new Set(['/first', '/from-address', '/intentional', '/redirected', '/previous-204']);
  let held;
  const fixture = http.createServer((req, res) => {
    const route = new URL(req.url, 'http://localhost').pathname;
    visits.push([req.method, route]);
    if (route === '/hold') {
      held = res;
      return;
    }
    if (route === '/redirect') {
      res.writeHead(302, { Location: '/redirected', 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    if (route === '/attachment') {
      res.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Disposition': 'attachment; filename="first-document-fixture.txt"',
        'Content-Type': 'application/octet-stream',
      });
      res.end('fixture attachment');
      return;
    }
    if (route === '/reset') {
      res.writeHead(205, { 'Cache-Control': 'no-store', 'Content-Length': '0' });
      res.end();
      return;
    }
    if (noContent.has(route)) {
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><title>Committed fixture</title><main>Readable content</main>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + fixture.address().port;
  let run;
  try {
    run = await launchDexerion({ attempts: 2, gpu: 'adaptive', profile });
    const { win, app } = run;
    const invoke = (channel, ...args) => win.evaluate(([name, data]) => window.dexerion.invoke(name, ...data), [channel, args]);
    const state = () => invoke('dex:get-state');
    const failure = win.locator('#tab-failure');
    const notice = failure.locator('#tab-failure-message');
    const retry = failure.getByRole('button', { name: 'Try again' });
    const reload = win.getByRole('button', { name: 'Reload page' });
    const noDocument = { kind: 'no-document', canRetry: true };
    const count = route => visits.filter(([verb, name]) => verb === 'GET' && name === route).length;
    const done = id => expect.poll(async () => (await state()).tabs.find(tab => tab.id === id)?.loading).toBe(false);
    const title = url => app.evaluate(({ BrowserWindow }, target) => {
      const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
      const view = owner?.contentView.children.find(v => v.getVisible() && v.webContents?.getURL() === target);
      return view?.webContents.getTitle();
    }, url);
    const typed = async route => {
      await win.locator('#omnibox').fill(origin + route);
      await win.locator('#omnibox').press('Enter');
    };

    await expect.poll(async () => Boolean((await state()).active)).toBe(true);
    const first = await invoke('dex:new-tab', origin + '/first?private=fixture-secret', false);
    await expect(notice).toHaveText('This address did not open a page.');
    expect(await state().then(s => s.tabFailure)).toEqual(noDocument);
    expect(await state().then(s => s.tabs.find(tab => tab.id === first).url)).toBe('');
    expect(await failure.textContent()).not.toContain('fixture-secret');
    expect(count('/first')).toBe(1); // never automatically replay after no content
    await retry.click();
    await expect.poll(() => count('/first')).toBe(2);
    await expect.poll(() => state().then(s => s.tabFailure)).toEqual(noDocument);
    await expect(notice).toBeVisible();
    noContent.delete('/first');
    await reload.click();
    await expect.poll(() => title(origin + '/first?private=fixture-secret')).toBe('Committed fixture');
    await expect(failure).toBeHidden();
    expect(count('/first')).toBe(3);

    // Preserve an existing document for the exact same 204 result.
    await typed('/previous-204');
    await expect.poll(() => count('/previous-204')).toBe(1);
    await done(first);
    await expect(failure).toBeHidden();
    expect(await title(origin + '/first?private=fixture-secret')).toBe('Committed fixture');

    // Stop on an uncommitted, held request is not a no-content response.
    const empty = await invoke('dex:new-tab', origin + '/hold', false);
    await expect.poll(() => Boolean(held)).toBe(true);
    await win.getByRole('button', { name: 'Stop loading' }).click();
    await expect.poll(() => held.destroyed).toBe(true);
    await done(empty);
    await expect(failure).toBeHidden();
    expect(count('/hold')).toBe(1);

    // A distinct explicitly typed address in that never-committed tab takes
    // the same recovery path without any special keyword wrapper.
    await typed('/from-address');
    await expect.poll(() => count('/from-address')).toBe(1);
    await expect(notice).toBeVisible();

    // A real zero-length 205 is also a no-document outcome, not a renderer error.
    const reset = await invoke('dex:new-tab', origin + '/reset', false);
    await expect.poll(() => count('/reset')).toBe(1);
    await expect.poll(() => state().then(s => ({ id: s.active, failure: s.tabFailure })))
      .toEqual({ id: reset, failure: noDocument });
    expect(count('/reset')).toBe(1);

    // Intentional blank, an attachment, and a redirected 204 are not
    // substituted into the known first-request response path.
    const intentional = await invoke('dex:new-tab', 'about:blank', false);
    await done(intentional);
    await typed('/intentional');
    await expect.poll(() => count('/intentional')).toBe(1);
    await done(intentional);
    await expect(failure).toBeHidden();

    const attachment = await invoke('dex:new-tab', origin + '/attachment', false);
    await expect.poll(() => fs.existsSync(path.join(downloads, 'first-document-fixture.txt'))).toBe(true);
    await done(attachment);
    await expect(failure).toBeHidden();

    const redirected = await invoke('dex:new-tab', origin + '/redirect', false);
    await expect.poll(() => count('/redirected')).toBe(1);
    await done(redirected);
    await expect(failure).toBeHidden();
    expect(visits.every(([verb]) => verb === 'GET')).toBe(true);
  } finally {
    fixture.closeAllConnections();
    try {
      if (run) await run.app.close();
    } finally {
      try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
      finally { await new Promise(resolve => fixture.close(resolve)); }
    }
  }
});
