'use strict';

const { test, expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { launchDexerion } = require('./app');

const USER = 'fixture@example.test';
const SECRET = 'dexerion-fixture-N0t-A-Real-Password';
const login = action => '<title>Fixture sign-in</title><form method="post" action="' + action + '">' +
  '<label>Email <input id="user" type="email" name="email" autocomplete="username" required></label>' +
  '<label>Password <input id="pass" type="password" name="password" autocomplete="current-password" required></label>' +
  '<button>Sign in</button></form>';

async function serve(handler) {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
}

test('explicit permission protects saved passwords, with origin and profile isolation', async () => {
  const opts = process.platform === 'linux' ? { args: ['--password-store=' +
    (process.env.DEX_E2E_REQUIRE_OS_VAULT ? 'gnome-libsecret' : 'basic')] } : {};
  const secure = process.platform !== 'linux' || Boolean(process.env.DEX_E2E_REQUIRE_OS_VAULT);
  const endpoint = await serve((req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'POST') {
      req.resume();
      req.on('end', () => {
        switch (req.url) {
          case '/denied': res.writeHead(401); res.end('<title>Denied</title><main>Unauthorized</main>'); break;
          case '/rejected': res.end('<title>Rejected</title><main role="alert">Incorrect password</main>' + login('/rejected')); break;
          default: res.writeHead(303, { Location: '/signed-in' }); res.end();
        }
      });
    } else if (req.url === '/signed-in') res.end('<title>Signed in</title><main>Account home</main>');
    else res.end(login(req.url === '/fail' ? '/denied' : req.url === '/again' ? '/rejected' : '/accept'));
  });
  const other = await serve((_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end(login('/accept')); });
  let run;
  try {
    run = await launchDexerion(opts);
    const { origin } = endpoint;
    const { app, win, profile } = run;
    const invoke = (w, channel, ...args) => w.evaluate(([name, params]) => window.dexerion.invoke(name, ...params), [channel, args]);
    const navigate = async (w, url) => {
      await expect.poll(async () => Boolean((await invoke(w, 'dex:get-state')).active)).toBe(true);
      await invoke(w, 'dex:navigate', (await invoke(w, 'dex:get-state')).active, url);
      await expect.poll(async () => (await invoke(w, 'dex:get-state')).tabs
        .some(t => t.url === url && !t.loading)).toBe(true);
    };
    const active = (url, operation, data) => app.evaluate(async ({ BrowserWindow }, [wanted, op, args]) => {
      const wc = BrowserWindow.getAllWindows().filter(w => w.webContents.getURL().includes('/shell.html'))
        .flatMap(w => w.contentView.children)
        .find(v => v.getVisible() && v.webContents?.getURL() === wanted)?.webContents;
      if (!wc) return null;
      if (op === 'eval') return wc.executeJavaScript(args);
      // Dispatch trusted Chromium input on the real WebContentsView, not
      // JavaScript-mutated fields or a forged IPC message.
      wc.focus();
      if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
      try {
        for (const [selector, value] of args.fields) {
          await wc.executeJavaScript('document.querySelector(' + JSON.stringify(selector) + ').focus()');
          await wc.debugger.sendCommand('Input.insertText', { text: value });
        }
        await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
          type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r',
        });
        await wc.debugger.sendCommand('Input.dispatchKeyEvent', {
          type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13,
        }).catch(() => {});
      } finally { if (!wc.isDestroyed() && wc.debugger.isAttached()) wc.debugger.detach(); }
      return true;
    }, [url, operation, data]);
    const keys = (url) => active(url, 'submit', { fields: [['#user', USER], ['#pass', SECRET]] });
    const fields = (url) => active(url, 'eval', '[document.querySelector("#user")?.value, document.querySelector("#pass")?.value]');
    const saved = () => JSON.parse(fs.readFileSync(path.join(profile, 'Accounts', 'default', 'logins.json'), 'utf8'));
    const bar = win.locator('#loginbar');
    const loginUrl = origin + '/login';
    await navigate(win, loginUrl);
    await expect.poll(() => fields(loginUrl)).toEqual(['', '']);
    const bridge = await active(loginUrl, 'eval', `Promise.all(['dex:login-query', 'dex:credential-suggest', 'dex:login-save'].map(
      channel => window.dexerion.invoke(channel, {}).then(() => false, () => true)))`);
    expect(bridge).toEqual([true, true, true]);

    for (const [route, result] of [['/fail', '/denied'], ['/again', '/rejected']]) {
      await navigate(win, origin + route);
      expect(await keys(origin + route)).toBe(true);
      await expect.poll(() => active(origin + result, 'eval', 'document.readyState')).toBe('complete');
      await expect(bar).toBeHidden();
      expect(saved()).toEqual([]);
    }

    await navigate(win, loginUrl);
    expect(await keys(loginUrl)).toBe(true);
    await expect(bar).toContainText('Save password for ' + USER);
    expect(saved()).toEqual([]); // no automatic write
    await bar.getByTitle('Dismiss').click();
    await expect(bar).toBeHidden();
    expect(saved()).toEqual([]);

    await navigate(win, loginUrl);
    expect(await keys(loginUrl)).toBe(true);
    await expect(bar).toContainText('Save password for ' + USER);
    // Playwright clicks first-party chrome; the web page has no save token.
    await bar.getByRole('button', { name: 'Save password' }).click();
    if (!secure) {
      await expect(bar).toContainText('Password not saved');
      expect(saved()).toEqual([]);
      return;
    }
    await expect.poll(() => saved().length).toBe(1);
    expect(saved()[0]).toMatchObject({ origin, username: USER, secret: { format: 'dex-os-credential-v1' } });
    expect(JSON.stringify(saved())).not.toContain(SECRET);
    expect(JSON.stringify(saved())).not.toContain(Buffer.from(SECRET).toString('base64'));
    await navigate(win, loginUrl);
    await expect.poll(() => fields(loginUrl)).toEqual([USER, SECRET]);
    await navigate(win, other.origin + '/login');
    await expect.poll(() => fields(other.origin + '/login')).toEqual(['', '']);
    await navigate(win, origin + '/signed-in');
    const account = await invoke(win, 'dex:account-create', { name: 'Isolated test profile' });
    const anotherWindow = app.waitForEvent('window');
    await invoke(win, 'dex:account-switch', account.id);
    const second = await anotherWindow;
    await second.waitForLoadState('domcontentloaded');
    await navigate(second, loginUrl);
    await expect.poll(() => fields(loginUrl)).toEqual(['', '']);
    expect(await invoke(second, 'dex:logins')).toEqual([]);
  } finally {
    if (run) { await run.app.close(); fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
    for (const local of [endpoint, other]) await new Promise(resolve => local.server.close(resolve));
  }
});
