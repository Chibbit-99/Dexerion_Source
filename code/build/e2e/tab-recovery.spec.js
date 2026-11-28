'use strict';

const { test, expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const { launchDexerion } = require('./app');

test('failed top-level navigation and terminated renderers recover without replaying a POST', async () => {
  const visits = [];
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
    res.end(route === '/recover' ? '<title>Healthy after retry</title><main>Page rendered</main>' :
      '<title>Recovery start</title><iframe src="/broken-frame"></iframe>' +
      '<form method="post" action="/recover?private=fixture-private-marker"><button>Submit</button></form>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + fixture.address().port;
  const start = origin + '/start', target = origin + '/recover?private=fixture-private-marker';
  let run;
  try {
    run = await launchDexerion({ attempts: 1 });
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
  } finally {
    if (run) { await run.app.close(); fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
    await new Promise(resolve => fixture.close(resolve));
  }
});

// Diagnostic fixture only: Chromium can complete a top-level request without
// committing a new document. This is deliberately not a renderer-crash test
// and does not classify the user's intermittent symptom.
test('probe an HTTP 204 refresh when a selected tab has no previous document', async () => {
  const visits = [];
  const fixture = http.createServer((req, res) => {
    visits.push(req.url);
    if (req.url === '/nothing') {
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('<!doctype html><title>Previously committed</title><main>Keep this document</main>');
    }
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + fixture.address().port;
  const empty = origin + '/nothing', source = origin + '/previous';
  let run;
  try {
    run = await launchDexerion({ attempts: 2, gpu: 'adaptive' });
    const { app, win } = run;
    const invoke = (channel, ...args) => win.evaluate(([name, data]) => window.dexerion.invoke(name, ...data), [channel, args]);
    const state = () => invoke('dex:get-state');
    const failure = win.locator('#tab-failure');
    const reload = win.getByRole('button', { name: 'Reload page' });
    const requests = () => visits.filter(route => route === '/nothing').length;
    const snapshot = () => app.evaluate(({ BrowserWindow }, [prior, attempted]) => {
      const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
      const view = owner?.contentView.children.find(v => v.webContents !== owner.webContents &&
        v.getVisible() && v.getBounds().width > 0 && v.getBounds().height > 0);
      if (!view) return null;
      const wc = view.webContents, url = wc.getURL();
      return {
        rendererId: wc.id,
        document: !url || url === 'about:blank' ? 'empty' : url === prior ? 'previous' : url === attempted ? 'attempted' : 'other',
        titleMatches: wc.getTitle() === 'Previously committed',
        loading: wc.isLoading(),
        mainFrameLoading: wc.isLoadingMainFrame(),
        canReload: Boolean(wc.navigationHistory.getActiveIndex() >= 0),
      };
    }, [source, empty]);

    await expect.poll(async () => Boolean((await state()).active)).toBe(true);
    const opened = await invoke('dex:new-tab', empty, false);
    await expect.poll(requests).toBeGreaterThan(0);
    await expect(reload).toBeVisible();
    await expect.poll(snapshot).toMatchObject({ loading: false, mainFrameLoading: false });
    const initial = await snapshot();
    const initialRequests = requests();
    const initialState = await state();
    console.log('204 on new selected tab', { ...initial, selected: initialState.active === opened,
      emptyAddress: !(initialState.tabs.find(tab => tab.id === opened)?.url), failureVisible: await failure.isVisible() });
    expect(initialState.active).toBe(opened);
    expect(initial.document).toBe('empty');

    // A same-view reload dispatches synchronously to WebContents. Observe the
    // next main-frame start as well as actual fixture requests before moving on.
    await app.evaluate(({ webContents }, id) => {
      const wc = webContents.fromId(id);
      wc.__testReloadMainFrameStarts = 0;
      wc.on('did-start-navigation', (event, _url, sameDocument, mainFrame) => {
        if ((event.isMainFrame ?? mainFrame) && !(event.isSameDocument ?? sameDocument)) wc.__testReloadMainFrameStarts += 1;
      });
    }, initial.rendererId);
    await reload.click();
    // This is an observation window, not a deadline for network success: report
    // both the main-process event count and the fixture request delta.
    await expect.poll(snapshot).toMatchObject({ loading: false, mainFrameLoading: false });
    const starts = await app.evaluate(({ webContents }, id) => webContents.fromId(id).__testReloadMainFrameStarts, initial.rendererId);
    const refreshed = await snapshot();
    console.log('204 after toolbar refresh', { ...refreshed, starts, newRequests: requests() - initialRequests,
      failureVisible: await failure.isVisible() });

    // A false positive would replace an already visible page after a legitimate
    // no-content response. Verify the same response preserves that document.
    const previous = await invoke('dex:new-tab', source, false);
    await expect.poll(snapshot).toMatchObject({ document: 'previous', titleMatches: true, loading: false });
    const before = requests();
    await invoke('dex:navigate', previous, empty);
    await expect.poll(requests).toBeGreaterThan(before);
    await expect.poll(snapshot).toMatchObject({ document: 'previous', titleMatches: true, loading: false });
    await expect(failure).toBeHidden();
    console.log('204 with previous document preserved');
  } finally {
    fixture.closeAllConnections();
    try {
      if (run) {
        await run.app.close();
        fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    } finally {
      await new Promise(resolve => fixture.close(resolve));
    }
  }
});
