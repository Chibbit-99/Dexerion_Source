'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const { checkBackgroundPaint } = require('./background-paint-fixture');
const { compareDesktopPixel } = require('./desktop-pixel-fixture');
const fs = require('node:fs');
const http = require('node:http');

async function withWindow(fn, args = [], options = {}) {
  const run = await launchDexerion({ attempts: 1, args, ...options });
  try { await fn(run); }
  finally {
    try { await run.app.close(); }
    finally { fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  }
}

async function inlineGeometry(win) {
  return win.evaluate(() => {
    const overlay = navigator.windowControlsOverlay.getTitlebarAreaRect();
    const rect = selector => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height };
    };
    const controls = document.getElementById('toolbar-controls');
    const drag = document.getElementById('window-drag-handle');
    const body = document.documentElement;
    return {
      viewportWidth: innerWidth,
      safe: { left: overlay.left, right: overlay.right, top: overlay.top, height: overlay.height },
      toolbar: rect('#toolbar'),
      rail: rect('#tabstrip'),
      railSettings: rect('#rail-settings-btn'),
      workspace: rect('#workspace-btn'),
      controls: rect('#toolbar-controls'),
      menu: rect('#menu-btn'),
      drag: rect('#window-drag-handle'),
      address: rect('#omnibox'),
      dragStyle: getComputedStyle(drag).webkitAppRegion,
      controlsStyle: getComputedStyle(controls).webkitAppRegion,
      chrome: Number.parseInt(body.style.getPropertyValue('--chrome-h'), 10),
    };
  });
}

function expectInline(geometry) {
  expect(geometry.safe.height).toBeGreaterThan(0);
  expect(geometry.safe.right - geometry.safe.left).toBeLessThan(geometry.viewportWidth);
  expect(geometry.toolbar.top).toBe(0);
  expect(geometry.rail.top).toBe(0);
  expect(geometry.toolbar.height).toBeGreaterThanOrEqual(geometry.safe.height);
  expect(geometry.drag.height).toBeGreaterThanOrEqual(geometry.safe.height - 2);
  for (const control of [geometry.controls, geometry.menu, geometry.drag]) {
    expect(control.left).toBeGreaterThanOrEqual(geometry.safe.left - 1);
    expect(control.right).toBeLessThanOrEqual(geometry.safe.right + 1);
  }
  const addressCenter = geometry.address.top + geometry.address.height / 2;
  const captionCenter = geometry.safe.top + geometry.safe.height / 2;
  expect(Math.abs(addressCenter - captionCenter)).toBeLessThanOrEqual(3);
  expect(geometry.dragStyle).toBe('drag');
  expect(geometry.controlsStyle).toBe('no-drag');
}

test('native caption controls share the address row without overlapping browser controls', async () => {
  test.skip(!['win32', 'linux'].includes(process.platform), 'Native overlay is enabled on Windows and Linux.');
  await withWindow(async ({ app, win }) => {
    const root = win.locator('html');
    const drag = win.locator('#window-drag-handle');
    await expect(win.locator('#window-titlebar')).toHaveCount(0);
    await expect(drag).toBeVisible();
    await expect(async () => expectInline(await inlineGeometry(win))).toPass({ timeout: 6000 });
    const geometry = await inlineGeometry(win);
    await expect.poll(() => app.evaluate(({ BrowserWindow }, chrome) =>
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'))
        ?.contentView.children.some(view => view.getBounds().y === chrome && view.getBounds().height > 0),
    geometry.chrome)).toBe(true);

    await win.evaluate(() => window.dexerion.invoke('dex:settings-save', { theme: 'light', accent: '#28516a' }));
    await expect(root).toHaveAttribute('data-theme', 'light');
    await expect(async () => expectInline(await inlineGeometry(win))).toPass({ timeout: 6000 });

    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html')).setContentSize(610, 450);
    });
    await expect.poll(() => win.evaluate(() => innerWidth)).toBe(610);
    // A viewport resize is delivered before the native caption safe rect on
    // some Linux window managers. Wait for the whole invariant, without
    // accepting an unreserved overlay or changing the product behavior.
    await expect(async () => expectInline(await inlineGeometry(win))).toPass({ timeout: 6000 });
    const menu = win.getByRole('button', { name: 'Open menu' });
    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await win.locator('#omnibox').click();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(win.locator('#omnibox')).toBeFocused();
    await expect(win.locator('#rail-settings-btn')).toBeVisible();

    // Actual Windows/Linux runner bounds above, plus a left-caption layout
    // exercise for desktops where neither runner actually has the left edge.
    await win.evaluate(() => {
      const root = document.documentElement;
      root.setAttribute('data-window-caption-left', '');
      root.style.setProperty('--window-caption-x', '125px');
      root.style.setProperty('--window-caption-width', 'calc(100vw - 125px)');
    });
    const left = await inlineGeometry(win);
    expect(left.controls.left).toBeGreaterThanOrEqual(125);
    expect(left.railSettings.top).toBeGreaterThanOrEqual(left.safe.height);
    expect(left.workspace.top).toBeGreaterThanOrEqual(left.safe.height);
    expect(left.toolbar.top).toBe(0);
    await win.evaluate(() => {
      const root = document.documentElement;
      root.toggleAttribute('data-window-caption-left', navigator.windowControlsOverlay.getTitlebarAreaRect().x > 4);
      root.style.removeProperty('--window-caption-x');
      root.style.removeProperty('--window-caption-width');
    });

    const fullscreen = () => win.evaluate(() => window.dexerion.invoke('dex:browser-command', 'fullscreen'));
    await fullscreen();
    await expect(drag).toBeHidden();
    await expect.poll(async () => (await win.locator('#toolbar').boundingBox()).y).toBe(0);
    await fullscreen();
    await expect(drag).toBeVisible();
    await expect(async () => expectInline(await inlineGeometry(win))).toPass({ timeout: 6000 });
  });
});

test('system titlebar can be restored at launch', async () => {
  await withWindow(async ({ win }) => {
    await expect(win.locator('#window-drag-handle')).toBeHidden();
    await expect(win.locator('#toolbar')).toBeVisible();
    await expect.poll(async () => (await win.locator('#toolbar').boundingBox()).y).toBe(0);
    expect(await win.evaluate(() => navigator.windowControlsOverlay?.visible ?? false)).toBe(false);
  }, ['--native-titlebar']);
});

test('Adaptive GPU paints a background document after minimizing and restoring its window', async () => {
  test.skip(!['win32', 'linux'].includes(process.platform), 'Native minimize and Desktop test matrix cover Windows and Linux.');
  await checkBackgroundPaint({ minimize: true });
});

test('live tabs remain visible through window resize, switching, reload and close without opening a menu', async () => {
  test.skip(!['win32', 'linux'].includes(process.platform), 'Desktop paint matrix covers Windows and Linux.');
  const pages = {
    '/green': { title: 'Green resize fixture', rgb: [54, 178, 84] },
    '/blue': { title: 'Blue resize fixture', rgb: [58, 105, 207] },
  };
  const hits = [];
  const reloadRgb = [206, 73, 93];
  const server = http.createServer((req, res) => {
    const page = Object.hasOwn(pages, req.url) ? pages[req.url] : null;
    if (!page) { res.writeHead(404); res.end(); return; }
    hits.push(req.url);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    const reloaded = req.url === '/blue' && hits.filter(route => route === '/blue').length > 1;
    const color = reloaded ? reloadRgb : page.rgb;
    res.end('<!doctype html><html data-paint-generation="' + (reloaded ? 'second' : 'first') +
      '"><title>' + page.title + '</title><style>html{background:rgb(' + color.join(',') + ')}</style>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  try {
    await withWindow(async ({ app, win }) => {
      const invoke = (channel, ...args) => win.evaluate(([name, data]) => window.dexerion.invoke(name, ...data), [channel, args]);
      const state = () => invoke('dex:get-state');
      const row = id => win.locator(`[data-tab-id="${id}"]`);
      const resize = narrow => app.evaluate(({ BrowserWindow, screen }, narrow) => {
        const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
        const work = screen.getPrimaryDisplay().workArea;
        owner.setBounds({ x: work.x + 16, y: work.y + 16, width: Math.min(work.width - 48, narrow ? 610 : 880),
          height: Math.min(work.height - 48, narrow ? 450 : 580) });
        owner.focus();
      }, narrow);
      const settled = (route, id, other) => app.evaluate(({ BrowserWindow, webContents }, [origin, route, id, other]) => {
        const wc = webContents.getAllWebContents().find(page => page.getURL() === origin + route);
        const owner = BrowserWindow.getAllWindows().find(w => w.contentView.children.some(v => v.webContents === wc));
        if (!owner) return null;
        const views = owner.contentView.children;
        const view = wc && views.find(v => v.webContents === wc);
        const box = view?.getBounds();
        const content = owner.getContentBounds();
        return {
          rendererId: wc?.id, sameRenderer: id === null || wc?.id === id,
          loaded: Boolean(wc && !wc.isLoading()),
          attached: Boolean(view), visible: Boolean(view?.getVisible()), bounds: box,
          otherAttached: views.some(v => v.webContents?.getURL() === origin + other),
          fillsWindow: Boolean(box && box.x >= 0 && box.y >= 0 && box.width > 80 && box.height > 80 &&
            box.x + box.width === content.width && box.y + box.height === content.height),
          width: content.width,
        };
      }, [origin, route, id, other]);
      const capture = route => app.evaluate(async ({ webContents, nativeImage }, url) => {
        const wc = webContents.getAllWebContents().find(page => page.getURL() === url);
        if (!wc) return { status: 'no-web-contents' };
        const debug = wc.debugger;
        let attached = false;
        try {
          if (!debug.isAttached()) { debug.attach('1.3'); attached = true; }
          const { data } = await debug.sendCommand('Page.captureScreenshot', {
            format: 'png', clip: { x: 12, y: 12, width: 6, height: 6, scale: 1 },
          });
          const pixel = [...nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap().subarray(0, 4)];
          return { status: pixel.length === 4 ? 'captured' : 'empty-bitmap', pixel };
        } catch { return { status: 'capture-failed' }; }
        finally { if (attached && debug.isAttached()) debug.detach(); }
      }, origin + route);
      async function expectPage(route, other, sameRenderer, phase, rgb = pages[route].rgb) {
        await expect.poll(() => settled(route, sameRenderer, other), { message: phase + ': attached live render view fills current bounds' })
          .toMatchObject({ sameRenderer: true, loaded: true, attached: true, visible: true, otherAttached: false, fillsWindow: true });
        const [r, g, b] = rgb;
        const expected = [b, g, r, 255];
        // Check the composed desktop BEFORE asking Chromium for a capture:
        // a screenshot request can itself cause a new frame to be painted.
        if (process.env.GITHUB_ACTIONS === 'true' && process.env.DEX_E2E_DESKTOP_PIXELS === '1') {
          await expect.poll(() => compareDesktopPixel(app, origin + route, expected), { message: phase + ': composed desktop paint' })
            .toMatchObject({ status: 'matched' });
        }
        await expect.poll(() => capture(route), { message: phase + ': Chromium surface paint' })
          .toEqual({ status: 'captured', pixel: expected });
        return settled(route, sameRenderer, other);
      }
      await resize(false);
      const green = await invoke('dex:new-tab', origin + '/green', false);
      const initial = await expectPage('/green', '/blue', null, 'Initial green');
      const blue = await invoke('dex:new-tab', origin + '/blue', false);
      const second = await expectPage('/blue', '/green', null, 'Initial blue');
      await resize(true);
      await row(green).getByRole('button', { name: pages['/green'].title, exact: true }).click();
      await expect.poll(async () => (await state()).active).toBe(green);
      await expect.poll(async () => (await settled('/green', initial.rendererId, '/blue'))?.width).toBeLessThan(initial.width);
      await expectPage('/green', '/blue', initial.rendererId, 'Green after narrow switch');

      await row(blue).getByRole('button', { name: pages['/blue'].title, exact: true }).click();
      await expectPage('/blue', '/green', second.rendererId, 'Blue after narrow switch');

      // Exercise Reload on an already painted, switched-to tab with no menu
      // opened. Different colors distinguish the new frame from stale pixels.
      const reload = win.getByRole('button', { name: 'Reload page', exact: true });
      await expect(reload).toBeEnabled();
      await reload.click();
      await expect.poll(() => hits.filter(route => route === '/blue').length, { message: 'Reload reached the local server' }).toBe(2);
      await expect.poll(() => app.evaluate(async ({ webContents }, url) => {
        const wc = webContents.getAllWebContents().find(page => page.getURL() === url);
        if (!wc || wc.isLoadingMainFrame()) return 'not-committed';
        try {
          return (await wc.executeJavaScript('document.documentElement.dataset.paintGeneration')) || 'no-marker';
        } catch { return 'marker-unavailable'; }
      }, origin + '/blue'), { message: 'Reload committed the replacement document' }).toBe('second');
      await expectPage('/blue', '/green', second.rendererId, 'After reload with no menu', reloadRgb);
      await resize(false);
      await row(blue).hover();
      await row(blue).getByRole('button', { name: 'Close ' + pages['/blue'].title, exact: true }).click();
      await expect.poll(async () => (await state()).active).toBe(green);
      await expect.poll(async () => (await settled('/green', initial.rendererId, '/blue'))?.width).toBe(initial.width);
      await expectPage('/green', '/blue', initial.rendererId, 'Green after active tab closed and size restored');
      const otherId = await invoke('dex:new-window', 'about:blank');
      let peerShell;
      await expect.poll(async () => {
        for (const page of app.windows()) {
          if (page === win || !page.url().includes('/shell.html')) continue;
          const peer = await page.evaluate(() => window.dexerion.invoke('dex:get-state')).catch(() => null);
          if (peer?.winId === otherId && peer.active) { peerShell = page; return true; }
        }
        return false;
      }).toBe(true);
      const owner = await app.browserWindow(win), peer = await app.browserWindow(peerShell);
      await peer.evaluate(w => w.minimize());
      await expect.poll(() => peer.evaluate(w => w.isMinimized())).toBe(true);
      await owner.evaluate(w => w.focus());
      const plan = async () => {
        const { signals, plan } = await invoke('dex:power-state');
        return { focused: signals.focused, minimized: signals.minimized, tier: plan?.gpuTier, sampleMetrics: plan?.sampleMetrics };
      };
      await expect.poll(plan).toMatchObject({ focused: true, minimized: false, sampleMetrics: true });
      await expectPage('/green', '/blue', initial.rendererId, 'Green while the other browser window is minimized');
      await owner.evaluate(w => w.minimize());
      await expect.poll(plan).toMatchObject({ focused: false, minimized: true, tier: 'suspended', sampleMetrics: false });
      await owner.evaluate(w => { w.restore(); w.focus(); });
      await expect.poll(plan).toMatchObject({ focused: true, minimized: false, sampleMetrics: true });
      await expectPage('/green', '/blue', initial.rendererId, 'Green after restoring one of two minimized windows');
      await peer.evaluate(w => w.close());
      expect(hits).toEqual(['/green', '/blue', '/blue']);
      await expect(win.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'false');
    }, [], { gpu: 'adaptive' });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
