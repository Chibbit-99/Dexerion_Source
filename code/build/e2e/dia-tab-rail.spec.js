'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const { launchDexerion } = require('./app');

test('the default rail lays out real pinned tabs as tiles only while expanded', async () => {
  const run = await launchDexerion({ attempts: 1 });
  const { app, win } = run;
  const rail = win.locator('#tabstrip');
  const tiles = rail.locator('#tabs > .tab.pinned');
  const tabs = rail.locator('#tabs');
  const invoke = (name, ...args) => win.evaluate(([name, args]) => window.dexerion.invoke(name, ...args), [name, args]);
  const setRail = mode => win.evaluate(mode => window.DexSidebarRailSettings.apply({ railMode: mode }), mode);
  const rects = locator => locator.evaluateAll(rows => rows.map(row => {
    const { x, y, width } = row.getBoundingClientRect();
    return { x, y, width };
  }));

  try {
    await expect.poll(() => win.evaluate(() => Boolean(window.DexSidebarRailSettings))).toBe(true);
    await setRail('expanded');
    await expect(rail).toHaveClass(/rail-open/);
    await expect(tiles).toHaveCount(0);
    await expect(tabs).toHaveCSS('display', 'flex');
    await expect(rail.locator('#sidebar-tool-dock')).toBeHidden();

    for (let i = 0; i < 4; i++) {
      const id = await invoke('dex:new-tab', 'about:blank', false);
      await invoke('dex:tab-pin', id, true);
    }
    await expect(tiles).toHaveCount(4);
    await expect(tabs).toHaveCSS('display', 'grid');
    const normal = rail.locator('#tabs > .tab:not(.pinned)').first();
    const [a, b, c, d] = await rects(tiles);
    expect(a.y).toBe(b.y);
    expect(a.y).toBe(c.y);
    expect(d.y).toBeGreaterThan(a.y);
    expect(a.x).toBeLessThan(b.x);
    expect(b.x).toBeLessThan(c.x);
    expect((await rects(normal))[0].width).toBeGreaterThan(a.width * 2);

    const visibleIds = () => tiles.evaluateAll(rows => rows.map(row => row.dataset.tabId));
    const [firstId, secondId, thirdId, fourthId] = await visibleIds();
    // Drop on the tile's right edge while staying in its upper half. The old
    // vertical-axis logic incorrectly ordered this as "before" the target.
    await win.evaluate(([fromId, toId]) => {
      const target = document.querySelector('[data-tab-id="' + toId + '"]');
      const bounds = target.getBoundingClientRect();
      const dataTransfer = new DataTransfer();
      dataTransfer.setData('text/tab', fromId);
      dataTransfer.setData('text/tab-pin', '1');
      const coords = { bubbles: true, cancelable: true, dataTransfer,
        clientX: bounds.right - 3, clientY: bounds.top + 3 };
      target.dispatchEvent(new DragEvent('dragover', coords));
      target.dispatchEvent(new DragEvent('drop', coords));
    }, [firstId, secondId]);
    await expect.poll(visibleIds).toEqual([secondId, firstId, thirdId, fourthId]);

    const first = tiles.first();
    const select = first.locator('.tab-select');
    await expect(select).toHaveAttribute('aria-label', /\(pinned\)$/);
    await select.press('Enter');
    await expect(select).toHaveAttribute('aria-current', 'page');
    await expect(first.locator('.tab-pin-btn')).toHaveCSS('opacity', '1');
    await expect(first).not.toHaveAttribute('data-multi-selected', '');

    // Narrow, short native window keeps the same list and its existing scroll.
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
      win.setContentSize(550, 360);
    });
    await expect(tabs).toHaveCSS('overflow-y', 'auto');
    await setRail('compact');
    await expect(rail).toHaveClass(/rail-collapsed/);
    await expect(tabs).toHaveCSS('display', 'flex');
    const compact = await rects(tiles);
    expect(new Set(compact.map(row => row.x)).size).toBe(1);
    expect(new Set(compact.map(row => row.y)).size).toBe(4);
    await expect(rail.getByRole('button', { name: 'Workspaces' })).toBeVisible();

    await setRail('expanded');
    await expect(tiles).toHaveCount(4);
    await first.locator('.tab-pin-btn').press('Enter');
    await expect(tiles).toHaveCount(3);
    await expect(rail.locator('#sidebar-tool-dock')).toBeHidden();
  } finally {
    await run.app.close();
    fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
  }
});
