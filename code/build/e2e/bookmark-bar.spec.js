'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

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

test('nested bookmark folders organize links without moving the bar or mixing profiles across restart', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dexerion-bookmark-folders-'));
  const favicon = 'data:image/png;base64,fixture';
  const alphaUrl = 'https://bookmarks.example/alpha?q=a#inside';
  const pinnedUrl = 'https://bookmarks.example/pinned';
  const invokeOn = (shell, name, ...args) => shell.evaluate(([id, params]) => window.dexerion.invoke(id, ...params), [name, args]);
  let run;
  async function openLibrary(shell) {
    await expect.poll(async () => Boolean((await invokeOn(shell, 'dex:get-state')).active)).toBe(true);
    const handle = await run.app.browserWindow(shell);
    const owner = await handle.evaluate(w => w.id);
    await handle.dispose();
    const ui = (source) => run.app.evaluate(({ BrowserWindow }, [id, js]) => {
      const window = BrowserWindow.fromId(id);
      const view = window?.contentView.children.find(child => /^dexerion:\/\/bookmarks(?:[/?#]|$)/.test(child.webContents?.getURL() || ''));
      return view?.getVisible() ? view.webContents.executeJavaScript(js) : null;
    }, [owner, source]);
    await invokeOn(shell, 'dex:new-tab', 'dexerion://bookmarks', false);
    await expect.poll(() => ui('Boolean(document.querySelector("#bookmark-folder-new")?.onclick)')).toBe(true);
    return ui;
  }
  const click = async (ui, selector) => {
    await expect.poll(() => ui(`(() => {
      const control = document.querySelector(${JSON.stringify(selector)});
      if (!control?.checkVisibility()) return false;
      control.click(); return true;
    })()`)).toBe(true);
    return true;
  };
  const submit = async (ui, name, destination) => {
    await expect.poll(() => ui('document.getElementById("folder-editor").open')).toBe(true);
    await ui(`(() => {
      if (${name !== null}) document.getElementById('folder-name').value = ${JSON.stringify(name)};
      if (${destination !== undefined}) document.getElementById('folder-destination').value = ${JSON.stringify(destination ?? null)};
      document.getElementById('folder-editor-form').requestSubmit();
    })()`);
    await expect.poll(() => ui('document.getElementById("folder-editor").open')).toBe(false);
  };
  const deny = (ui, channel, ...args) => ui(
    `window.dexerion.invoke(${JSON.stringify(channel)}, ...${JSON.stringify(args)}).then(() => 'unexpected success', err => err.message)`);
  try {
    run = await launchDexerion({ attempts: 1, profile });
    const shell = run.win;
    const ui = await openLibrary(shell);
    const state = () => invokeOn(shell, 'dex:get-state');
    await invokeOn(shell, 'dex:settings-save', { showBookmarksBar: true });
    await invokeOn(shell, 'dex:bookmark-add', { title: 'Pinned link', url: pinnedUrl, favicon, folder: 'bar' });
    await invokeOn(shell, 'dex:bookmark-add', { title: 'Alpha', url: alphaUrl, favicon });
    await expect.poll(() => ui('document.getElementById("other").textContent')).toContain('Alpha');
    const folder = async name => (await state()).bookmarks.tabFolders?.find(f => f.name === name);
    const waitFolder = async name => {
      await expect.poll(async () => Boolean(await folder(name))).toBe(true);
      return folder(name);
    };

    expect(await click(ui, '#bookmark-folder-new')).toBe(true);
    await submit(ui, 'Work');
    const parent = await waitFolder('Work');
    expect(parent.parentId).toBeNull();

    expect(await click(ui, '[aria-label="New subfolder in Work"]')).toBe(true);
    await expect.poll(() => ui('document.getElementById("folder-destination").value')).toBe(parent.id);
    await submit(ui, 'Reports');
    const reports = await waitFolder('Reports');
    expect(reports.parentId).toBe(parent.id);

    expect(await click(ui, '#bookmark-folder-new')).toBe(true);
    await submit(ui, 'Travel');
    const travel = await waitFolder('Travel');

    expect(await click(ui, '[aria-label="Move bookmark Alpha"]')).toBe(true);
    await expect.poll(() => ui('[...document.getElementById("folder-destination").options].map(o => o.textContent)')).toContain('Work › Reports');
    await submit(ui, null, reports.id);
    await expect.poll(async () => (await state()).bookmarks.roots.other.find(b => b.url === alphaUrl)?.tabFolderId).toBe(reports.id);

    expect(await click(ui, '[aria-label="Edit folder Work"]')).toBe(true);
    const options = await ui('[...document.getElementById("folder-destination").options].map(o => o.value)');
    expect(options).not.toContain(parent.id);
    expect(options).not.toContain(reports.id);
    expect(options).not.toContain('bar');
    await submit(ui, 'Research', travel.id);
    const renamed = await waitFolder('Research');
    expect(renamed).toMatchObject({ id: parent.id, parentId: travel.id });
    const nested = `[data-folder="${travel.id}"] [data-folder="${parent.id}"] [data-folder="${reports.id}"] .bookmark-link`;
    await expect.poll(() => ui(`document.querySelector(${JSON.stringify(nested)})?.textContent`)).toContain('Alpha');

    const after = (await state()).bookmarks;
    expect(await deny(ui, 'dex:bookmark-folder-edit', { action: 'update', id: travel.id, name: 'Travel', parentId: reports.id })).toContain('inside itself');
    expect(await deny(ui, 'dex:bookmark-folder-edit', { action: 'update', id: 'bar', name: 'System bar', parentId: null })).toContain('editable');
    expect(await deny(ui, 'dex:bookmark-move', after.roots.other[0].id, 'stale-folder')).toContain('destination');
    expect((await state()).bookmarks).toEqual(after);
    await expect(shell.locator('#bookmarkbar').getByText('Pinned link')).toBeVisible();
    await expect(shell.locator('#bookmarkbar').getByText('Alpha')).toHaveCount(0);

    const second = await invokeOn(shell, 'dex:account-create', { name: 'Isolated folder test' });
    const secondId = await invokeOn(shell, 'dex:account-switch', second.id);
    let otherShell;
    await expect.poll(async () => {
      for (const page of run.app.windows()) {
        if (!page.url().includes('/shell.html')) continue;
        if ((await invokeOn(page, 'dex:get-state').catch(() => null))?.winId === secondId) {
          otherShell = page; return true;
        }
      }
      return false;
    }).toBe(true);
    const otherUi = await openLibrary(otherShell);
    const isolated = (await invokeOn(otherShell, 'dex:get-state')).bookmarks;
    expect(isolated.roots).toEqual({ bar: [], other: [] });
    expect(isolated.tabFolders || []).toEqual([]);
    expect(await deny(otherUi, 'dex:bookmark-folder-edit', { action: 'update', id: travel.id, name: 'Outside profile', parentId: null })).toContain('editable');
    expect((await state()).bookmarks).toEqual(after);

    await run.app.close();
    run = null;
    run = await launchDexerion({ attempts: 1, profile });
    let restoredShell;
    await expect.poll(async () => {
      for (const page of run.app.windows()) {
        if (!page.url().includes('/shell.html')) continue;
        if ((await invokeOn(page, 'dex:get-state').catch(() => null))?.account.id === 'default') {
          restoredShell = page; return true;
        }
      }
      return false;
    }).toBe(true);
    expect((await invokeOn(restoredShell, 'dex:get-state')).bookmarks).toEqual(after);
    const restoredUi = await openLibrary(restoredShell);
    await expect.poll(() => restoredUi(`document.querySelector(${JSON.stringify(nested)})?.textContent`)).toContain('Alpha');
  } finally {
    try { if (run) await run.app.close(); }
    finally { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }); }
  }
});
