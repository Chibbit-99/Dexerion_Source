'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');

test('the actual AppImage launcher opens a URL in its packaged browser', async () => {
  const executable = process.env.DEX_E2E_PACKAGED_EXECUTABLE;
  const fallback = process.env.APPIMAGE_EXTRACT_AND_RUN;
  test.skip(process.platform !== 'linux' || !executable?.endsWith('.AppImage') || fallback !== '1',
    'Requires the actual Linux AppImage in explicit extract-and-run mode');
  const fixture = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><meta charset="utf-8"><title>Dexerion AppImage fixture</title><h1>Packaged browser works</h1>');
  });
  await new Promise((resolve, reject) => fixture.once('error', reject).listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + fixture.address().port + '/packaged';
  let run;
  try {
    run = await launchDexerion({ args: [url], attempts: 2 });
    const { app, win, profile } = run;
    const paths = await app.evaluate(({ app }) => ({
      packaged: app.isPackaged,
      image: process.env.APPIMAGE || null,
      userData: app.getPath('userData'),
    }));
    expect(paths.packaged).toBe(true);
    expect(paths.image && fs.realpathSync(paths.image)).toBe(fs.realpathSync(executable));
    expect(path.resolve(paths.userData)).toBe(path.resolve(profile));
    await expect.poll(() => win.evaluate(() => window.dexerion.invoke('dex:get-state').then(s =>
      s.tabs.some(t => t.title === 'Dexerion AppImage fixture' && t.url.endsWith('/packaged') && !t.loading)))).toBe(true);
    await expect.poll(() => app.evaluate(async ({ webContents }, target) => {
      const wc = webContents.getAllWebContents().find(c => !c.isDestroyed() && c.getURL() === target);
      return wc ? wc.executeJavaScript('document.querySelector("h1")?.textContent') : null;
    }, url)).toBe('Packaged browser works');
  } finally {
    if (run) {
      try { await run.app.close(); }
      finally { fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }); }
    }
    fixture.closeAllConnections();
    await new Promise(resolve => fixture.close(resolve));
  }
});
