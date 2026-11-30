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
    await expect(search.getByRole('option', { name: /Main fixture.*Main/ })).toBeVisible();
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

test('workspaces can be renamed or safely removed without closing or waking their tabs', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-workspace-manage-'));
  const research = '11221122-1100-1100-1100-112211221122';
  const other = '33443344-3300-3300-3300-334433443344';
  const hits = [];
  const titles = { '/main': 'Main fixture', '/group-a': 'Group A', '/group-b': 'Group B', '/pin': 'Shared pin', '/current': 'Current fixture' };
  const server = http.createServer((req, res) => {
    if (titles[req.url]) hits.push(req.url);
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><title>' + (titles[req.url] || 'Fixture') + '</title><p>Workspace fixture</p>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
    onboardingDecision: 'finished', restoreSession: true, welcomeDaily: false,
  }));
  const tab = (url, workspaceId, extra = {}) => ({ url: base + url, workspaceId, title: titles[url], ...extra });
  fs.writeFileSync(path.join(profile, 'tabs.json'), JSON.stringify({ windows: [{
    accountId: 'default', activeIndex: 4, activeWorkspace: other,
    workspaces: [
      { id: 'main', name: 'Main', activeIndex: 0 }, { id: research, name: 'Research', activeIndex: 2 },
      { id: other, name: 'Other', activeIndex: 4 },
    ],
    tabs: [tab('/main', 'main'), tab('/group-a', research, { groupId: 'same' }),
      tab('/group-b', research, { groupId: 'same' }), tab('/pin', research, { pinned: true }), tab('/current', other)],
    groups: [{ id: 'same', name: 'Keep this group', color: 'blue' }],
  }] }));

  let run;
  const invoke = (channel, ...args) => run.win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
  const state = () => invoke('dex:get-state');
  const active = async () => { const s = await state(); return s.tabs.find(t => t.id === s.active)?.url; };
  const currentPageId = () => run.app.evaluate(({ webContents }, url) =>
    webContents.getAllWebContents().find(wc => wc.getURL() === url)?.id, base + '/current');
  const dialog = () => run.win.getByRole('dialog', { name: 'Workspaces' });
  const picker = () => run.win.getByRole('button', { name: 'Workspaces', exact: true });
  const manage = name => dialog().getByRole('button', { name: 'Manage workspace: ' + name, exact: true });
  const removePrompt = () => dialog().getByRole('region', { name: 'Confirm workspace removal' });
  const editRemove = () => dialog().getByRole('button', { name: 'Remove workspace…', exact: true });
  async function open() {
    await picker().click();
    await expect(dialog()).toBeVisible();
  }
  async function dismiss() {
    await dialog().getByRole('button', { name: 'Close workspaces' }).click();
    await expect(dialog()).toBeHidden();
    await expect(picker()).toBeFocused();
  }
  async function switchTo(name) {
    await open();
    await dialog().getByRole('button', { name, exact: true }).click();
    await expect(dialog()).toBeHidden();
    await expect(picker()).toHaveAttribute('title', 'Workspaces: ' + name);
  }
  async function launch() {
    hits.length = 0;
    run = await launchDexerion({ attempts: 1, profile });
    await expect.poll(active).toBe(base + '/current');
    await expect.poll(() => hits.slice()).toEqual(['/current']);
    // The request arrives before Chromium has committed its main-frame URL.
    await expect.poll(currentPageId).toEqual(expect.any(Number));
  }
  async function restart() {
    await run.app.close();
    run = null;
    await launch();
  }

  try {
    await launch();
    await open();
    await expect(manage('Main')).toHaveCount(0);
    await manage('Research').focus();
    await manage('Research').press('Enter');
    const nameInput = dialog().getByRole('textbox', { name: 'Workspace name' });
    await expect(nameInput).toBeFocused();
    await nameInput.fill('  main  ');
    await nameInput.press('Enter');
    await expect(dialog().getByRole('status')).toHaveText('A workspace already has that name.');
    await nameInput.fill('  Renamed research  ');
    await nameInput.press('Enter');
    await expect(dialog().getByRole('button', { name: 'Renamed research', exact: true })).toBeFocused();
    expect((await state()).workspaces).toContainEqual({ id: research, name: 'Renamed research' });
    await dismiss();
    await restart();
    const before = await currentPageId();
    await open();
    await manage('Renamed research').click();
    await editRemove().click();
    await expect(removePrompt()).toContainText('All its tabs will move to Main. No tabs will close.');
    await removePrompt().getByRole('button', { name: 'Keep workspace', exact: true }).click();
    await expect(editRemove()).toBeFocused();
    await dialog().getByRole('button', { name: 'Back', exact: true }).click();
    await expect(manage('Renamed research')).toBeFocused();
    await manage('Renamed research').click();
    await editRemove().click();
    await removePrompt().getByRole('button', { name: 'Remove workspace', exact: true }).click();
    await expect(manage('Renamed research')).toHaveCount(0);
    await expect(dialog().getByRole('button', { name: 'Other', exact: true })).toBeFocused();
    await dismiss();
    expect(await currentPageId()).toBe(before);
    expect(hits).toEqual(['/current']);
    expect((await state()).activeWorkspace).toBe(other);

    await switchTo('Main');
    await expect.poll(active).toBe(base + '/main');
    expect((await state()).tabs.map(t => [t.url, t.pinned, t.groupId])).toEqual([
      [base + '/pin', true, null], [base + '/main', false, null],
      [base + '/group-a', false, 'same'], [base + '/group-b', false, 'same'],
    ]);
    expect((await state()).groups).toContainEqual({ id: 'same', name: 'Keep this group', color: 'blue' });
    await expect.poll(() => hits.slice()).toEqual(['/current', '/main']);
    await switchTo('Other');
    await switchTo('Main');
    await switchTo('Other');

    await open();
    await manage('Other').click();
    await editRemove().click();
    await removePrompt().getByRole('button', { name: 'Remove workspace', exact: true }).click();
    await expect(dialog().getByRole('button', { name: 'Main', exact: true })).toBeFocused();
    await dismiss();
    expect((await state()).activeWorkspace).toBe('main');
    expect(await active()).toBe(base + '/current');
    expect(await currentPageId()).toBe(before);
    expect(hits).toEqual(['/current', '/main']);
    await restart();
    const final = await state();
    expect(final.workspaces).toEqual([{ id: 'main', name: 'Main' }]);
    expect(final.tabs).toHaveLength(5);
    expect(final.tabs[0]).toMatchObject({ pinned: true, url: base + '/pin' });
    expect(final.tabs.filter(t => t.groupId === 'same').map(t => t.url)).toEqual([base + '/group-a', base + '/group-b']);
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
});

test('tab search preserves the keyboard-selected tab when delayed results reorder', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-palette-selection-'));
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
    onboardingDecision: 'finished', restoreSession: false, welcomeDaily: false,
  }));
  const urls = ['/first', '/second'];
  const server = http.createServer((req, res) => {
    const title = urls.indexOf(req.url) === 0 ? 'Palette fixture First' : 'Palette fixture Second';
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><title>' + title + '</title><p>Local palette fixture</p>');
  });
  let run;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const base = 'http://127.0.0.1:' + server.address().port;
    run = await launchDexerion({ profile });
    const invoke = (channel, ...args) => run.win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
    const state = () => invoke('dex:get-state');
    await expect.poll(async () => (await state()).tabs.length).toBeGreaterThan(0);
    const first = await invoke('dex:new-tab', base + urls[0], false);
    const second = await invoke('dex:new-tab', base + urls[1], false);
    await invoke('dex:activate-tab', first);
    await expect.poll(async () => (await state()).tabs.filter(t => t.title.startsWith('Palette fixture')).length).toBe(2);
    const current = await state();
    const tabs = [first, second].map(id => ({ ...current.tabs.find(t => t.id === id), winId: current.winId }));
    await run.app.evaluate(({ BrowserWindow, ipcMain }) => {
      // This app has a throwaway profile and is closed after the test.
      ipcMain.removeHandler('dex:search-open-tabs');
      ipcMain.handle('dex:search-open-tabs', () => new Promise(resolve => {
        globalThis.dexPaletteFixtureResolve = resolve;
      }));
      BrowserWindow.getAllWindows()[0].webContents.send('dex:menu', 'tab-search');
    });
    const dialog = run.win.getByRole('dialog', { name: 'Search open tabs' });
    const query = dialog.getByRole('combobox');
    await expect(query).toBeFocused();
    await query.fill('Palette fixture');
    const firstOption = dialog.getByRole('option', { name: /Palette fixture First/ });
    const secondOption = dialog.getByRole('option', { name: /Palette fixture Second/ });
    await expect(firstOption).toHaveAttribute('aria-selected', 'true');
    await query.press('ArrowDown');
    await expect(secondOption).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => run.app.evaluate(() => Boolean(globalThis.dexPaletteFixtureResolve))).toBe(true);
    await run.app.evaluate((_electron, entries) => globalThis.dexPaletteFixtureResolve(entries), [
      { id: 'fixture-other', winId: 'fixture-other-window', title: 'Palette fixture Other' },
      tabs[1], tabs[0],
    ]);
    await expect(dialog.getByRole('option', { name: /Palette fixture Other/ })).toBeVisible();
    await expect(secondOption).toHaveAttribute('aria-selected', 'true');
    await expect(query).toHaveAttribute('aria-activedescendant', await secondOption.getAttribute('id'));
    await expect(query).toBeFocused();
    await query.press('Enter');
    await expect(dialog).toBeHidden();
    await expect.poll(async () => (await state()).active).toBe(second);
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      server.closeAllConnections();
      if (server.listening) await new Promise(resolve => server.close(resolve));
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
});
