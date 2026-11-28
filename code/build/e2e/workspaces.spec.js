'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

test('workspace UI moves ordinary tabs, shares pins, and restores without spawning hidden views', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-workspaces-'));
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
    onboardingDecision: 'finished', restoreSession: true, welcomeDaily: false,
  }));
  const titles = { '/pin': 'Pinned fixture', '/main': 'Main fixture', '/move': 'Move me', '/work': 'Work fixture' };
  const hits = [];
  const server = http.createServer((req, res) => {
    if (titles[req.url]) hits.push(req.url);
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><title>' + (titles[req.url] || 'Fixture') + '</title><p>Local workspaces fixture.</p>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;

  let run;
  const invoke = (channel, ...args) => run.win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
  const state = () => invoke('dex:get-state');
  const active = async () => { const s = await state(); return s.tabs.find(t => t.id === s.active)?.url; };
  const row = id => run.win.locator('.tab[data-tab-id="' + id + '"]');
  const api = () => run.win.getByRole('dialog', { name: 'Workspaces' });
  async function open() {
    await run.win.getByRole('button', { name: 'Workspaces', exact: true }).click();
    await expect(api()).toBeVisible();
  }
  async function select(name) {
    await open();
    await api().getByRole('button', { name, exact: true }).click();
    await expect(api()).toBeHidden();
  }
  async function tab(name) {
    const id = await invoke('dex:new-tab', base + name, false);
    await expect(row(id).locator('.tab-select')).toHaveAccessibleName(titles[name]);
    return id;
  }

  async function moveViaMenu(id, name) {
    // Playwright cannot click an OS popup. Intercept the actual native menu
    // and choose its submenu item; immediately restore the prototype.
    await run.app.evaluate(({ Menu }, name) => {
      globalThis.workspaceFixtureMoved = false;
      const original = Menu.prototype.popup;
      Menu.prototype.popup = function() {
        Menu.prototype.popup = original;
        const destination = this.items.find(i => i.label === 'Move to workspace')
          ?.submenu.items.find(i => i.label === name);
        if (!destination) return;
        destination.click();
        globalThis.workspaceFixtureMoved = true;
      };
    }, name);
    await row(id).locator('.tab-select').click({ button: 'right' });
    await expect.poll(() => run.app.evaluate(() => globalThis.workspaceFixtureMoved)).toBe(true);
  }

  try {
    run = await launchDexerion({ attempts: 1, profile });
    await expect.poll(active).toBe('dexerion://newtab');
    const pinned = await tab('/pin');
    await invoke('dex:tab-pin', pinned, true);
    const main = await tab('/main');
    const moved = await tab('/move');
    await open();
    await api().getByRole('textbox', { name: 'New workspace' }).fill('Projects');
    await api().getByRole('button', { name: 'Create', exact: true }).click();
    await expect(api()).toBeHidden();
    await expect(row(pinned)).toHaveClass(/\bpinned\b/);
    await expect(row(main)).toHaveCount(0);
    await expect(row(moved)).toHaveCount(0);
    const work = await tab('/work');
    await select('Main');
    await expect.poll(active).toBe(base + '/move');
    await expect(row(work)).toHaveCount(0);

    await moveViaMenu(moved, 'Projects');
    await expect(row(moved)).toHaveCount(0);
    await expect.poll(active).toBe(base + '/main');
    await select('Projects');
    await expect.poll(active).toBe(base + '/work');
    await expect(row(moved)).toHaveCount(1);
    await expect(row(main)).toHaveCount(0);

    // Tab search shows the matching workspace and explicitly enters it.
    await run.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.send('dex:menu', 'tab-search');
    });
    const search = run.win.getByRole('dialog', { name: 'Search open tabs' });
    await expect(search).toBeVisible();
    await search.locator('#command-query').fill('Main fixture');
    await expect(search.getByRole('button', { name: /Main fixture.*Main/ })).toBeVisible();
    await search.locator('#command-query').press('Enter');
    await expect.poll(active).toBe(base + '/main');
    await expect(row(work)).toHaveCount(0);

    // Private windows expose neither the picker nor this window's workspaces.
    await invoke('dex:new-private-window');
    let privatePage;
    await expect.poll(() => Boolean(privatePage = run.app.windows().find(w => w.url().endsWith('/private.html')))).toBe(true);
    await expect(privatePage.getByRole('button', { name: 'Workspaces' })).toHaveCount(0);
    await run.app.close();
    run = null;

    hits.length = 0;
    run = await launchDexerion({ attempts: 1, profile });
    await expect.poll(active).toBe(base + '/main');
    await expect.poll(() => hits.slice()).toEqual(['/main']);
    await expect.poll(() => run.app.evaluate(({ BrowserWindow, webContents }, url) => {
      const all = webContents.getAllWebContents();
      const active = all.find(wc => wc.getURL() === url);
      if (!active) return [];
      // BrowserWindow and WebContentsView may report the same type. Exclude
      // the shell by native ownership, not URL so a blank hidden tab counts.
      const shellIds = new Set(BrowserWindow.getAllWindows().map(win => win.webContents.id));
      return all.filter(wc => wc.getType() === active.getType() && !shellIds.has(wc.id)).map(wc => wc.getURL());
    }, base + '/main')).toEqual([base + '/main']);
    await select('Projects');
    await expect.poll(active).toBe(base + '/work');
    await expect.poll(() => hits.slice()).toEqual(['/main', '/work']);
    expect((await state()).tabs.map(t => [t.url, t.pinned])).toEqual([
      [base + '/pin', true], [base + '/work', false], [base + '/move', false],
    ]);
    await expect(run.win.getByRole('button', { name: 'Pinned fixture (pinned)' })).toBeVisible();

    // Closing the last ordinary tab stays in Projects, first on the shared
    // pin, then on a local blank tab once there are no visible tabs left.
    const project = await state();
    for (const other of project.tabs.filter(t => !t.pinned)) await invoke('dex:close-tab', other.id);
    await expect.poll(active).toBe(base + '/pin');
    const pin = (await state()).active;
    await invoke('dex:tab-pin', pin, false);
    await invoke('dex:close-tab', pin);
    await expect.poll(active).toBe('dexerion://newtab');
    expect((await state()).activeWorkspace).toBe(project.activeWorkspace);
    const blank = (await state()).active;
    await moveViaMenu(blank, 'Main');
    await expect(row(blank)).toHaveCount(0);
    await expect.poll(active).toBe('dexerion://newtab');
    expect((await state()).activeWorkspace).toBe(project.activeWorkspace);
    await expect(run.win.locator('#workspace-btn')).toHaveAttribute('title', 'Workspaces: Projects');
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
});
