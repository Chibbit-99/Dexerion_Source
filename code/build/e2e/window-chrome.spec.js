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

test('the integrated titlebar reserves space for native window controls', async () => {
  test.skip(!['win32', 'linux'].includes(process.platform), 'Native overlay is enabled on Windows and Linux.');
  await withWindow(async ({ app, win }) => {
    const titlebar = win.locator('#window-titlebar');
    await expect(titlebar).toBeVisible();
    const geometry = await win.evaluate(() => {
      const overlay = navigator.windowControlsOverlay.getTitlebarAreaRect();
      const drag = document.querySelector('#window-title-drag').getBoundingClientRect();
      return {
        viewportWidth: innerWidth, dragWidth: drag.width, dragLeft: drag.left,
        overlayWidth: overlay.width, overlayLeft: overlay.left,
        height: overlay.height, toolbarTop: document.querySelector('#toolbar').getBoundingClientRect().top,
        dragStyle: getComputedStyle(document.querySelector('#window-title-drag')).webkitAppRegion,
      };
    });
    expect(geometry.overlayWidth).toBeLessThan(geometry.viewportWidth);
    expect(geometry.dragWidth).toBeCloseTo(geometry.overlayWidth, 0);
    expect(geometry.dragLeft).toBeCloseTo(geometry.overlayLeft, 0);
    expect(geometry.toolbarTop).toBeCloseTo(geometry.height, 0);
    expect(geometry.dragStyle).toBe('drag');
    await expect.poll(() => app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'))
        ?.contentView.children.some(view => view.getBounds().y > 0 && view.getBounds().height > 0))).toBe(true);
    await win.evaluate(() => window.dexerion.invoke('dex:settings-save', { theme: 'light', accent: '#28516a' }));
    await expect(titlebar).toHaveCSS('background-color', 'rgb(249, 249, 249)');
    await expect(win.locator('#window-title-drag svg')).toHaveCSS('color', 'rgb(40, 81, 106)');

    const fullscreen = () => win.evaluate(() => window.dexerion.invoke('dex:browser-command', 'fullscreen'));
    await fullscreen();
    await expect(titlebar).toBeHidden();
    await expect.poll(async () => (await win.locator('#toolbar').boundingBox()).y).toBe(0);
    await fullscreen();
    await expect(titlebar).toBeVisible();
    await expect.poll(async () => (await win.locator('#toolbar').boundingBox()).y).toBeCloseTo(geometry.height, 0);
  });
});

test('system titlebar can be restored at launch', async () => {
  await withWindow(async ({ win }) => {
    await expect(win.locator('#window-titlebar')).toBeHidden();
    await expect(win.locator('#toolbar')).toBeVisible();
    expect(await win.evaluate(() => navigator.windowControlsOverlay?.visible ?? false)).toBe(false);
  }, ['--native-titlebar']);
});

test('Adaptive GPU paints a background document after minimizing and restoring its window', async () => {
  test.skip(!['win32', 'linux'].includes(process.platform), 'Native minimize and Desktop test matrix cover Windows and Linux.');
  await checkBackgroundPaint({ minimize: true });
});
