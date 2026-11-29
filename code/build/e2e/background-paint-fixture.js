'use strict';

const { expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const { launchDexerion } = require('./app');
const { compareDesktopPixel } = require('./desktop-pixel-fixture');

// A synthetic first response waits for the browser to detach its view. A
// distinct paint color and document title prevent a stale pre-navigation
// frame from passing either the select-again or reload check.
async function checkBackgroundPaint({ minimize = false } = {}) {
  let deliver, requests = 0;
  function reply(res, title, color) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><meta charset="utf-8"><title>' + title + '</title>' +
      '<style>html{background:' + color + '}</style><h1>' + title + '</h1>');
  }
  const fixture = http.createServer((req, res) => {
    if (req.url === '/pending') {
      if (++requests === 1) {
        deliver = () => reply(res, 'Committed in the background', '#36b254');
        return; // send no headers until the originating tab is out of view
      }
      reply(res, 'Fresh response after reload', '#e6b731');
    } else if (req.url === '/other') reply(res, 'Other active tab', '#3a69cf');
    else if (req.url === '/initial') reply(res, 'Initially committed document', '#c34b42');
    else { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + fixture.address().port;
  let run;
  try {
    // This leaves the normal platform GPU policy in effect, rather than
    // forcing software mode as the general Playwright launcher does.
    run = await launchDexerion({ attempts: 1, gpu: 'adaptive' });
    const { app, win } = run;
    const invoke = (channel, ...args) => win.evaluate(([name, data]) => window.dexerion.invoke(name, ...data), [channel, args]);
    const active = async () => (await invoke('dex:get-state')).active;
    const expectedEngine = process.env.DEX_E2E_COMPARE_ENGINE;
    if (expectedEngine) expect(await app.evaluate(() => process.versions.electron)).toBe(expectedEngine);
    async function assertDesktopFirst(route, rgb) {
      if (!expectedEngine) return;
      const [r, g, b] = rgb;
      const url = origin + route;
      await expect.poll(() => compareDesktopPixel(app, url, [b, g, r, 255]),
        { message: 'actual desktop color before CDP for engine ' + expectedEngine })
        .toMatchObject({ status: 'matched' });
      const visibility = () => app.evaluate(({ webContents }, url) =>
        webContents.getAllWebContents().find(w => w.getURL() === url)
          ?.executeJavaScript('document.visibilityState'), url);
      await expect.poll(visibility).toBe('visible');
    }

    const select = async id => {
      await win.locator(`[data-tab-id="${id}"] .tab-select`).click();
      await expect.poll(active).toBe(id);
    };
    const snapshot = (route, paint = false) => app.evaluate(async ({ BrowserWindow, webContents, nativeImage }, [url, paint]) => {
      const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
      const wc = webContents.getAllWebContents().find(w => w.getURL() === url);
      if (!owner || !wc) return null;
      const view = owner.contentView.children.find(v => v.webContents === wc);
      const visible = Boolean(view?.getVisible());
      let pixel, captureError;
      if (paint && visible) {
        const debug = wc.debugger;
        let detach = false;
        try {
          if (!debug.isAttached()) { debug.attach('1.3'); detach = true; }
          const { data } = await debug.sendCommand('Page.captureScreenshot', {
            format: 'png', clip: { x: 2, y: 2, width: 6, height: 6, scale: 1 },
          });
          pixel = [...nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap().subarray(0, 4)];
        } catch (error) {
          captureError = error.message;
        } finally {
          if (detach && debug.isAttached()) debug.detach();
        }
      }
      const sideHigh = Math.max(pixel?.[0] ?? 0, pixel?.[2] ?? 0);
      const sideLow = Math.min(pixel?.[0] ?? 0, pixel?.[2] ?? 0);
      let color;
      if (pixel?.[3] >= 250) {
        if (pixel[1] > 145 && sideHigh < 130) color = 'green';
        else if (pixel[1] > 140 && sideHigh > 200 && sideLow < 90) color = 'amber';
        else if (pixel[1] < 130 && sideHigh > 175 && sideLow < 135) color = 'red';
      }
      return {
        id: wc.id, url: wc.getURL(), title: wc.getTitle(),
        mainLoading: wc.isLoadingMainFrame(), loading: wc.isLoading(),
        minimized: owner.isMinimized(), attached: Boolean(view), visible,
        bounds: view?.getBounds(), content: owner.getContentBounds(), color, pixel, captureError,
      };
    }, [origin + route, paint]);
    const setMinimized = minimize => app.evaluate(({ BrowserWindow }, flag) => {
      const owner = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
      if (flag) owner.minimize();
      else { owner.restore(); owner.focus(); }
    }, minimize);
    const expectFit = ({ bounds, content }) => {
      expect(bounds.x).toBeGreaterThan(0);
      expect(bounds.y).toBeGreaterThan(0);
      expect(bounds.width).toBeGreaterThan(0);
      expect(bounds.height).toBeGreaterThan(0);
      expect(bounds.x + bounds.width).toBe(content.width);
      expect(bounds.y + bounds.height).toBe(content.height);
    };
    await expect.poll(async () => Boolean(await active())).toBe(true);
    const source = await invoke('dex:new-tab', origin + '/initial', false);
    const other = await invoke('dex:new-tab', origin + '/other', true);
    await assertDesktopFirst('/initial', [195, 75, 66]);
    await expect.poll(() => snapshot('/initial', true), { message: 'first page attached and painted red' }).toMatchObject({
      title: 'Initially committed document', color: 'red', attached: true, visible: true, loading: false,
    });
    await expect.poll(() => snapshot('/other')).toMatchObject({ title: 'Other active tab', attached: false });
    const original = await snapshot('/initial');
    expectFit(original);

    await invoke('dex:navigate', source, origin + '/pending');
    await expect.poll(() => Boolean(deliver), { message: 'HTTP request is still waiting for any response headers' }).toBe(true);
    await expect.poll(() => snapshot('/initial')).toMatchObject({
      id: original.id, attached: true, visible: true, mainLoading: true,
    });
    await select(other);
    await expect.poll(() => snapshot('/other')).toMatchObject({ attached: true, visible: true });
    await expect.poll(() => snapshot('/initial')).toMatchObject({ id: original.id, attached: false, mainLoading: true });
    expect(await snapshot('/pending')).toBeNull();

    if (minimize) {
      await setMinimized(true);
      await expect.poll(() => snapshot('/other'), { message: 'native window is minimized and no tab view is attached' })
        .toMatchObject({ minimized: true, attached: false, visible: false });
    }
    deliver();
    // Verify the target's own WebContents commits while still detached;
    // do not mistake a shell URL update for a completed document.
    await expect.poll(() => snapshot('/pending'), { message: 'new document completes in the detached tab' }).toMatchObject({
      id: original.id, url: origin + '/pending', title: 'Committed in the background',
      mainLoading: false, loading: false, attached: false, visible: false, minimized: minimize,
    });
    expect(requests).toBe(1);
    if (minimize) {
      await setMinimized(false);
      await expect.poll(() => snapshot('/other'), { message: 'restore reattaches the still-selected tab only' })
        .toMatchObject({ minimized: false, attached: true, visible: true });
      expect(await snapshot('/pending')).toMatchObject({ attached: false, visible: false });
    }
    await select(source);
    await assertDesktopFirst('/pending', [54, 178, 84]);
    await expect.poll(() => snapshot('/pending', true), { message: 'switching back paints the new green tab surface' }).toMatchObject({
      id: original.id, title: 'Committed in the background', attached: true, visible: true, color: 'green',
    });
    expectFit(await snapshot('/pending'));
    expect(await snapshot('/other')).toMatchObject({ attached: false, visible: false });

    await win.getByRole('button', { name: 'Reload page' }).click();
    if (expectedEngine) await expect.poll(() => snapshot('/pending')).toMatchObject({ title: 'Fresh response after reload' });
    await assertDesktopFirst('/pending', [230, 183, 49]);
    await expect.poll(() => snapshot('/pending', true), { message: 'reload commits and paints an independent amber response' }).toMatchObject({
      id: original.id, title: 'Fresh response after reload', attached: true, visible: true, loading: false, color: 'amber',
    });
    expectFit(await snapshot('/pending'));
    expect(requests).toBe(2);
  } finally {
    fixture.closeAllConnections();
    try {
      if (run) {
        await run.app.close();
        fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    } finally {
      await new Promise(resolve => fixture.close(resolve));
    }
  }
}
module.exports = { checkBackgroundPaint };
