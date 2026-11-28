'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { launchDexerion } = require('./app');
const { clickOption } = require('./options-menu-fixture');

async function serve() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (u.pathname !== '/opener') return res.end('<title>Popup destination fixture</title>');
    // Only fixed endpoint URLs from this test are used for destinations.
    let target;
    try { target = new URL(u.searchParams.get('target')); } catch { res.statusCode = 400; return res.end(); }
    if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || target.pathname !== '/destination') {
      res.statusCode = 400;
      return res.end();
    }
    res.end('<!doctype html><title>Popup opener fixture</title>' +
      '<a id="popup" href="' + target.href + '" target="oauth2">Open sign-in window</a><br>' +
      '<a id="tab" href="/ordinary-link" target="_blank">Open ordinary link</a><br>' +
      '<button id="blank" onclick="document.body.dataset.blank = String(Boolean(window.open(&quot;about:blank&quot;)))">Open blank window</button>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
}

test('site pop-up settings only block separate windows from one origin and profile', async () => {
  const one = await serve();
  const two = await serve();
  let run, profile;
  const invoke = (win, channel, ...args) =>
    win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
  const opener = (origin, target, label) => origin + '/opener?' + new URLSearchParams({ target, label });
  const target = one.origin + '/destination';
  const primary = opener(one.origin, target, 'default');
  const otherPort = opener(two.origin, target, 'other-port');
  const otherAccount = opener(one.origin, target, 'other-account');
  const privateOpener = opener(one.origin, target, 'private');
  const sitePrivacy = 'dexerion://privacy?popupOrigin=' + encodeURIComponent(one.origin);
  function page(url, script, selector = null) {
    return run.app.evaluate(async ({ BrowserWindow }, [address, js, query]) => {
      const windows = BrowserWindow.getAllWindows();
      const owner = windows.find(w => w.contentView.children.some(v => v.webContents &&
        !v.webContents.isDestroyed() && v.webContents.getURL() === address && v.getVisible()));
      const wc = owner?.contentView.children.find(v => v.webContents && !v.webContents.isDestroyed() &&
        v.webContents.getURL() === address && v.getVisible())?.webContents;
      if (!wc) return null;
      if (!query) return wc.executeJavaScript(js);
      owner.focus();
      wc.focus();
      const point = await wc.executeJavaScript(`(() => {
        const el = document.querySelector(${JSON.stringify(query)});
        if (!el) return null;
        el.scrollIntoView({block:'nearest'});
        const b = el.getBoundingClientRect();
        return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
      })()`);
      if (!point) return false;
      wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point });
      wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point });
      return true;
    }, [url, script, selector]);
  }
  const ready = url => expect.poll(() => page(url, 'document.readyState')).toBe('complete');
  const click = async (url, sel) => { expect(await page(url, null, sel)).toBe(true); };
  const state = win => invoke(win, 'dex:get-state');
  async function navigate(win, url) {
    await expect.poll(async () => Boolean((await state(win)).active)).toBe(true);
    const id = await invoke(win, 'dex:new-tab', url, false);
    await expect.poll(async () => (await state(win)).tabs.find(tab => tab.id === id)?.url).toBe(url);
    await ready(url);
    return id;
  }
  const popupCount = () => run.app.evaluate(({ BrowserWindow }, url) => BrowserWindow.getAllWindows().filter(w =>
    !w.webContents.isDestroyed() && w.webContents.getURL() === url).length, target);
  async function closePopup() {
    await run.app.evaluate(({ BrowserWindow }, url) => {
      const popup = BrowserWindow.getAllWindows().find(w => !w.webContents.isDestroyed() && w.webContents.getURL() === url);
      if (popup) popup.close();
    }, target);
    await expect.poll(popupCount).toBe(0);
  }
  async function newestShell(ending, other) {
    let found;
    await expect.poll(() => {
      found = run.app.windows().find(w => w !== other && !w.isClosed() && w.url().endsWith(ending));
      return Boolean(found);
    }).toBe(true);
    return found;
  }

  async function shellForAccount(accountId) {
    let found;
    await expect.poll(async () => {
      for (const candidate of run.app.windows()) {
        if (candidate.isClosed() || !candidate.url().endsWith('/shell.html')) continue;
        const id = await state(candidate).then(value => value?.account?.id).catch(() => null);
        if (id === accountId) { found = candidate; return true; }
      }
      return false;
    }).toBe(true);
    return found;
  }

  try {
    run = await launchDexerion({ attempts: 1 });
    profile = run.profile;
    let win = run.win;
    const primaryId = await navigate(win, primary);
    const notificationBefore = await page(primary, "window.Notification?.permission || 'unavailable'");
    await click(primary, '#popup');
    await expect.poll(popupCount).toBe(1); // unchanged default
    await closePopup();

    const denied = await page(primary, `window.dexerion.invoke('dex:popup-site-settings', {
      action: 'block', origin: location.origin
    }).then(() => false, () => true)`);
    expect(denied).toBe(true);
    await win.getByRole('button', { name: 'Open menu' }).click();
    await expect.poll(() => clickOption(run.app, 'privacy')).toBe(true);
    await ready(sitePrivacy);
    const privacyState = await state(win);
    const privacyId = privacyState.active;
    await expect.poll(() => page(sitePrivacy, 'document.querySelector("#popup-controls").disabled')).toBe(false);
    expect(await page(sitePrivacy, 'document.querySelector("#popup-origin").value')).toBe(one.origin);
    await page(sitePrivacy, 'void (document.querySelector("#popup-origin").value += "/not-an-origin")');
    await click(sitePrivacy, '#popup-block');
    await expect.poll(() => page(sitePrivacy, 'document.querySelector("#popup-status").textContent')).toContain('no path');
    await page(sitePrivacy, 'void (document.querySelector("#popup-origin").value = location.search ? new URLSearchParams(location.search).get("popupOrigin") : "")');
    await click(sitePrivacy, '#popup-block');
    await expect.poll(() => page(sitePrivacy, 'document.querySelector("#popup-rules li span")?.textContent')).toBe(one.origin);
    expect(JSON.parse(fs.readFileSync(path.join(profile, 'Accounts', 'default', 'popup-blocks.json'), 'utf8'))).toEqual([one.origin]);

    await invoke(win, 'dex:activate-tab', primaryId);
    await ready(primary);
    const countBefore = (await state(win)).tabs.length;
    await click(primary, '#popup');
    await click(primary, '#blank');
    await expect.poll(() => page(primary, 'document.body.dataset.blank')).toBe('false');
    expect(await popupCount()).toBe(0);
    expect((await state(win)).tabs.length).toBe(countBefore); // don't quietly substitute a tab
    expect(await page(primary, "window.Notification?.permission || 'unavailable'")).toBe(notificationBefore);
    await click(primary, '#tab');
    await ready(one.origin + '/ordinary-link');

    // Same hostname, different port, opening to the blocked origin must
    // still work: the destination is not the site that made the open.
    await navigate(win, otherPort);
    await click(otherPort, '#popup');
    await expect.poll(popupCount).toBe(1);
    await closePopup();

    const account = await invoke(win, 'dex:account-create', { name: 'Separate popup fixture' });
    await invoke(win, 'dex:account-switch', account.id);
    const separate = await shellForAccount(account.id);
    const separatePrivacy = 'dexerion://privacy?fixture=separate';
    await navigate(separate, separatePrivacy);
    await expect.poll(() => page(separatePrivacy, 'document.querySelector("#popup-empty").hidden')).toBe(false);
    await navigate(separate, otherAccount);
    await click(otherAccount, '#popup');
    await expect.poll(popupCount).toBe(1);
    await closePopup();
    await separate.close();

    await invoke(win, 'dex:new-private-window');
    const privateWindow = await newestShell('/private.html', win);
    const address = privateWindow.getByRole('textbox', { name: 'Private address and search' });
    await address.fill(privateOpener);
    await address.press('Enter');
    await ready(privateOpener);
    await click(privateOpener, '#popup');
    await expect(privateWindow.getByRole('tab')).toHaveCount(2);
    await ready(target);
    expect(await popupCount()).toBe(0); // existing private behavior opens a tab, not a window
    await privateWindow.close();

    await invoke(win, 'dex:activate-tab', privacyId);
    await ready(sitePrivacy);
    await run.app.close();
    run = null;
    // Reuse the same profile even if a hosted Windows runner loses the
    // Playwright/CDP handshake during one relaunch.
    run = await launchDexerion({ profile, attempts: 2 });
    // The session-restore grace may also restore the just-closed second
    // account. Do not assume Playwright's first shell is the default account.
    win = await shellForAccount('default');
    const restartPrivacy = 'dexerion://privacy?fixture=restart';
    await navigate(win, restartPrivacy);
    await expect.poll(() => page(restartPrivacy, 'document.querySelector("#popup-rules li span")?.textContent')).toBe(one.origin);
    const afterRestart = await navigate(win, opener(one.origin, target, 'after-restart'));
    const restartUrl = opener(one.origin, target, 'after-restart');
    await click(restartUrl, '#blank');
    await expect.poll(() => page(restartUrl, 'document.body.dataset.blank')).toBe('false');
    await navigate(win, sitePrivacy);
    await click(sitePrivacy, '#popup-rules button');
    await expect.poll(() => page(sitePrivacy, 'document.querySelector("#popup-empty").hidden')).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(profile, 'Accounts', 'default', 'popup-blocks.json'), 'utf8'))).toEqual([]);
    await invoke(win, 'dex:activate-tab', afterRestart);
    await ready(restartUrl);
    await click(restartUrl, '#popup');
    await expect.poll(popupCount).toBe(1);
    await closePopup();
  } finally {
    try { if (run) await run.app.close().catch(() => {}); }
    finally {
      if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
      for (const endpoint of [one, two]) {
        endpoint.server.closeAllConnections();
        await new Promise(resolve => endpoint.server.close(resolve));
      }
    }
  }
});
