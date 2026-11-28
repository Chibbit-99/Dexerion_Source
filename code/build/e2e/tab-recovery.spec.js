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
