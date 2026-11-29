'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const { checkBackgroundPaint } = require('./background-paint-fixture');
const { compareSyntheticDesktopColor } = require('./desktop-pixel-fixture');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

async function withWindow(fn, args = []) {
  const run = await launchDexerion({ attempts: 1, args });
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

test('discarded tab paints on the final desktop after wake, reload and restore', async () => {
  test.skip(!['win32', 'linux'].includes(process.platform) || process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.DEX_E2E_DESKTOP_PIXELS !== '1' || process.env.DEX_E2E_SLEEP_DESKTOP_PIXELS !== '1',
  'opt-in Windows or X11 workflow with an isolated desktop');
  if (process.platform === 'linux') expect(process.env.DISPLAY, 'the enabled Linux test has an X11 display').toBeTruthy();
  const colors = ['#c34b42', '#36b254', '#e6b731'];
  const calls = [];
  const fixture = http.createServer((req, res) => {
    if (!['/target', '/control'].includes(req.url)) { res.writeHead(404); return res.end(); }
    const count = req.url === '/target' ? calls.push(req.url) : 0;
    const color = count > 0 ? colors[Math.min(2, count - 1)] : '#3a69cf';
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end(`<title>Controlled draw ${count}</title><style>html{background:${color}}</style><main>Loopback paint fixture</main>`);
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + fixture.address().port;
  const source = origin + '/target', controlUrl = origin + '/control';
  let run, profile;
  try {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dexerion-discard-paint-'));
    fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
      onboardingDecision: 'finished', welcomeDaily: false, restoreSession: false,
      // Isolate idle discard from machine-dependent memory pressure.
      memorySaver: false,
    }));
    run = await launchDexerion({ attempts: 2, gpu: 'adaptive', profile });
    const { app, win } = run;
    const runtime = await app.evaluate(() => process.versions.electron);
    console.log(`[discard-paint] electron=${runtime}`);
    await expect(win.locator('#window-drag-handle')).toBeVisible();
    const invoke = (name, ...args) => win.evaluate(([n, a]) => window.dexerion.invoke(n, ...a), [name, args]);
    const tabState = () => invoke('dex:get-state');
    const select = async id => {
      await win.locator(`[data-tab-id="${id}"] .tab-select`).click();
      await expect.poll(async () => (await tabState()).active).toBe(id);
    };
    const native = url => app.evaluate(({ BrowserWindow, webContents }, address) => {
      const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
      const wc = webContents.getAllWebContents().find(w => w.getURL() === address);
      const view = wc && owner?.contentView.children.find(v => v.webContents === wc);
      return wc ? { id: wc.id, title: wc.getTitle(), attached: Boolean(view), visible: Boolean(view?.getVisible()),
        minimized: Boolean(owner?.isMinimized()), loading: wc.isLoadingMainFrame() || wc.isLoading() } : null;
    }, url);
    const painted = async (phase, rgb, url = source) => {
      let sample;
      await expect.poll(async () => (sample = await compareSyntheticDesktopColor(app, url, rgb))?.status, {
        message: `expected a compositor pixel match for ${phase} without any Chromium frame capture for this fixture`,
      }).toBe('matched').catch(error => {
        console.log(`[discard-paint] phase=${phase} ${JSON.stringify(sample)}`);
        throw error;
      });
      console.log(`[discard-paint] phase=${phase} ${JSON.stringify(sample)}`);
    };

    await expect.poll(async () => Boolean((await tabState()).active)).toBe(true);
    const target = await invoke('dex:new-tab', source, false);
    const control = await invoke('dex:new-tab', controlUrl, true);
    await expect.poll(() => native(source)).toMatchObject({ title: 'Controlled draw 1', visible: true, loading: false });
    const priorId = (await native(source)).id;
    await expect.poll(() => native(controlUrl)).toMatchObject({ title: 'Controlled draw 0', loading: false });
    const controlId = (await native(controlUrl)).id;
    await select(control);
    await expect.poll(() => native(controlUrl)).toMatchObject({ id: controlId, attached: true, visible: true, loading: false });
    await painted('other-tab-before-hot-switch', [58, 105, 207], controlUrl);
    await select(target);
    await expect.poll(() => native(source)).toMatchObject({ id: priorId, attached: true, visible: true });
    await painted('hot-switch', [195, 75, 66]);
    expect(calls).toHaveLength(1);

    await select(control);
    expect((await invoke('dex:debloat-set-idle', { ageMs: 60 * 60 * 1000 }))?.ok).toBe(true);
    expect((await invoke('dex:debloat-sweep'))?.ok).toBe(true);
    await expect.poll(async () => (await tabState()).tabs.find(t => t.id === target)?.sleeping).toBe(true);
    await expect.poll(() => app.evaluate(({ webContents }, old) => !webContents.fromId(old), priorId)).toBe(true);
    await expect.poll(() => native(controlUrl)).toMatchObject({ id: controlId, attached: true, visible: true });
    expect(calls).toHaveLength(1);
    await select(target);
    await expect.poll(() => native(source)).toMatchObject({ title: 'Controlled draw 2', attached: true, visible: true, loading: false });
    const replacement = (await native(source)).id;
    expect(replacement).not.toBe(priorId);
    await painted('discarded-wake', [54, 178, 84]);
    expect(calls).toHaveLength(2);

    await win.getByRole('button', { name: 'Reload page' }).click();
    await expect.poll(() => native(source)).toMatchObject({ id: replacement, title: 'Controlled draw 3', loading: false });
    await painted('reload-after-wake', [230, 183, 49]);
    expect(calls).toHaveLength(3);

    const minimize = flag => app.evaluate(({ BrowserWindow }, value) => {
      const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
      if (value) owner.minimize(); else { owner.restore(); owner.focus(); }
    }, flag);
    await minimize(true);
    await expect.poll(() => native(source)).toMatchObject({ id: replacement, attached: false, minimized: true });
    await minimize(false);
    await expect.poll(() => native(source)).toMatchObject({ id: replacement, attached: true, visible: true, minimized: false });
    await painted('restored-after-wake', [230, 183, 49]);
    expect(calls).toHaveLength(3);
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      try { if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
      finally {
        fixture.closeAllConnections();
        await new Promise(resolve => fixture.close(resolve));
      }
    }
  }
});
