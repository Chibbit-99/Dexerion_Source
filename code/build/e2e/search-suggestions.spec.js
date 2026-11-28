'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const { launchDexerion } = require('./app');

test('Search suggestions stay in-window and support keyboard, pointer, and dismissal', async () => {
  const fixture = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><title>Local test page</title><button type="button">Page input</button>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + fixture.address().port;
  const from = url + '/initial', to = url + '/target';
  let run;
  try {
    run = await launchDexerion({ attempts: 1 });
    const { app, win } = run;
    const invoke = (channel, ...args) => win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
    const activeUrl = async () => {
      const state = await invoke('dex:get-state');
      return state.tabs.find(t => t.id === state.active)?.url;
    };
    const overlay = () => app.evaluate(async ({ BrowserWindow }) => {
      const windows = BrowserWindow.getAllWindows();
      const host = windows.find(w => w.webContents.getURL().endsWith('/shell.html'));
      const children = host.contentView.children;
      const view = children.find(v => v.webContents?.getURL().endsWith('/suggest.html'));
      if (!view) return null;
      return {
        windowCount: windows.length, bounds: view.getBounds(), top: children.at(-1) === view,
        size: host.getContentSize(),
        selected: await view.webContents.executeJavaScript('document.querySelector(\'[aria-selected="true"] .dex-suggestion-label\')?.textContent'),
      };
    });
    const sendMouseTo = (target, x, y) => app.evaluate(({ webContents }, [suffix, x, y]) => {
      const wc = webContents.getAllWebContents().find(w => w.getURL().endsWith(suffix));
      if (!wc) return false;
      wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      return true;
    }, [target, x, y]);
    const evalNewTab = source => app.evaluate(({ BrowserWindow }, expression) => {
      const host = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/shell.html'));
      const page = host.contentView.children.find(v => v.webContents?.getURL() === 'dexerion://newtab');
      return page ? page.webContents.executeJavaScript(expression) : null;
    }, source);

    await expect.poll(async () => Boolean(await activeUrl())).toBe(true);
    await invoke('dex:new-tab', from, false);
    await expect.poll(activeUrl).toBe(from);
    // State changes before the loopback document commits. Wait for the
    // native view to finish its initial focus transition before typing.
    await expect.poll(() => app.evaluate(({ webContents }, target) => {
      const wc = webContents.getAllWebContents().find(w => w.getURL() === target);
      return wc?.executeJavaScript('document.readyState + ":" + document.title') ?? null;
    }, from)).toBe('complete:Local test page');
    await invoke('dex:bookmark-add', { title: 'Dex-fixture entry', url: to });
    const address = win.locator('#omnibox');
    await address.click();
    await expect(address).toBeFocused();
    await address.fill('dex-fixture');
    try {
      await expect(address).toHaveAttribute('aria-expanded', 'true');
      await expect.poll(async () => (await overlay())?.selected).toBe('dex-fixture');
    } catch (err) {
      const probe = await app.evaluate(async ({ BrowserWindow, webContents }) => {
        const host = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/shell.html'));
        const suggestion = webContents.getAllWebContents().find(w => w.getURL().endsWith('/suggest.html'));
        return {
          hostFocused: host?.isFocused(), shellFocused: host?.webContents.isFocused(),
          focus: host && await host.webContents.executeJavaScript(
            '({ id: document.activeElement?.id, value: document.querySelector("#omnibox")?.value, script: Boolean(window.DexerionSuggestions) })'),
          suggestion: suggestion && await suggestion.executeJavaScript(
            '({ state: document.readyState, script: Boolean(window.DexerionSuggestions), rows: document.querySelectorAll(".dex-suggestion").length })'),
        };
      }).catch(() => null);
      console.error('Address-suggestion fixture state:', probe);
      throw err;
    }
    const popup = await overlay();
    expect(popup).toMatchObject({ windowCount: 1, top: true });
    const field = await address.boundingBox();
    expect(Math.abs(popup.bounds.x - field.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(popup.bounds.y - (field.y + field.height + 5))).toBeLessThanOrEqual(1);
    expect(popup.bounds.y + popup.bounds.height).toBeLessThanOrEqual(popup.size[1]);

    await address.press('ArrowDown');
    await expect.poll(async () => (await overlay())?.selected).toBe('Dex-fixture entry');
    await address.press('Enter');
    await expect.poll(activeUrl).toBe(to);
    await expect.poll(overlay).toBeNull();

    await address.fill('dex-old');
    await address.fill('dex-fixture');
    await expect.poll(async () => (await overlay())?.selected).toBe('dex-fixture');
    expect(await sendMouseTo('/target', 5, 5)).toBe(true);
    await expect.poll(overlay).toBeNull();
    await expect(address).toHaveAttribute('aria-expanded', 'false');

    await address.fill('dex-fixtur');
    await address.press('Escape'); // cannot resurrect after the input debounce
    await expect(address).toHaveAttribute('aria-expanded', 'false');
    await address.fill('dex-fixture');
    await expect.poll(async () => (await overlay())?.selected).toBe('dex-fixture');
    await address.press('Escape');
    await expect.poll(overlay).toBeNull();

    await invoke('dex:navigate', null, from);
    await expect.poll(activeUrl).toBe(from);
    await address.fill('dex-fixture');
    await expect.poll(async () => (await overlay())?.selected).toBe('dex-fixture');
    expect(await sendMouseTo('/suggest.html', 20, 60)).toBe(true); // second row, bookmark/history
    await expect.poll(activeUrl).toBe(to);
    await expect.poll(overlay).toBeNull();

    await invoke('dex:navigate', null, 'dexerion://newtab');
    await expect.poll(() => evalNewTab('document.getElementById("q").getAttribute("role")')).toBe('combobox');
    await evalNewTab(`(() => {
      const input = document.getElementById('q');
      input.focus();
      input.value = 'dex-fixture';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await expect.poll(() => evalNewTab("document.querySelector('#newtab-suggestions [aria-selected=true] .dex-suggestion-label')?.textContent")).toBe('dex-fixture');
    expect(await overlay()).toBeNull();
    await evalNewTab(`document.querySelector('#newtab-suggestions [data-index="1"]').click()`);
    await expect.poll(activeUrl).toBe(to);
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      if (run) fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      await new Promise(resolve => fixture.close(resolve));
    }
  }
});
