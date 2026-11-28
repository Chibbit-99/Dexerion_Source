'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const http = require('node:http');
const fs = require('node:fs');

test('an enabled bookmarks bar shows the first page starred from the address bar', async () => {
  const fixture = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><title>Dexerion bookmark fixture</title><main>Local fixture</main>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  let run;
  try {
    run = await launchDexerion({ attempts: 1 });
    const { win } = run;
    const invoke = (name, ...args) => win.evaluate(([id, params]) => window.dexerion.invoke(id, ...params), [name, args]);
    await expect.poll(async () => Boolean((await invoke('dex:get-state')).active)).toBe(true);
    const bar = win.locator('#bookmarkbar');
    await expect(bar.getByRole('link', { name: 'Manage bookmarks' })).toBeVisible();
    const url = 'http://127.0.0.1:' + fixture.address().port + '/bookmark';
    await invoke('dex:new-tab', url, false);
    await expect.poll(async () => {
      const s = await invoke('dex:get-state');
      return s.tabs.find(t => t.id === s.active)?.title;
    }).toBe('Dexerion bookmark fixture');
    await win.locator('#bookmark-btn').click();
    await expect(bar.getByText('Dexerion bookmark fixture')).toBeVisible();
    await expect.poll(async () => (await invoke('dex:get-state')).bookmarks.roots.bar.some(b => b.url === url && !b.id.startsWith('tmp'))).toBe(true);
    await invoke('dex:settings-save', { showBookmarksBar: false });
    await expect(bar).toBeHidden();
    await invoke('dex:settings-save', { showBookmarksBar: true });
    await expect(bar.getByText('Dexerion bookmark fixture')).toBeVisible();
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      if (run) fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
      fixture.closeAllConnections();
      await new Promise(resolve => fixture.close(resolve));
    }
  }
});
