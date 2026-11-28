const { test, expect } = require('@playwright/test');
const http = require('node:http');
const { launchDexerion } = require('./app');
const fs = require('node:fs');

async function withArticle(check) {
  const fixture = http.createServer((_req, res) => {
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
    if (run) { await run.app.close(); fs.rmSync(run.profile, { recursive: true, force: true }); }
    await new Promise(resolve => fixture.close(resolve));
  }
}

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
