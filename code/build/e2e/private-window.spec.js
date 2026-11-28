'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const { clickOption } = require('./options-menu-fixture');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

test('private windows use only temporary shared state and never join the normal profile', async () => {
  const token = 'private-fixture-marker-59f171';
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (req.url === '/private-download') res.setHeader('Content-Disposition', 'attachment; filename=test-private.txt');
    res.end('<!doctype html><title>Local browser fixture</title><p>Privacy isolation test page</p>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const normalURL = base + '/normal';
  const firstURL = base + '/' + token;
  const secondURL = base + '/' + token + '-second';
  const reopenedURL = base + '/' + token + '-reopened';
  let run;
  try {
    run = await launchDexerion({ attempts: 1 });
    const { app, win, profile } = run;
    const ipc = (channel, ...args) => win.evaluate(([name, a]) => window.dexerion.invoke(name, ...a), [channel, args]);
    const page = (url, script) => app.evaluate(async ({ webContents }, [address, source]) => {
      const w = webContents.getAllWebContents().find(wc => !wc.isDestroyed() && wc.getURL() === address);
      return w && w.executeJavaScript(source);
    }, [url, script]);
    const read = url => page(url, '({cookie:document.cookie, normal:localStorage.getItem("normal"), private:localStorage.getItem("private")})');
    await expect.poll(async () => Boolean((await ipc('dex:get-state')).active)).toBe(true);
    await ipc('dex:new-tab', normalURL, false);
    await expect.poll(() => page(normalURL, 'document.readyState')).toBe('complete');
    await page(normalURL, 'document.cookie="normal=kept; Path=/"; localStorage.setItem("normal","kept");');
    await expect.poll(async () => (await ipc('dex:history', '/normal')).some(h => h.url === normalURL)).toBe(true);

    // DevTools also reports transient native menu views as pages. Pick the
    // newly loaded private BrowserWindow, not the first event from the menu.
    async function nextPrivate(known = []) {
      let found;
      await expect.poll(() => {
        found = app.windows().find(w => !w.isClosed() && !known.includes(w) && w.url().endsWith('/private.html'));
        return Boolean(found);
      }).toBe(true);
      return found;
    }
    // Exercise the visible browser entry point.
    await win.getByRole('button', { name: 'Open menu' }).click();
    await expect.poll(() => clickOption(app, 'new-private-window')).toBe(true);
    const p1 = await nextPrivate();
    await expect(p1.getByRole('heading', { name: 'Browse in a private window' })).toBeVisible();
    const address = window => window.getByRole('textbox', { name: 'Private address and search' });
    async function navigate(window, url) {
      await address(window).fill(url);
      await address(window).press('Enter');
      await expect.poll(() => page(url, 'document.readyState')).toBe('complete');
    }
    await navigate(p1, firstURL);
    expect(await page(firstURL, 'typeof window.dexerion + "/" + typeof window.dexPrivate')).toBe('undefined/undefined');
    expect(await read(firstURL)).toEqual({ cookie: '', normal: null, private: null });
    expect(await app.evaluate(({ webContents }, address) => {
      // Inspect the old session after close too, not just the next partition.
      globalThis.privateFixtureSession = webContents.getAllWebContents().find(wc => wc.getURL() === address).session;
      return globalThis.privateFixtureSession.storagePath;
    }, firstURL)).toBe(null);
    await page(firstURL, 'document.cookie="private=shared; Path=/"; localStorage.setItem("private","ephemeral");');

    // Adding and closing an unused private tab doesn't touch the normal tab list.
    await p1.getByRole('button', { name: 'New private tab' }).click();
    await expect(p1.getByRole('tab')).toHaveCount(2);
    await p1.getByRole('button', { name: 'Close Private tab', exact: true }).click();
    await expect(p1.getByRole('tab')).toHaveCount(1);
    await address(p1).fill('dexerion://settings');
    await address(p1).press('Enter');
    await expect(p1.getByRole('status')).toContainText('HTTP or HTTPS address');
    expect(await page(firstURL, 'document.title')).toBe('Local browser fixture');

    await page(firstURL, 'setTimeout(() => {location.href="/private-download"}, 0)');
    await expect(p1.getByRole('status')).toContainText('Downloads are unavailable');
    expect((await ipc('dex:downloads')).some(d => String(d.url || '').includes('/private-download'))).toBe(false);

    // The shortcut is the entry point for another private window, which
    // shares this temporary session but remains separate from the regular one.
    await app.evaluate(({ webContents }, address) => {
      const contents = webContents.getAllWebContents().find(wc => wc.getURL() === address);
      contents.focus();
      const modifiers = [process.platform === 'darwin' ? 'meta' : 'control', 'shift'];
      contents.sendInputEvent({ type: 'keyDown', keyCode: 'P', modifiers });
      contents.sendInputEvent({ type: 'keyUp', keyCode: 'P', modifiers });
    }, firstURL);
    const p2 = await nextPrivate([p1]);
    await navigate(p2, secondURL);
    expect(await read(secondURL)).toEqual({ cookie: 'private=shared', normal: null, private: 'ephemeral' });
    expect(await read(normalURL)).toEqual({ cookie: 'normal=kept', normal: 'kept', private: null });
    expect((await ipc('dex:search-open-tabs')).some(t => t.url.includes(token))).toBe(false);
    expect(await ipc('dex:history', token)).toEqual([]);

    await p1.close();
    expect(await read(secondURL)).toEqual({ cookie: 'private=shared', normal: null, private: 'ephemeral' });
    await p2.close();
    await expect.poll(() => app.evaluate(async () => (await globalThis.privateFixtureSession.cookies.get({})).length)).toBe(0);

    await ipc('dex:new-private-window');
    const p3 = await nextPrivate([p1, p2]);
    await navigate(p3, reopenedURL);
    expect(await read(reopenedURL)).toEqual({ cookie: '', normal: null, private: null });
    await p3.close();
    expect(await ipc('dex:history', token)).toEqual([]);

    await run.app.close();
    run = null;
    try {
      for (const name of ['tabs.json', 'Accounts/default/history.json', 'Accounts/default/closedTabs.json', 'Accounts/default/closed-tabs.json', 'downloads.json']) {
        const file = path.join(profile, name);
        if (fs.existsSync(file)) expect(fs.readFileSync(file, 'utf8')).not.toContain(token);
      }
    } finally { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  } finally {
    try {
      if (run) {
        try { await run.app.close(); }
        finally { fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
      }
    } finally {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
});
