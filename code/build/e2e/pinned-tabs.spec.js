const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const http = require('node:http');
const fs = require('node:fs');

test('pins stay first through drag, keyboard use and a lazy session restart', async () => {
  let hits = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/favorite') hits++;
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<title>' + (req.url === '/favorite' ? 'Favorite' : 'Ordinary') + '</title>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let run, profile;
  const base = 'http://127.0.0.1:' + server.address().port;
  const favorite = base + '/favorite', ordinary = base + '/ordinary';
  const invoke = (channel, ...args) => run.win.evaluate(([name, a]) => window.dexerion.invoke(name, ...a), [channel, args]);
  const state = () => invoke('dex:get-state');
  const activeUrl = async () => { const s = await state(); return s.tabs.find(t => t.id === s.active)?.url; };
  const activeExists = async () => Boolean(await activeUrl());
  const row = id => run.win.locator('.tab[data-tab-id="' + id + '"]');
  try {
    run = await launchDexerion({ attempts: 1 });
    profile = run.profile;
    await expect.poll(activeExists).toBe(true);
    await run.win.locator('#rail-pin').click();
    const favoriteId = await invoke('dex:new-tab', favorite, false);
    await expect(row(favoriteId).locator('.tab-select')).toHaveAccessibleName('Favorite');
    await row(favoriteId).getByRole('button', { name: 'Pin tab', exact: true }).click();
    await expect(row(favoriteId)).toHaveClass(/\bpinned\b/);
    await expect(row(favoriteId).getByRole('button', { name: 'Unpin tab' })).toBeFocused();
    await expect(row(favoriteId).locator('.x')).toHaveCount(0);

    const ordinaryId = await invoke('dex:new-tab', ordinary, false);
    await expect(row(ordinaryId).locator('.tab-select')).toHaveAccessibleName('Ordinary');
    await invoke('dex:reorder-tab', ordinaryId, 0);
    await invoke('dex:tab-drop', favoriteId, ordinaryId, 'after');
    expect(await invoke('dex:tab-drop', ordinaryId, favoriteId, 'center')).toBe(false);
    expect((await state()).tabs[0]).toMatchObject({ id: favoriteId, pinned: true, groupId: null });

    const select = row(favoriteId).locator('.tab-select');
    await select.focus();
    await select.press('Enter');
    await expect.poll(activeUrl).toBe(favorite);
    await expect(select).toBeFocused();
    await run.app.evaluate(async ({ webContents }, url) => {
      const wc = webContents.getAllWebContents().find(w => w.getURL() === url);
      await wc.executeJavaScript('document.title = "Favorite updated"');
    }, favorite);
    await expect(select).toHaveAccessibleName('Favorite updated (pinned)');
    await expect(select).toBeFocused();

    await invoke('dex:activate-tab', ordinaryId);
    await expect.poll(activeUrl).toBe(ordinary);
    await run.app.close();
    run = null;
    hits = 0;
    run = await launchDexerion({ attempts: 1, profile });
    await expect.poll(activeUrl).toBe(ordinary);
    const restored = (await state()).tabs[0];
    expect(restored).toMatchObject({ url: favorite, pinned: true });
    const loadedBeforeSelection = await run.app.evaluate(({ webContents }, url) => (
      webContents.getAllWebContents().some(w => w.getURL() === url)
    ), favorite);
    expect(loadedBeforeSelection).toBe(false);
    expect(hits).toBe(0);
    await row(restored.id).locator('.tab-select').press('Enter');
    await expect.poll(() => hits).toBeGreaterThan(0);
    await expect.poll(activeUrl).toBe(favorite);

    const railPin = run.win.locator('#rail-pin');
    if (await railPin.getAttribute('aria-pressed') !== 'true') await railPin.click();
    await row(restored.id).getByRole('button', { name: 'Unpin tab' }).click();
    await expect(row(restored.id)).not.toHaveClass(/\bpinned\b/);
    await expect(row(restored.id).locator('.x')).toHaveCount(1);
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
});
