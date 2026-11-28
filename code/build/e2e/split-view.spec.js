'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { launchDexerion } = require('./app');
const { compareDesktopPixel } = require('./desktop-pixel-fixture');

test('native split reuses two page views and keeps both painted underneath the browser menu', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-split-'));
  const hits = [];
  const colors = { '/left': '#c34b42', '/right': '#36b254', '/cold': '#3a69cf' };
  const server = http.createServer((req, res) => {
    if (!colors[req.url]) { res.writeHead(404); res.end(); return; }
    hits.push(req.url);
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><title>Pane ' + req.url.slice(1) + '</title><style>html{background:' + colors[req.url] +
      '}body{margin:0}button{position:absolute;left:12px;top:12px;width:100px;height:42px}</style>' +
      '<button onclick="window.clicks=(window.clicks||0)+1">Test page click</button>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const names = ['/left', '/right', '/cold'];
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
    onboardingDecision: 'finished', restoreSession: true, welcomeDaily: false,
  }));
  fs.writeFileSync(path.join(profile, 'tabs.json'), JSON.stringify({ windows: [{
    accountId: 'default', activeIndex: 0,
    tabs: names.map(route => ({ url: base + route, title: 'Pane ' + route.slice(1) })),
  }] }));
  let run;

  const invoke = (channel, ...args) => run.win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
  const state = () => invoke('dex:get-state');
  const pageTab = async (route) => (await state()).tabs.find(tab => tab.url === base + route);
  const exit = () => run.win.getByRole('button', { name: /Exit split view/ });
  const menu = () => run.win.getByRole('button', { name: 'Open menu', exact: true });
  const row = id => run.win.locator('[data-tab-id="' + id + '"]');
  async function select(id) {
    await row(id).locator('.tab-select').click();
    await expect.poll(async () => (await state()).active).toBe(id);
  }
  async function menuSplit(id, enabled) {
    await run.app.evaluate(({ Menu }) => {
      globalThis.splitFixtureMenuResult = null;
      const popup = Menu.prototype.popup;
      Menu.prototype.popup = function() {
        Menu.prototype.popup = popup;
        const item = this.items.find(item => item.label === 'Split with current tab');
        globalThis.splitFixtureMenuResult = item?.enabled;
        if (item?.enabled) item.click();
      };
    });
    await row(id).locator('.tab-select').click({ button: 'right' });
    await expect.poll(() => run.app.evaluate(() => globalThis.splitFixtureMenuResult)).toBe(enabled);
  }
  const fitWindow = (narrow = false) => run.app.evaluate(({ BrowserWindow, screen }, narrow) => {
    const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
    const work = screen.getPrimaryDisplay().workArea;
    owner.setBounds({ x: work.x + 16, y: work.y + 16, width: Math.min(1110, work.width - 48) - (narrow ? 80 : 0),
      height: Math.min(740, work.height - 48) });
    owner.focus();
  }, narrow);
  const panels = () => run.app.evaluate(({ BrowserWindow, webContents }, base) => {
    const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
    const children = owner.contentView.children;
    const shellIds = new Set(BrowserWindow.getAllWindows().map(win => win.webContents.id));
    return {
      content: owner.getContentBounds(),
      nativePageIds: webContents.getAllWebContents().filter(wc => !shellIds.has(wc.id)).map(wc => wc.id).sort((a, b) => a - b),
      pages: Object.fromEntries(webContents.getAllWebContents().filter(wc => wc.getURL().startsWith(base + '/')).map(wc => {
        const view = children.find(v => v.webContents === wc);
        return [new URL(wc.getURL()).pathname, { id: wc.id, attached: Boolean(view),
          focused: wc.isFocused(), visible: Boolean(view?.getVisible()), bounds: view?.getBounds(), loading: wc.isLoading() }];
      })),
      menuOnTop: Boolean(children.at(-1)?.webContents?.getURL()?.includes('/options-menu.html')),
    };
  }, base);
  const capture = route => run.app.evaluate(async ({ webContents, nativeImage }, url) => {
    const wc = webContents.getAllWebContents().find(wc => wc.getURL() === url);
    if (!wc) return undefined;
    const debug = wc.debugger;
    let detach = false;
    try {
      if (!debug.isAttached()) { debug.attach('1.3'); detach = true; }
      const { data } = await debug.sendCommand('Page.captureScreenshot', {
        format: 'png', clip: { x: 2, y: 2, width: 6, height: 6, scale: 1 },
      });
      return [...nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap().subarray(0, 4)];
    } catch { return undefined; }
    finally { if (detach && debug.isAttached()) debug.detach(); }
  }, base + route);
  const actualColor = pixel => pixel ? [pixel[2], pixel[1], pixel[0]] : undefined;
  async function expectPaint(route, rgb) {
    await expect.poll(async () => actualColor(await capture(route))).toEqual(rgb);
    if (process.env.DEX_E2E_DESKTOP_PIXELS === '1' && process.env.GITHUB_ACTIONS === 'true') {
      const pixel = await capture(route);
      // Right pane sampling hugs the divider, clear of the top-right menu.
      await expect.poll(() => compareDesktopPixel(run.app, base + route, pixel, route === '/right' ? 0.08 : 0.65),
        { message: 'runner desktop should show ' + route + ' fixture color' })
        .toMatchObject({ status: 'matched' });
    }
  }
  async function expectBounds(expectedRail) {
    const snapshot = await panels();
    const left = snapshot.pages['/left'].bounds, right = snapshot.pages['/right'].bounds;
    expect(left.x).toBe(expectedRail);
    expect(left.y).toBeGreaterThanOrEqual(await run.win.locator('#toolbar').evaluate(el => Math.floor(el.getBoundingClientRect().bottom)));
    expect(right.x).toBe(left.x + left.width + 6);
    expect(right.y).toBe(left.y);
    expect(right.height).toBe(left.height);
    expect(Math.abs(right.width - left.width)).toBeLessThanOrEqual(1);
    expect(right.x + right.width).toBe(snapshot.content.width);
    expect(right.y + right.height).toBe(snapshot.content.height);
  }
  async function clickPage(route) {
    return run.app.evaluate(async ({ webContents }, url) => {
      const wc = webContents.getAllWebContents().find(wc => wc.getURL() === url);
      wc.focus();
      for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: 38, y: 32, button: 'left', clickCount: 1 });
      return wc.executeJavaScript('window.clicks || 0');
    }, base + route);
  }

  try {
    run = await launchDexerion({ attempts: 1, profile, gpu: 'adaptive' });
    await fitWindow();
    await expect.poll(async () => (await panels()).pages['/left']).toMatchObject({ attached: true, visible: true, loading: false });
    const left = await pageTab('/left'), right = await pageTab('/right'), cold = await pageTab('/cold');
    await menuSplit(cold.id, false);
    expect(hits).toEqual(['/left']);
    expect((await state()).split).toBeNull();
    expect((await panels()).pages['/cold']).toBeUndefined();

    await select(right.id);
    await expect.poll(async () => (await panels()).pages['/right']).toMatchObject({ attached: true, loading: false });
    await select(left.id);
    const original = await panels();
    await menuSplit(right.id, true);
    await expect(exit()).toHaveAccessibleName('Exit split view (left pane focused)');
    await expect.poll(async () => (await panels()).pages).toMatchObject({
      '/left': { id: original.pages['/left'].id, attached: true, visible: true },
      '/right': { id: original.pages['/right'].id, attached: true, visible: true },
    });
    expect((await panels()).nativePageIds).toEqual(original.nativePageIds);
    const rail = await run.win.locator('#tabstrip').evaluate(el => Math.round(el.getBoundingClientRect().width));
    await expectBounds(rail);
    await expectPaint('/left', [195, 75, 66]);
    await expectPaint('/right', [54, 178, 84]);

    await menu().click();
    await expect.poll(async () => (await panels()).menuOnTop).toBe(true);
    await expect(menu()).toHaveAttribute('aria-expanded', 'true');
    await expectPaint('/left', [195, 75, 66]);
    await expectPaint('/right', [54, 178, 84]);
    await expect.poll(() => clickPage('/right')).toBeGreaterThan(0);
    await expect(menu()).toHaveAttribute('aria-expanded', 'false');
    await expect(exit()).toHaveAccessibleName('Exit split view (right pane focused)');
    expect((await state()).active).toBe(right.id);

    const priorWidth = (await panels()).pages['/right'].bounds.width;
    await fitWindow(true);
    await expect.poll(async () => (await panels()).pages['/right'].bounds.width).toBeLessThan(priorWidth);
    await run.win.locator('#rail-pin').click();
    await expect.poll(async () => (await panels()).pages['/left'].bounds.x).toBeGreaterThan(100);
    await expectBounds(await run.win.locator('#tabstrip').evaluate(el => Math.round(el.getBoundingClientRect().width)));

    await exit().click();
    await expect(exit()).toBeHidden();
    await expect.poll(async () => (await panels()).pages).toMatchObject({
      '/left': { id: original.pages['/left'].id, attached: false },
      '/right': { id: original.pages['/right'].id, attached: true, focused: true },
    });
    await menuSplit(left.id, true);
    await expect(exit()).toBeVisible();
    await expect.poll(() => clickPage('/left')).toBeGreaterThan(0);
    await expect.poll(async () => (await state()).active).toBe(left.id);
    await invoke('dex:close-tab', left.id);
    await expect(exit()).toBeHidden();
    await expect.poll(async () => (await state()).active).toBe(right.id);
    await expect.poll(async () => (await panels()).pages['/right']).toMatchObject({
      id: original.pages['/right'].id, attached: true, focused: true,
    });
    expect(hits).toEqual(['/left', '/right']);

    // A fresh explicit split is presentation only, not restored at restart.
    await select(cold.id);
    await expect.poll(async () => (await panels()).pages['/cold']).toMatchObject({ attached: true, loading: false });
    await menuSplit(right.id, true);
    await expect(exit()).toBeVisible();
    await run.app.close();
    run = null;
    hits.length = 0;
    run = await launchDexerion({ attempts: 1, profile, gpu: 'adaptive' });
    await expect.poll(async () => (await panels()).pages['/cold']).toMatchObject({ attached: true, loading: false });
    await expect(exit()).toBeHidden();
    expect((await state()).split).toBeNull();
    expect(hits).toEqual(['/cold']);
    expect((await panels()).pages['/right']).toBeUndefined();
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
});
