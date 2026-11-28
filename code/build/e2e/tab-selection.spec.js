'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { launchDexerion } = require('./app');

test('visible tab selection safely bookmarks and moves only the chosen tabs without waking others', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-tab-select-'));
  const other = '14ad8888-1111-2222-3333-444444444444';
  const hits = [];
  const names = { '/pin': 'Pinned', '/a': 'Alpha', '/b': 'Beta', '/c': 'Hidden group one', '/d': 'Hidden group two',
    '/keep': 'Keep', '/other': 'Other page' };
  const server = http.createServer((req, res) => {
    if (names[req.url]) hits.push(req.url);
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><title>' + (names[req.url] || 'Fixture') + '</title><p>Tab selection fixture</p>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const tab = (route, fields = {}) => ({ url: base + route, title: names[route], workspaceId: 'main', ...fields });
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
    onboardingDecision: 'finished', restoreSession: true, welcomeDaily: false,
  }));
  fs.writeFileSync(path.join(profile, 'tabs.json'), JSON.stringify({ windows: [{
    accountId: 'default', activeWorkspace: 'main', activeIndex: 1,
    workspaces: [{ id: 'main', name: 'Main' }, { id: other, name: 'Other', activeIndex: 6 }],
    tabs: [tab('/pin', { pinned: true }), tab('/a'), tab('/b'), tab('/c', { groupId: 'group' }),
      tab('/d', { groupId: 'group' }), tab('/keep'), tab('/other', { workspaceId: other })],
    groups: [{ id: 'group', name: 'Grouped', color: 'blue' }],
  }] }));

  let run;
  const invoke = (channel, ...args) => run.win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
  const state = () => invoke('dex:get-state');
  const active = async () => { const s = await state(); return s.tabs.find(t => t.id === s.active)?.url; };
  const selectButton = title => run.win.getByRole('button', { name: title, exact: true });
  const actions = () => run.win.locator('#tab-bulk');
  const selected = () => run.win.locator('#tabs [data-multi-selected]');
  async function assertChosen(titles) {
    await expect(selected()).toHaveCount(titles.length);
    if (titles.length) await expect(actions().getByRole('status')).toHaveText(titles.length + (titles.length === 1 ? ' tab selected' : ' tabs selected'));
    for (const title of titles) await expect(selectButton(title)).toHaveAccessibleDescription('Selected for tab actions.');
  }
  async function workspace(name) {
    await selectButton('Workspaces').click();
    await run.win.getByRole('dialog', { name: 'Workspaces' }).getByRole('button', { name, exact: true }).click();
    await expect(run.win.getByRole('dialog', { name: 'Workspaces' })).toBeHidden();
  }
  const nativePages = () => run.app.evaluate(({ BrowserWindow, webContents }) => {
    const shellIds = new Set(BrowserWindow.getAllWindows().map(w => w.webContents.id));
    return webContents.getAllWebContents().filter(wc => !shellIds.has(wc.id)).map(wc => wc.getURL());
  });

  try {
    run = await launchDexerion({ attempts: 1, profile });
    await expect.poll(active).toBe(base + '/a');
    await expect.poll(nativePages).toEqual([base + '/a']);
    await run.win.locator('#rail-pin').click();
    const group = run.win.getByRole('button', { name: /Grouped/ }).filter({ has: run.win.locator('.gnm') });
    await group.click();
    await expect(selectButton('Hidden group one')).toHaveCount(0);

    // The pinned prefix is visible, but neither Ctrl nor range can select it.
    await selectButton('Pinned (pinned)').click({ modifiers: ['Control'] });
    await assertChosen([]);
    await selectButton('Alpha').click({ modifiers: ['Control'] });
    await selectButton('Beta').press('Control+Space');
    await assertChosen(['Alpha', 'Beta']);
    expect(await active()).toBe(base + '/a');
    await selectButton('Keep').click({ modifiers: ['Shift'] });
    await assertChosen(['Beta', 'Keep']);
    await selectButton('Keep').press('Escape');
    await expect(actions()).toBeHidden();
    await expect(selectButton('Beta')).toBeFocused();

    await selectButton('Alpha').click({ modifiers: ['Control'] });
    await selectButton('Keep').click({ modifiers: ['Shift'] });
    await assertChosen(['Alpha', 'Beta', 'Keep']);
    // Tab can reach the inline actions from a regular keyboard traversal.
    await selectButton('Workspaces').focus();
    await run.win.keyboard.press('Tab');
    await expect(actions().getByRole('button', { name: 'Bookmark selected tabs' })).toBeFocused();
    await run.win.keyboard.press('Space');
    await expect(actions()).toBeHidden();
    await expect.poll(async () => (await state()).bookmarks.roots.other.map(b => b.url)).toEqual(['/a', '/b', '/keep'].map(route => base + route));
    expect(await nativePages()).toEqual([base + '/a']);
    expect(hits).toEqual(['/a']);

    await selectButton('Keep').press('Enter');
    await expect.poll(active).toBe(base + '/keep');
    await expect.poll(() => hits.slice()).toEqual(['/a', '/keep']);
    await selectButton('Alpha').click();
    await expect.poll(active).toBe(base + '/a');
    await selectButton('Alpha').press('Control+Space');
    await selectButton('Beta').press('Shift+Space');
    await assertChosen(['Alpha', 'Beta']);
    const destination = actions().getByRole('combobox', { name: 'Move selected tabs' });
    await destination.selectOption(other);
    await assertChosen(['Alpha', 'Beta']); // choosing a destination alone never moves tabs
    await destination.focus();
    await run.win.keyboard.press('Tab');
    await expect(actions().getByRole('button', { name: 'Move 2 tabs to Other' })).toBeFocused();
    await run.win.keyboard.press('Space');
    await expect(actions()).toBeHidden();
    await expect.poll(active).toBe(base + '/keep');
    await expect(selectButton('Keep')).toBeFocused();
    expect((await state()).activeWorkspace).toBe('main');
    expect((await state()).tabs.map(t => t.url)).toEqual(['/pin', '/c', '/d', '/keep'].map(route => base + route));
    expect(hits).toEqual(['/a', '/keep']);
    expect((await nativePages()).sort()).toEqual(['/a', '/keep'].map(route => base + route).sort());

    await selectButton('Keep').click({ modifiers: ['Control'] });
    await workspace('Other');
    await expect(actions()).toBeHidden();
    await expect.poll(active).toBe(base + '/other');
    expect((await state()).tabs.map(t => t.url)).toEqual(['/pin', '/other', '/a', '/b'].map(route => base + route));
    await expect.poll(() => hits.slice()).toEqual(['/a', '/keep', '/other']);
    expect(await invoke('dex:tabs-bulk', 'move', 'main', [(await state()).active], 'main')).toMatchObject({ ok: false });
    await workspace('Main');
    await expect(actions()).toBeHidden();
    await expect.poll(active).toBe(base + '/keep');

    await run.app.close();
    run = null;
    hits.length = 0;
    run = await launchDexerion({ attempts: 1, profile });
    await expect.poll(nativePages).toEqual([base + '/keep']);
    await expect(actions()).toBeHidden();
    expect(hits).toEqual(['/keep']);
    expect((await state()).bookmarks.roots.other.map(b => b.url)).toEqual(['/a', '/b', '/keep'].map(route => base + route));
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
});
