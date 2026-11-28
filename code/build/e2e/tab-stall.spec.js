'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const { launchDexerion } = require('./app');

test('watchdog evidence: an uncommitted document and a committed page with a stalled image', async () => {
  const held = new Map(), visits = [];
  const fixture = http.createServer((req, res) => {
    visits.push([req.method, req.url]);
    if (req.url === '/uncommitted' || req.url === '/image-held') {
      // Deliberately keep the connection open, without sending headers.
      held.set(req.url, { res, at: Date.now() });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('<style>html{background:#36b254}</style>' + (req.url === '/committed'
      ? '<title>Already committed</title><main>Readable healthy content</main><img src="/image-held" alt="">'
      : '<title>Previous page</title><main>Previous healthy content</main><form method="post" action="/uncommitted"><input name="note" value="local-fixture"><button>Send</button></form>'));
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + fixture.address().port;
  let run;
  try {
    run = await launchDexerion({ attempts: 1 });
    const { app, win } = run;
    const invoke = (channel, ...args) => win.evaluate(([name, data]) => window.dexerion.invoke(name, ...data), [channel, args]);
    const state = () => invoke('dex:get-state');
    const getTab = async id => (await state()).tabs.find(t => t.id === id);
    const evaluatePage = (route, expression) => app.evaluate(({ webContents }, [url, js]) =>
      webContents.getAllWebContents().find(wc => wc.getURL() === url)?.executeJavaScript(js), [origin + route, expression]);
    const peek = (route, paint = false) => app.evaluate(async ({ BrowserWindow, webContents, nativeImage }, [url, paint]) => {
      const wc = webContents.getAllWebContents().find(w => w.getURL() === url);
      if (!wc) return null;
      const host = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('/shell.html'));
      const view = host.contentView.children.find(v => v.webContents === wc);
      const viewVisible = Boolean(view?.getVisible());
      let pixel;
      if (viewVisible && paint) {
        const debug = wc.debugger;
        let detach = false;
        try {
          if (!debug.isAttached()) { debug.attach('1.3'); detach = true; }
          const { data } = await debug.sendCommand('Page.captureScreenshot', {
            format: 'png', clip: { x: 2, y: 2, width: 4, height: 4, scale: 1 },
          });
          pixel = Array.from(nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap().subarray(0, 4));
        } catch {} finally {
          if (detach && debug.isAttached()) debug.detach();
        }
      }
      const green = Boolean(pixel && pixel[3] >= 250 && pixel[1] > 150 && Math.max(pixel[0], pixel[2]) < 130);
      return { title: wc.getTitle(), mainLoading: wc.isLoadingMainFrame(), loading: wc.isLoading(), viewVisible, green };
    }, [origin + route, paint]);
    const pending = win.locator('#tab-failure');
    const nav = win.locator('[data-nav=reload]');

    await expect.poll(async () => Boolean((await state()).active)).toBe(true);
    const precommit = await invoke('dex:new-tab', origin + '/previous', false);
    await expect.poll(() => peek('/previous', true)).toMatchObject({ title: 'Previous page', green: true });
    await evaluatePage('/previous', 'document.querySelector("form").requestSubmit()');
    await expect.poll(() => held.has('/uncommitted')).toBe(true);
    const committed = await invoke('dex:new-tab', origin + '/committed', true);
    await expect.poll(() => held.has('/image-held')).toBe(true);
    await expect.poll(() => peek('/committed')).toMatchObject({ title: 'Already committed', loading: true });
    await expect(nav).toHaveAttribute('data-mode', 'stop');
    expect(await peek('/previous')).toMatchObject({ mainLoading: true, viewVisible: true });
    const initialPosts = visits.filter(([method, path]) => method === 'POST' && path === '/uncommitted').length;
    expect(initialPosts).toBeGreaterThan(0);

    await expect.poll(async () => (await getTab(precommit)).loading, { timeout: 36000 }).toBe(false);
    await expect(nav).toHaveAttribute('data-mode', 'reload');
    await expect(pending).toBeHidden();
    expect(held.get('/uncommitted').res.destroyed).toBe(false);
    expect(await peek('/previous', true)).toMatchObject({ mainLoading: true, loading: true, viewVisible: true, green: true });
    expect(visits.filter(([method, path]) => method === 'POST' && path === '/uncommitted')).toHaveLength(initialPosts);
    console.log('Baseline: header-held main-frame request still pending, previous green view paints, watchdog removed Stop at', Date.now() - held.get('/uncommitted').at, 'ms');

    await invoke('dex:activate-tab', committed);
    await expect.poll(async () => (await getTab(committed)).loading, { timeout: 36000 }).toBe(false);
    await expect(pending).toBeHidden();
    expect(held.get('/image-held').res.destroyed).toBe(false);
    await expect.poll(() => peek('/committed', true)).toMatchObject({ loading: true, viewVisible: true, green: true });
    console.log('Baseline: committed content still paints while its image remains held; no stalled-navigation notice needed');
  } finally {
    for (const { res } of held.values()) res.destroy();
    if (run) { await run.app.close(); fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
    await new Promise(resolve => fixture.close(resolve));
  }
});
