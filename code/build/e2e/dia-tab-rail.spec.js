'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const { launchDexerion } = require('./app');

test('the default rail lays out real pinned tabs as tiles only while expanded', async () => {
  const fixture = http.createServer((req, res) => {
    const title = /^\/pinned-[1-4]$/.test(req.url) ? req.url.slice(1) : 'ordinary';
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><title>' + title + '</title>');
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + fixture.address().port;
  let run;
  try {
    run = await launchDexerion({ attempts: 1 });
    const { app, win } = run;
    const rail = win.locator('#tabstrip');
    const tiles = rail.locator('#tabs > .tab.pinned');
    const tabs = rail.locator('#tabs');
    const invoke = (name, ...args) => win.evaluate(([name, args]) => window.dexerion.invoke(name, ...args), [name, args]);
    const setRail = mode => win.evaluate(mode => window.DexSidebarRailSettings.apply({ railMode: mode }), mode);
    const state = () => invoke('dex:get-state');
    const liveLayout = ordinaryId => win.evaluate(ordinaryId => {
      const list = document.querySelector('#tabstrip #tabs');
      const rect = row => {
        if (!row) return null;
        const { x, y, width, height } = row.getBoundingClientRect();
        return { x, y, width, height, id: row.dataset.tabId };
      };
      // Look up rows and measure them in the same JS turn. Shell renders can
      // replace every row between Playwright resolving a locator list and
      // evaluating its handles, leaving a detached row's zero-sized rect.
      return {
        tiles: Array.from(list.querySelectorAll(':scope > .tab.pinned'), rect),
        ordinary: rect(Array.from(list.children).find(row => row.dataset.tabId === ordinaryId)),
      };
    }, ordinaryId);
    async function renderedLayout(ordinaryId) {
      let layout;
      await expect.poll(async () => {
        layout = await liveLayout(ordinaryId);
        return layout.tiles.length === 4 && [...layout.tiles, layout.ordinary].every(r => r && r.width > 0 && r.height > 0);
      }, { message: 'all four pinned rows and the fixture ordinary row have positive live layout bounds' }).toBe(true);
      return layout;
    }

    await expect.poll(() => win.evaluate(() => Boolean(window.DexSidebarRailSettings))).toBe(true);
    await setRail('expanded');
    await expect(rail).toHaveClass(/rail-open/);
    await expect(tiles).toHaveCount(0);
    await expect(tabs).toHaveCSS('display', 'flex');
    await expect(rail.locator('#sidebar-tool-dock')).toBeHidden();

    const fixtures = [];
    for (let i = 1; i <= 4; i++) {
      const title = 'pinned-' + i;
      const id = await invoke('dex:new-tab', base + '/' + title, false);
      expect(await invoke('dex:tab-pin', id, true)).toBe(true);
      fixtures.push({ id, title, pinned: true, loading: false });
    }
    const ordinaryId = await invoke('dex:new-tab', base + '/ordinary', false);
    fixtures.push({ id: ordinaryId, title: 'ordinary', pinned: false, loading: false });
    await expect.poll(async () => {
      const { tabs } = await state();
      return fixtures.map(({ id }) => {
        const row = tabs.find(t => t.id === id);
        return row && { id, title: row.title, pinned: row.pinned, loading: row.loading };
      });
    }).toEqual(fixtures);
    await expect(tiles).toHaveCount(4);
    await expect(tabs).toHaveCSS('display', 'grid');
    const { tiles: [a, b, c, d], ordinary } = await renderedLayout(ordinaryId);
    expect(a.y).toBe(b.y);
    expect(a.y).toBe(c.y);
    expect(d.y).toBeGreaterThan(a.y);
    expect(a.x).toBeLessThan(b.x);
    expect(b.x).toBeLessThan(c.x);
    expect(ordinary.width).toBeGreaterThan(a.width * 2);

    const visibleIds = async () => (await liveLayout(ordinaryId)).tiles.map(row => row.id);
    const [firstId, secondId, thirdId, fourthId] = [a.id, b.id, c.id, d.id];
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
    const { tiles: compact } = await renderedLayout(ordinaryId);
    expect(new Set(compact.map(row => row.x)).size).toBe(1);
    expect(new Set(compact.map(row => row.y)).size).toBe(4);
    await expect(rail.getByRole('button', { name: 'Workspaces' })).toBeVisible();

    await setRail('expanded');
    await expect(tiles).toHaveCount(4);
    await first.locator('.tab-pin-btn').press('Enter');
    await expect(tiles).toHaveCount(3);
    await expect(rail.locator('#sidebar-tool-dock')).toBeHidden();
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      if (run) fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
      fixture.closeAllConnections();
      await new Promise(resolve => fixture.close(resolve));
    }
  }
});
