'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Observe an actual native popup. Select MenuItems directly to avoid
// platform-specific native key injection in the packaged-build suites.
function watchBookmarkMenu(run) {
  return run.app.evaluate(({ Menu, app }) => {
    // Fixed labels only. On an unexpected disconnect Playwright includes the
    // recent Electron stdio even if evaluate couldn't return an assertion.
    const trace = step => process.stderr.write('[bookmark-popup-fixture] ' + step + '\n');
    globalThis.dexBookmarkTrace = trace;
    if (!globalThis.dexBookmarkTraceLifecycle) {
      globalThis.dexBookmarkTraceLifecycle = true;
      app.once('before-quit', () => trace('app-before-quit'));
      app.once('quit', () => trace('app-quit'));
      process.once('exit', () => trace('process-exit'));
    }
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function (options) {
      if (this.items.some(item => /Bookmark Library|Manage this folder/.test(item.label || ''))) {
        trace('popup-enter');
        globalThis.dexBookmarkPopup = { menu: this, options, open: true };
        const owner = options.window;
        if (owner && !owner.dexBookmarkTraceLifecycle) {
          owner.dexBookmarkTraceLifecycle = true;
          owner.once('closed', () => trace('window-closed'));
          owner.webContents.once('render-process-gone', () => trace('shell-renderer-gone'));
        }
        this.once('menu-will-close', () => {
          trace('popup-menu-will-close');
          if (globalThis.dexBookmarkPopup?.menu === this) globalThis.dexBookmarkPopup.open = false;
        });
      }
      return popup.call(this, options);
    };
  });
}
function bookmarkPopup(run) {
  return run.app.evaluate(() => {
    const record = globalThis.dexBookmarkPopup;
    const read = menu => menu.items.filter(i => i.type !== 'separator').map(i =>
      i.submenu ? [i.label, read(i.submenu)] : i.label);
    return record?.open ? { rows: read(record.menu), x: record.options.x, y: record.options.y } : null;
  });
}
function closeBookmarkPopup(run, trail = []) {
  return run.app.evaluate((_electron, labels) => {
    const trace = globalThis.dexBookmarkTrace ?? (() => {});
    trace('selection-evaluate-enter');
    const record = globalThis.dexBookmarkPopup;
    if (!record?.open) return false;
    let slot = record.menu, item;
    for (const label of labels) {
      item = slot?.items.find(entry => entry.label === label);
      slot = item?.submenu;
      if (!item?.enabled) return false;
    }
    trace('native-close-enter');
    record.menu.closePopup(record.options.window);
    trace('native-close-return');
    if (item) {
      trace('item-callback-enter');
      item.click({}, record.options.window, record.options.window.webContents);
      trace('item-callback-return');
    }
    trace('selection-evaluate-return');
    return true;
  }, trail);
}

test('the address-bar star adds and removes bookmarks with the bar shown or hidden', async () => {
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
    const star = win.locator('#bookmark-btn');
    const title = 'Dexerion bookmark fixture';
    const persisted = root => expect.poll(async () => (await invoke('dex:get-state')).bookmarks.roots[root]
      .filter(b => b.url === url && !b.id.startsWith('tmp')).length);
    await expect(star).toHaveAttribute('title', 'Bookmark this page');
    await star.click();
    await expect(star).toHaveAttribute('title', 'Remove this bookmark');
    await expect(bar.getByText(title)).toBeVisible();
    await persisted('bar').toBe(1);
    await invoke('dex:settings-save', { showBookmarksBar: false });
    await expect(bar).toBeHidden();
    await invoke('dex:settings-save', { showBookmarksBar: true });
    await expect(bar.getByText(title)).toBeVisible();
    await star.click();
    await expect(star).toHaveAttribute('title', 'Bookmark this page');
    await persisted('bar').toBe(0);
    await expect(bar.getByText(title)).toHaveCount(0);

    await invoke('dex:settings-save', { showBookmarksBar: false });
    await expect(bar).toBeHidden();
    await star.click();
    await expect(star).toHaveAttribute('title', 'Remove this bookmark');
    await persisted('other').toBe(1);
    await invoke('dex:settings-save', { showBookmarksBar: true });
    await expect(bar).toBeVisible();
    await expect(bar.getByText(title)).toHaveCount(0);
    await expect(star).toHaveAttribute('title', 'Remove this bookmark');
    await star.click();
    await expect(star).toHaveAttribute('title', 'Bookmark this page');
    await persisted('other').toBe(0);
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      if (run) fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
      fixture.closeAllConnections();
      await new Promise(resolve => fixture.close(resolve));
    }
  }
});

test('New Tab paints cached icons without fetching uncached bookmarks', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dexerion-bookmark-icons-'));
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path fill="green" d="M0 0h8v8H0z"/></svg>';
  const image = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    res.writeHead(req.url === '/favicon.ico' ? 200 : 404, { 'Content-Type': 'image/svg+xml' });
    res.end(svg);
  });
  let run;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const dir = path.join(profile, 'Accounts', 'default');
    fs.mkdirSync(dir, { recursive: true });
    const cached = { id: 'cached', title: 'Cached site', url: origin + '/cached', favicon: image };
    const imported = Array.from({ length: 8 }, (_, i) => ({
      id: 'imported-' + i, title: 'Imported site ' + i, url: origin + '/imported-' + i,
    }));
    fs.writeFileSync(path.join(dir, 'bookmarks.json'), JSON.stringify({ roots: { bar: [cached], other: imported } }));
    run = await launchDexerion({ attempts: 1, profile });
    const invoke = (name, ...args) => run.win.evaluate(([id, params]) => window.dexerion.invoke(id, ...params), [name, args]);
    await expect.poll(async () => Boolean((await invoke('dex:get-state')).active)).toBe(true);
    await invoke('dex:new-tab', 'dexerion://newtab', false);
    const grid = () => run.app.evaluate(({ BrowserWindow }, cachedUrl) => {
      const host = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/shell.html'));
      const page = host?.contentView.children.find(v => v.getVisible() && v.webContents?.getURL() === 'dexerion://newtab');
      return page?.webContents.executeJavaScript(`[...document.querySelectorAll('#starred .tile')].map(tile => ({
        cached: tile.dataset.url === ${JSON.stringify(cachedUrl)},
        image: Boolean(tile.querySelector('.fav img')?.naturalWidth),
        letter: tile.querySelector('.fav').textContent,
      }))`) ?? [];
    }, cached.url);
    const rows = [
      { cached: true, image: true, letter: '' },
      ...imported.map(() => ({ cached: false, image: false, letter: '1' })),
    ];
    await expect.poll(grid).toEqual(rows);
    // The previous page scheduled a second favicon-map read after four seconds.
    await new Promise(resolve => setTimeout(resolve, 4200));
    expect(requests).toBe(0);
    expect(await grid()).toEqual(rows);
    const explicit = origin + '/explicit';
    await invoke('dex:bookmark-add', { title: 'Explicit site', url: explicit });
    await expect.poll(async () => (await invoke('dex:get-state')).bookmarks.roots.other
      .find(row => row.url === explicit)?.favicon).toEqual(image);
    expect(requests).toBe(1);
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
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
    // The Windows source runner can time out attaching to Electron before
    // this restart test sees any window. Retry only the launch, once, using
    // the same profile; no bookmark, profile-isolation or UI assertion retries.
    const attempts = process.platform === 'win32' && !process.env.DEX_E2E_PACKAGED_EXECUTABLE ? 2 : 1;
    run = await launchDexerion({ attempts, profile });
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

test('Netscape HTML transfer preserves nested folders, direct toolbar links, and an existing location', async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'dexerion-bookmark-html-'));
  const originalProfile = path.join(scratch, 'original'), freshProfile = path.join(scratch, 'fresh');
  const exported = path.join(scratch, 'round-trip.html');
  fs.mkdirSync(originalProfile);
  fs.mkdirSync(freshProfile);
  const fixture = name => path.join(__dirname, 'fixtures', 'bookmarks-' + name + '.html');
  const invoke = (name, ...args) => run.win.evaluate(([id, params]) => window.dexerion.invoke(id, ...params), [name, args]);
  let run;
  async function openLibrary() {
    await expect.poll(async () => Boolean((await invoke('dex:get-state')).active)).toBe(true);
    await invoke('dex:settings-save', { showBookmarksBar: true });
    await invoke('dex:new-tab', 'dexerion://bookmarks', false);
    await expect.poll(() => library('Boolean(document.getElementById("bookmark-import")?.onclick)')).toBe(true);
  }
  const library = (script) => run.app.evaluate(({ BrowserWindow }, source) => {
    const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
    const view = owner?.contentView.children.find(child => /^dexerion:\/\/bookmarks(?:[/?#]|$)/.test(child.webContents?.getURL() || ''));
    return view?.getVisible() ? view.webContents.executeJavaScript(source) : null;
  }, script);
  async function transfer(action, file, message) {
    // Substitute only the user's file selection. The installed app still
    // invokes its real trusted library handler and reads/writes real files.
    await run.app.evaluate(({ dialog }, [action, target]) => {
      if (action === 'import') dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
      else dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
    }, [action, file]);
    await library(`document.getElementById(${JSON.stringify('bookmark-' + action)}).click()`);
    await expect.poll(() => library('document.getElementById("bookmark-transfer-status").textContent')).toBe(message);
  }
  const saved = async () => (await invoke('dex:get-state')).bookmarks;
  function shape(data) {
    const folders = new Map((data.tabFolders || []).map(f => [f.id, f]));
    function walk(id) {
      const names = [];
      let root = 'other', next = folders.get(id);
      while (next) {
        if (names.length >= 24) throw new Error('Unexpected bookmark folder cycle');
        names.unshift(next.name);
        if (!next.parentId) root = next.root === 'bar' ? 'bar' : 'other';
        next = folders.get(next.parentId);
      }
      return { root, label: names.join(' › ') };
    }
    return {
      folders: [...folders.keys()].map(walk).map(f => [f.root, f.label]).sort(),
      links: ['bar', 'other'].flatMap(root => data.roots[root].map(b => [root, walk(b.tabFolderId).label, b.url, b.title])).sort(),
    };
  }
  try {
    run = await launchDexerion({ attempts: 1, profile: originalProfile });
    await openLibrary();
    await invoke('dex:bookmark-add', { title: 'Keep existing title', url: 'https://bookmarks.example/already', favicon: 'data:image/png;base64,fixture' });
    const cafe = await library(`window.dexerion.invoke('dex:bookmark-folder-edit', { action: 'create', name: 'Café', parentId: null })`);
    const seed = (await saved()).roots.other[0];
    await library(`window.dexerion.invoke('dex:bookmark-move', ${JSON.stringify(seed.id)}, ${JSON.stringify(cafe.id)})`);
    await transfer('import', fixture('chromium'), 'Imported 3 bookmarks and 4 folders.');
    await transfer('import', fixture('firefox'), 'Imported 5 bookmarks and 2 folders.');
    const organized = await saved();
    expect(organized.roots.other.find(b => b.id === seed.id)).toEqual({ ...seed, tabFolderId: cafe.id });
    expect(organized.roots.other.find(b => b.url.endsWith('/coffee'))?.tabFolderId).toBe(cafe.id);
    expect(shape(organized).folders).toContainEqual(['bar', 'Empty toolbar folder']);
    expect(shape(organized).folders).toContainEqual(['other', 'Café › Shelf']);

    const toolbar = run.win.locator('#bookmarkbar');
    await expect(toolbar.getByRole('button', { name: 'Direct toolbar link', exact: true })).toBeVisible();
    await expect(toolbar.getByText('Nested toolbar link', { exact: true })).toHaveCount(0);
    const barFolder = organized.tabFolders.find(f => f.name === 'Projects & Research' && f.root === 'bar');
    await watchBookmarkMenu(run);
    await toolbar.getByRole('button', { name: 'Projects & Research', exact: true }).press('Enter');
    await expect.poll(async () => (await bookmarkPopup(run))?.rows || []).toContain('Manage this folder…');
    expect(await closeBookmarkPopup(run, ['Manage this folder…'])).toBe(true);
    await expect.poll(() => library('document.activeElement?.closest("details")?.dataset.folder')).toBe(barFolder.id);
    await expect.poll(() => library('document.getElementById("bar-folders")?.textContent')).toContain('Nested toolbar link');

    await transfer('import', fixture('firefox'), 'No new bookmarks or folders found.');
    expect(await saved()).toEqual(organized);
    await transfer('export', exported, 'Bookmarks exported.');
    const markup = fs.readFileSync(exported, 'utf8');
    expect(markup).toContain('PERSONAL_TOOLBAR_FOLDER="true"');
    expect(markup).toContain('UNFILED_BOOKMARKS_FOLDER="true"');
    const expected = shape(organized);

    await run.app.close();
    run = null;
    run = await launchDexerion({ attempts: 1, profile: freshProfile });
    await openLibrary();
    expect((await saved()).roots).toEqual({ bar: [], other: [] });
    await transfer('import', exported, 'Imported 9 bookmarks and 7 folders.');
    expect(shape(await saved())).toEqual(expected);
    await expect(run.win.locator('#bookmarkbar').getByRole('button', { name: 'Empty toolbar folder' })).toBeVisible();
  } finally {
    try { if (run) await run.app.close(); }
    finally { fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }); }
  }
});

test('navigates nested toolbar folders over an unchanged live page from an overflowed keyboard button', async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'dexerion-bookmark-menu-'));
  let nestedRequests = 0;
  const fixture = http.createServer((req, res) => {
    if (req.url === '/nested') nestedRequests++;
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<!doctype html><title>${req.url === '/nested' ? 'Opened nested bookmark' : 'Existing live page'}</title>
      <style>html,body{background:#23a76c}</style><main>Loopback fixture</main>`);
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + fixture.address().port;
  const file = path.join(scratch, 'menu.html');
  fs.writeFileSync(file, `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>
    <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3><DL><p>
    ${Array.from({ length: 18 }, (_, i) => `<DT><A HREF="${origin}/direct-${i}">An intentionally long toolbar bookmark ${i}</A>`).join('\n')}
    <DT><H3>Projects &amp; Notes</H3><DL><p>
    <DT><H3>Research</H3><DL><p><DT><A HREF="${origin}/nested#target">The nested bookmark</A></DL>
    <DT><H3>Empty</H3><DL><p></DL>
    </DL></DL></DL>`);
  let run;
  try {
    run = await launchDexerion({ attempts: 1 });
    const { win, app } = run;
    const invoke = (name, ...args) => win.evaluate(([channel, args]) => window.dexerion.invoke(channel, ...args), [name, args]);
    await expect.poll(async () => Boolean((await invoke('dex:get-state')).active)).toBe(true);
    await invoke('dex:settings-save', { showBookmarksBar: true });
    await invoke('dex:new-tab', 'dexerion://bookmarks', false);
    await app.evaluate(({ dialog }, target) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] }); }, file);
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => {
      const library = BrowserWindow.getAllWindows().flatMap(w => w.contentView.children)
        .find(view => view.getVisible() && view.webContents?.getURL().startsWith('dexerion://bookmarks'));
      return library?.webContents.executeJavaScript(`(() => {
        const button = document.getElementById('bookmark-import');
        if (!button?.onclick) return false;
        button.click(); return true;
      })()`) || false;
    })).toBe(true);
    const folder = win.getByRole('button', { name: 'Projects & Notes', exact: true });
    await expect(folder).toBeAttached();
    await invoke('dex:new-tab', origin + '/current', false);
    const active = async () => {
      const state = await invoke('dex:get-state');
      return state.tabs.find(tab => tab.id === state.active);
    };
    await expect.poll(async () => (await active())?.title).toBe('Existing live page');
    const beforeTab = await active();
    const guestInfo = () => app.evaluate(async ({ BrowserWindow }, url) => {
      const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
      const view = owner?.contentView.children.find(child => child.webContents?.getURL() === url);
      if (!view?.getVisible()) return null;
      const shot = await view.webContents.capturePage({ x: 140, y: 160, width: 4, height: 4 });
      return { id: view.webContents.id, bounds: view.getBounds(), bgra: [...shot.toBitmap().subarray(0, 4)], owners: BrowserWindow.getAllWindows().length };
    }, origin + '/current');
    await expect.poll(async () => (await guestInfo())?.bgra).toEqual([108, 167, 35, 255]);
    const beforeView = await guestInfo();
    await watchBookmarkMenu(run);
    const bar = win.locator('#bookmarkbar');
    expect(await bar.evaluate(el => el.scrollWidth > el.clientWidth && el.scrollLeft === 0)).toBe(true);
    await folder.focus();
    await expect.poll(() => bar.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    await folder.press('ArrowDown');
    await expect(folder).toHaveAttribute('aria-expanded', 'true');
    let native;
    await expect.poll(async () => (native = await bookmarkPopup(run))?.rows).toEqual([
      ['Research', ['The nested bookmark', 'Manage this folder…']],
      ['Empty', ['No bookmarks in this folder', 'Manage this folder…']],
      'Manage this folder…',
    ]);
    const barBox = await bar.boundingBox();
    expect(native.x).toBeGreaterThanOrEqual(Math.round(barBox.x));
    expect(native.x).toBeLessThan(Math.round(barBox.x + barBox.width));
    expect(native.y).toBe(Math.round(barBox.y + barBox.height));
    await expect.poll(guestInfo).toEqual(beforeView);
    expect(nestedRequests).toBe(0);
    expect(await closeBookmarkPopup(run)).toBe(true);
    await expect(folder).toHaveAttribute('aria-expanded', 'false');
    await expect(folder).toBeFocused();
    await expect.poll(guestInfo).toEqual(beforeView);
    await folder.press('Enter');
    await expect.poll(async () => Boolean(await bookmarkPopup(run))).toBe(true);
    expect(await closeBookmarkPopup(run, ['Research', 'The nested bookmark'])).toBe(true);
    await expect.poll(async () => (await active())?.url).toBe(origin + '/nested#target');
    expect((await active()).id).toBe(beforeTab.id);
    await expect.poll(() => nestedRequests).toBe(1);
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      if (run) fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
      fixture.closeAllConnections();
      await new Promise(resolve => fixture.close(resolve));
      fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
    }
  }
});
