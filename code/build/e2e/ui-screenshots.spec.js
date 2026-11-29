'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const { sidebarSettings } = require('./sidebar-settings');
const { execFileSync } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');

test('capture the live browser chrome and its native page view', async () => {
  test.skip(process.env.DEX_CAPTURE_UI !== '1' || process.platform !== 'linux', 'Opt-in Linux desktop capture');
  const names = {
    '/field-notes': 'Alpine Field Notes', '/trail-map': 'Trail Map', '/reading': 'Weekend Reading',
    '/journal': 'Travel Journal', '/weather': 'Weather Desk', '/library': 'Reading Library',
  };
  const palette = ['#33665f', '#85485a', '#545a89', '#826135', '#34617e', '#7c5375'];
  const fixture = http.createServer((req, res) => {
    const title = names[req.url] || names['/field-notes'];
    const index = Math.max(0, Object.keys(names).indexOf(req.url));
    const icon = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" rx="6" fill="' +
      palette[index] + '"/><text x="12" y="16.5" fill="white" text-anchor="middle" font-size="13" font-family="sans-serif">' +
      title[0] + '</text></svg>';
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><meta charset="utf-8"><title>${title}</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(icon)}">
<style>
body{margin:0;background:#f4f3eb;color:#192921;font:16px system-ui,sans-serif}
main{max-width:840px;margin:60px auto;padding:0 40px}
small{color:#496652;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
h1{font:600 clamp(33px,5vw,56px) Georgia,serif;letter-spacing:-.035em;margin:12px 0}
.lede{font-size:19px;line-height:1.6;max-width:550px;color:#365147}
svg{display:block;width:100%;height:auto;margin:30px 0;border-radius:12px}
.bottom{display:flex;gap:30px;color:#496652;font-size:14px}
</style>
<main><small>FIELD JOURNAL / ISSUE 01</small><h1>${title}</h1>
<p class="lede">A morning above the tree line. Notes on the long walk into the valley, frost on the grasses, and the first light over the ridge.</p>
<svg viewBox="0 0 840 270" aria-hidden="true"><rect width="840" height="270" fill="#d7e1d0"/><circle cx="664" cy="65" r="34" fill="#f6d085"/><path d="M0 210L124 96l92 55 110-99 157 145 67-62 121 51 88-110 81 88v106H0z" fill="#91a99b"/><path d="M0 230l126-43 171 31 133-46 201 5 209 56v37H0z" fill="#496d5e"/><path d="M0 251l217-41 172 32 194-20 257 48H0z" fill="#253f34"/></svg>
<div class="bottom"><span>06:40 • RIDGELINE</span><span>9.8 KM • WALKING NOTES</span></div></main>`);
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  let run;
  try {
    run = await launchDexerion({ attempts: 1 });
    const { app, win } = run;
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('shell.html'))
        .setBounds({ x: 0, y: 0, width: 1440, height: 900 });
    });
    const invoke = (channel, ...args) => win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
    await expect.poll(async () => Boolean((await invoke('dex:get-state')).active)).toBe(true);
    const base = 'http://127.0.0.1:' + fixture.address().port;
    const field = await invoke('dex:new-tab', base + '/field-notes', false);
    await invoke('dex:tab-pin', field, true);
    const trail = await invoke('dex:new-tab', base + '/trail-map', true);
    await invoke('dex:new-tab', base + '/reading', true);
    for (const route of ['/journal', '/weather', '/library']) {
      const pin = await invoke('dex:new-tab', base + route, true);
      await invoke('dex:tab-pin', pin, true);
    }
    await expect(win.getByRole('button', { name: 'Alpine Field Notes (pinned)' })).toBeVisible();
    await expect.poll(() => app.evaluate(async ({ webContents }, url) => {
      const page = webContents.getAllWebContents().find(contents => contents.getURL() === url);
      return page && page.executeJavaScript('document.readyState');
    }, base + '/field-notes')).toBe('complete');
    const rail = win.locator('#tabstrip'), railPin = win.locator('#rail-pin');
    if (await railPin.getAttribute('aria-pressed') !== 'true') await railPin.click();
    await expect(rail).toHaveClass(/rail-open/);
    await expect(win.locator('#window-drag-handle')).toBeVisible();
    await expect.poll(async () => (await win.locator('#toolbar').boundingBox()).y).toBe(0);
    await win.locator('#omnibox').hover();
    fs.mkdirSync('test-results', { recursive: true });
    const capture = name => execFileSync('import', ['-window', 'root', 'test-results/dexerion-' + name + '.png'], { timeout: 15000 });
    capture('sidebar');
    await invoke('dex:settings-save', { theme: 'light', accent: '#28516a' });
    await expect(win.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(win.locator('#toolbar')).toHaveCSS('background-color', 'rgb(251, 250, 248)');
    const unfocused = win.locator('[data-tab-id="' + trail + '"] .tab-select');
    await expect(unfocused).toBeVisible();
    await expect.poll(async () => (await invoke('dex:get-state')).tabs.find(t => t.id === trail)?.loading).toBe(false);
    // Use the existing split action. Intercept only the display of the tray's
    // native menu in this isolated fixture, since Xvfb has no user to click it.
    await app.evaluate(({ Menu }) => {
      const popup = Menu.prototype.popup;
      Menu.prototype.popup = function() {
        Menu.prototype.popup = popup;
        const item = this.items.find(value => value.label === 'Split with current tab');
        if (item?.enabled) item.click();
      };
    });
    await unfocused.click({ button: 'right' });
    await expect.poll(async () => (await invoke('dex:get-state')).split).toEqual([field, trail]);
    await win.locator('#omnibox').hover();
    await win.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    capture('light-workspace-split');
    await win.getByRole('button', { name: /Exit split view/ }).click();
    const settings = sidebarSettings(run);
    await settings.open();
    const sidebarMode = await settings.get('Sidebar mode');
    expect(sidebarMode).toBe('expanded');
    await win.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    capture('sidebar-settings');
    await settings.set('Focus timer placement', 'inline');
    await settings.set('Calculator placement', 'popup');
    await settings.close();
    await invoke('dex:activate-tab', field);
    await invoke('dex:settings-save', { theme: 'light', accent: '#1b7068' });
    await expect(win.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect.poll(() => win.locator('html').evaluate(el => el.style.getPropertyValue('--accent').trim())).toBe('#1b7068');
    await win.getByRole('button', { name: 'Open Calculator' }).click();
    const calculator = win.getByRole('dialog', { name: 'Calculator' });
    await expect(calculator).toBeVisible();
    await calculator.getByLabel('First number').fill('7');
    await calculator.getByLabel('Operation').selectOption('*');
    await calculator.getByLabel('Second number').fill('6');
    await expect(calculator.getByLabel('Calculator result')).toHaveText('42');
    // Let the light-mode transitions and native compositor settle before
    // asking the X server for its desktop pixels.
    await expect(win.locator('#omnibox')).toHaveCSS('background-color', 'rgb(238, 236, 232)');
    await win.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    capture('light-tools');
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      if (run) fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      fixture.closeAllConnections();
      await new Promise(resolve => fixture.close(resolve));
    }
  }
});
