const { test, expect } = require('@playwright/test');
const http = require('node:http');
const { launchDexerion } = require('./app');
const fs = require('node:fs');

async function withArticle(check) {
  const fixture = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/redirect-search') {
      res.writeHead(302, { Location: '/results' + url.search });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><title>Mountain field notes</title><main><article><h1>Mountain field notes</h1>' +
      '<p>Snowgum trees are a familiar sight on the alpine ridges. At the lake we watched the changing light and noted the tracks left in the snow.</p>' +
      '<p>The second snowgum stood by the walking trail, where we stopped to sketch the view and record the weather before heading home.</p></article></main>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + fixture.address().port + '/article';
  let run;
  try {
    run = await launchDexerion({ attempts: 1 });
    const { app, win } = run;
    const invoke = (channel, ...args) => win.evaluate(([name, data]) => window.dexerion.invoke(name, ...data), [channel, args]);
    async function pageEval(prefix, code) {
      return app.evaluate(({ webContents }, [urlPrefix, script]) => {
        const wc = webContents.getAllWebContents().find(w => w.getURL().startsWith(urlPrefix));
        return wc ? wc.executeJavaScript(script) : null;
      }, [prefix, code]);
    }
    const sendMenu = action => app.evaluate(({ BrowserWindow }, a) => BrowserWindow.getAllWindows()
      .find(w => w.webContents.getURL().includes('shell.html')).webContents.send('dex:menu', a), action);
    const activeUrl = async () => {
      const state = await invoke('dex:get-state');
      return state.tabs.find(t => t.id === state.active)?.url;
    };
    await expect.poll(async () => Boolean(await activeUrl())).toBe(true);
    await invoke('dex:new-tab', url, false);
    await expect.poll(activeUrl).toBe(url);
    await expect.poll(() => pageEval(url, 'document.title')).toBe('Mountain field notes');
    await check({ app, win, url, pageEval, sendMenu, invoke, activeUrl });
  } finally {
    if (run) { await run.app.close(); fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
    await new Promise(resolve => fixture.close(resolve));
  }
}

test('the address bar selects on first entry and tracks resolved navigation', () =>
  withArticle(async ({ app, win, url, pageEval, activeUrl }) => {
    const origin = new URL(url).origin;
    const omni = win.getByRole('textbox', { name: 'Search Dexerion or type a URL' });
    const selection = () => omni.evaluate(input => [input.selectionStart, input.selectionEnd]);
    await expect(omni).toHaveValue(url);

    await omni.click();
    expect(await selection()).toEqual([0, url.length]);
    await omni.click({ position: { x: 31, y: 13 } });
    const [start, end] = await selection();
    expect(start).toBe(end); // subsequent click sets a caret instead
    await omni.press('Control+l');
    expect(await selection()).toEqual([0, url.length]);

    // Click in the separate native page view, not another shell element.
    await app.evaluate(({ webContents }, page) => {
      const wc = webContents.getAllWebContents().find(w => w.getURL() === page);
      wc.focus();
      const at = { x: 50, y: 35, button: 'left', clickCount: 1 };
      wc.sendInputEvent({ type: 'mouseDown', ...at });
      wc.sendInputEvent({ type: 'mouseUp', ...at });
    }, url);
    await expect(omni).not.toBeFocused();
    await omni.click();
    expect(await selection()).toEqual([0, url.length]);

    // Main-frame same-document navigation counts even while merely focused.
    const article = origin + '/article#section';
    await pageEval(url, 'history.replaceState(null, "", "#section")');
    await expect(omni).toHaveValue(article);
    await omni.fill('unfinished draft');
    const notes = origin + '/article#notes';
    await pageEval(article, 'history.replaceState(null, "", "#notes")');
    await expect.poll(activeUrl).toBe(notes);
    await expect(omni).toHaveValue('unfinished draft');
    await omni.press('Escape');
    await expect(omni).toHaveValue(notes);

    // Keep the actual search input path under test without contacting Google.
    // This handler only replaces the listener in this throwaway app session.
    await app.evaluate(({ webContents }, [page, fixture]) => {
      const wc = webContents.getAllWebContents().find(w => w.getURL() === page);
      wc.session.webRequest.onBeforeRequest({ urls: ['https://www.google.com/search*'] }, (request, next) => {
        next({ redirectURL: fixture + '/redirect-search' + new URL(request.url).search });
      });
    }, [notes, origin]);
    await omni.fill('mountain field');
    await omni.press('Enter');
    const results = origin + '/results?q=mountain%20field';
    await expect.poll(activeUrl).toBe(results);
    await expect(omni).toHaveValue(results);
    await expect(omni).not.toBeFocused();
    await omni.click();
    expect(await selection()).toEqual([0, results.length]);
  }));

test('Find in Page from the native tab', () =>
  withArticle(async ({ app, win, url, activeUrl }) => {
    // Key handling must also work when focus is in the native page view.
    await app.evaluate(({ webContents }, prefix) => {
      const wc = webContents.getAllWebContents().find(w => w.getURL().startsWith(prefix)); wc.focus();
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'F', modifiers: ['control'] });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'F', modifiers: ['control'] });
    }, url);
    const query = win.getByRole('searchbox', { name: 'Find in page' });
    await expect(query).toBeVisible();
    await query.fill('snowgum');
    try {
      await expect(win.locator('#page-find-count')).toHaveText('1 / 2');
    } catch (error) {
      const native = await app.evaluate(async ({ webContents }, [targetUrl, text]) => {
        const wc = webContents.getAllWebContents().find(w => w.getURL() === targetUrl);
        if (!wc) return null;
        const viewport = await wc.executeJavaScript('({ visibility:document.visibilityState, size:[innerWidth,innerHeight], text:document.body.innerText })');
        const find = findNext => new Promise(resolve => {
          let requestId;
          function finish(reply) {
            clearTimeout(timer);
            wc.removeListener('found-in-page', onResult);
            resolve({ requestId, findNext, reply });
          }
          function onResult(_event, reply) {
            if (reply.requestId === requestId && reply.finalUpdate) finish(reply);
          }
          const timer = setTimeout(() => finish(null), 1500);
          wc.stopFindInPage('clearSelection');
          wc.on('found-in-page', onResult);
          requestId = wc.findInPage(text, { findNext, forward: true });
        });
        return { id: wc.id, url: wc.getURL(), viewport, newSession: await find(true), continuation: await find(false) };
      }, [url, await query.inputValue()]);
      console.error('Find in Page fixture diagnostic', JSON.stringify({ active: await activeUrl(), query: await query.inputValue(), native }));
      throw error;
    }
    await query.press('Enter');
    await expect(win.locator('#page-find-count')).toHaveText('2 / 2');
    await query.press('Shift+Enter');
    await expect(win.locator('#page-find-count')).toHaveText('1 / 2');
    await query.evaluate(input => {
      input.value = 'walking trail';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    await expect(win.locator('#page-find-count')).toHaveText('1 / 1');
    await query.press('Escape');
    await expect(query).toBeHidden();
  }));

test('Reader View keeps and restores the current tab', () =>
  withArticle(async ({ sendMenu, invoke, pageEval, activeUrl, url }) => {
    const tabsBeforeReader = (await invoke('dex:get-state')).tabs.length;
    await sendMenu('reader');
    await expect.poll(() => pageEval('dexerion://reader/', 'document.body.textContent')).toContain('Snowgum trees');
    expect((await invoke('dex:get-state')).tabs.length).toBe(tabsBeforeReader);
    await expect.poll(() => pageEval('dexerion://reader/', 'document.scripts.length')).toBe(0);
    await new Promise(resolve => setTimeout(resolve, 375)); // duplicate accelerator guard
    await sendMenu('reader');
    await expect.poll(activeUrl).toBe(url);
  }));

test('Reading list saves and marks an article read', () =>
  withArticle(async ({ sendMenu, win, pageEval }) => {
    await sendMenu('save-reading');
    await expect(win.getByRole('status').filter({ hasText: 'Saved to reading list' })).toBeVisible();
    await sendMenu('reading');
    await expect.poll(() => pageEval('dexerion://reading', 'document.querySelector("#list").textContent')).toContain('Mountain field notes');
    await pageEval('dexerion://reading', 'document.querySelector("[aria-label^=\'Mark read\']").click()');
    await expect.poll(() => pageEval('dexerion://reading', 'document.querySelector("#list").textContent')).toContain('Mark unread');
  }));

test('Tab search switches to the matching tab', () =>
  withArticle(async ({ sendMenu, win, activeUrl, url, invoke }) => {
    await invoke('dex:new-tab', 'about:blank', false);
    await expect.poll(activeUrl).not.toBe(url);
    await sendMenu('tab-search');
    const dialog = win.getByRole('dialog', { name: 'Search open tabs' });
    await expect(dialog).toBeVisible();
    await win.locator('#command-query').fill('Mountain field');
    await expect(dialog.getByRole('button', { name: /Mountain field/ })).toBeVisible();
    await win.locator('#command-query').press('Enter');
    await expect.poll(activeUrl).toBe(url);
  }));

test('Privacy preferences are saved and denied to web pages', () =>
  withArticle(async ({ sendMenu, url, pageEval }) => {
    await sendMenu('privacy');
    await expect.poll(() => pageEval('dexerion://privacy', 'document.querySelector("#controls").disabled')).toBe(false);
    await pageEval('dexerion://privacy', 'document.querySelector("#tracking").value = "strict"; document.querySelector("#https").checked = true; document.querySelector("#privacy").requestSubmit()');
    await expect.poll(() => pageEval('dexerion://privacy', 'document.querySelector("#status").textContent')).toContain('Privacy settings saved');
    expect(await pageEval('dexerion://privacy', 'window.dexerion.invoke("dex:privacy-settings")')).toMatchObject({ trackingMode: 'strict', httpsOnly: true });
    expect(await pageEval(url, 'Promise.resolve().then(() => window.dexerion.invoke("dex:privacy-settings")).then(() => false, () => true)')).toBe(true);
  }));

test('Bookmark all tabs saves unique pages from only the invoking window and account', () =>
  withArticle(async ({ app, win, url, pageEval, invoke, activeUrl }) => {
    const origin = new URL(url).origin;
    // The current window contains duplicate, already saved, closed and internal
    // entries. Only new HTTP(S) URLs should be added.
    const saved = origin + '/saved';
    const closed = await invoke('dex:new-tab', origin + '/closed', true);
    await invoke('dex:close-tab', closed);
    await invoke('dex:new-tab', 'about:blank', true);
    await invoke('dex:new-tab', url, true);
    await invoke('dex:bookmark-add', { title: 'Existing bookmark', url: saved, favicon: 'data:image/png;base64,fixture' });
    await invoke('dex:new-tab', saved, true);
    const second = origin + '/second';
    await invoke('dex:new-tab', second, false);
    await expect.poll(activeUrl).toBe(second);
    await expect.poll(() => pageEval(second, 'document.title')).toBe('Mountain field notes');

    async function openWindow(action, argument) {
      const targetId = await invoke(action, argument);
      let ready;
      await expect.poll(async () => {
        for (const page of app.windows()) {
          if (!page.url().includes('shell.html')) continue;
          const call = (channel, ...args) => page.evaluate(([name, data]) => window.dexerion.invoke(name, ...data), [channel, args]);
          const state = await call('dex:get-state').catch(() => null);
          if (state?.winId === targetId && state.active) { ready = call; return true; }
        }
        return false;
      }).toBe(true);
      return ready;
    }

    const sameAccount = await openWindow('dex:new-window', origin + '/unchecked-window');
    const created = await invoke('dex:account-create', { name: 'Other account' });
    const separateAccount = await openWindow('dex:account-switch', created.id);
    const separatePage = origin + '/unchecked-account';
    await separateAccount('dex:new-tab', separatePage, false);
    await separateAccount('dex:bookmark-add', { title: 'Separate bookmark', url: separatePage, favicon: 'data:image/png;base64,fixture' });

    const expected = [url, second, saved].sort();
    const initialTabCount = (await invoke('dex:get-state')).tabs.length;
    expect(await pageEval(second, 'window.dexerion.invoke("dex:browser-command", "bookmark-all-tabs").then(()=>false,()=>true)')).toBe(true);
    const firstWindow = await app.browserWindow(win);
    await firstWindow.evaluate(window => window.focus());
    await firstWindow.dispose();
    await app.evaluate(({ webContents }, target) => {
      const wc = webContents.getAllWebContents().find(w => w.getURL() === target);
      wc.focus();
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'D', modifiers: ['control', 'shift'] });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'D', modifiers: ['control', 'shift'] });
    }, second);
    const status = win.locator('#browser-command-status');
    await expect(status).toHaveText(/Saved 2 tabs to .*Tabs, .*1 already saved/);
    const state = await invoke('dex:get-state');
    expect(state.tabs).toHaveLength(initialTabCount);
    expect(state.bookmarks.tabFolders).toHaveLength(1);
    expect(state.bookmarks.roots.other.map(b => b.url).sort()).toEqual(expected);
    expect(state.bookmarks.roots.other.filter(b => b.tabFolderId === state.bookmarks.tabFolders[0].id).map(b => b.url)).toEqual([url, second]);
    expect((await sameAccount('dex:get-state')).bookmarks).toEqual(state.bookmarks);
    expect((await separateAccount('dex:get-state')).bookmarks.roots.other.map(b => b.url)).toEqual([separatePage]);

    // A repeat through the visible menu must not create an empty folder.
    await new Promise(resolve => setTimeout(resolve, 375)); // duplicate accelerator guard
    await win.locator('#menu-btn').click();
    await win.locator('#dmenu [data-m="bookmark-all-tabs"]').click();
    await expect(status).toHaveText(/already bookmarked/);
    expect((await invoke('dex:get-state')).bookmarks.tabFolders).toHaveLength(1);
    await invoke('dex:new-tab', 'dexerion://bookmarks', false);
    await expect.poll(() => pageEval('dexerion://bookmarks', 'document.querySelector("#tab-folders summary")?.textContent')).toContain('2 bookmarks');
    expect(await pageEval('dexerion://bookmarks', 'document.querySelectorAll("#tab-folders .bookmark-link").length')).toBe(2);
  }));
