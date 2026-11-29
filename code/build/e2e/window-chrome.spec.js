'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const { checkBackgroundPaint } = require('./background-paint-fixture');
const fs = require('node:fs');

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
