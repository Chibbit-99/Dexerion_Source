'use strict';

const { test, expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { launchDexerion } = require('./app');

const USER = 'fixture@example.test';
const SECRET = 'dexerion-fixture-N0t-A-Real-Password';
const PRIVATE_USER = 'private-fixture@example.test';
const PRIVATE_SECRET = 'dexerion-private-N0t-A-Real-Password';
const ALTERNATE_USER = 'second-fixture@example.test';
const ALTERNATE_SECRET = 'different-fabricated-password';
const login = action => '<title>Fixture sign-in</title><form method="post" action="' + action + '">' +
  '<label>Email <input id="user" type="email" name="email" autocomplete="username" required></label>' +
  '<label>Password <input id="pass" type="password" name="password" autocomplete="current-password" required></label>' +
  '<button>Sign in</button></form>';

async function serve(handler) {
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
}

test('explicit permission protects saved passwords, with origin, profile and private-window isolation', async () => {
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
    const active = (url, operation, data, privateWindow = false) => app.evaluate(async ({ BrowserWindow }, [wanted, op, args, isolated]) => {
      const ownerPath = isolated ? '/private.html' : '/shell.html';
      const wc = BrowserWindow.getAllWindows().filter(w => !w.isDestroyed() && !w.webContents.isDestroyed() &&
        w.webContents.getURL().endsWith(ownerPath))
        .flatMap(w => w.contentView.children)
        .find(v => v.webContents && !v.webContents.isDestroyed() && v.getVisible() &&
          v.webContents.getURL() === wanted)?.webContents;
      if (!wc) return null;
      if (op === 'eval') return wc.executeJavaScript(args);
      // Dispatch trusted Chromium input on the real WebContentsView, not
      // JavaScript-mutated fields or a forged IPC message.
      wc.focus();
      if (op === 'click') {
        const [x, y] = await wc.executeJavaScript(`(() => {
          const r = document.querySelector(${JSON.stringify(args)}).getBoundingClientRect();
          return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
        })()`);
        const at = { x, y, button: 'left', clickCount: 1 };
        wc.sendInputEvent({ type: 'mouseDown', ...at });
        wc.sendInputEvent({ type: 'mouseUp', ...at });
        return true;
      }
      if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
      try {
        for (const [selector, value] of args.fields) {
          await wc.executeJavaScript(`(() => { const input = document.querySelector(${JSON.stringify(selector)}); input.focus(); input.select(); })()`);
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
    }, [url, operation, data, privateWindow]);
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
    // The same real local login page and a usable existing secret are visible
    // in the normal profile. Open that exact origin and path privately.
    const initialLogins = saved();
    const privateOpened = app.waitForEvent('window');
    await invoke(win, 'dex:new-private-window');
    const privateWindow = await privateOpened;
    const address = privateWindow.getByRole('textbox', { name: 'Private address and search' });
    const privatePage = (url, script) => active(url, 'eval', script, true);
    await expect(privateWindow.getByRole('heading', { name: 'Browse in a private window' })).toBeVisible();
    await address.fill(loginUrl);
    await address.press('Enter');
    await expect.poll(() => privatePage(loginUrl, 'document.readyState')).toBe('complete');
    expect(await privatePage(loginUrl, '[typeof window.dexerion, typeof window.dexPrivate, document.querySelector("#user").value, document.querySelector("#pass").value]'))
      .toEqual(['undefined', 'undefined', '', '']);

    // Privileged test instrumentation calls the registered handlers with the
    // actual private WebContents and its main frame. This checks the sender
    // boundary even if a bridge is accidentally exposed later. Test both the
    // private site's contents and the private chrome, not only the UI above.
    const boundary = await app.evaluate(async ({ BrowserWindow, ipcMain }, args) => {
      const win = BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && !w.webContents.isDestroyed() &&
        w.webContents.getURL().endsWith('/private.html'));
      const page = win?.contentView.children.find(v => v.webContents && !v.webContents.isDestroyed() &&
        v.webContents.getURL() === args.loginUrl)?.webContents;
      if (!page || !ipcMain._invokeHandlers) throw new Error('Missing real private sender or IPC handlers');
      const handlers = ipcMain._invokeHandlers;
      const fakeLogin = { origin: args.origin, action: args.origin + '/accept', username: args.username, password: args.password };
      async function probe(sender) {
        const e = { sender, senderFrame: sender.mainFrame };
        async function call(name, input) {
          const handler = handlers.get(name);
          if (!handler) return 'unregistered';
          try {
            // Don't transmit potential secrets to the Playwright reporter.
            return (await handler(e, input)) === null ? 'null' : 'allowed';
          } catch (err) {
            return err.message === 'denied' ? 'denied' : 'unexpected-error';
          }
        }
        ipcMain.emit('dex:credential-submission', e, fakeLogin);
        ipcMain.emit('dex:credential-document-ready', e, { hasPasswordField: false, hasAlert: false });
        return {
          legacyQuery: await call('dex:login-query', fakeLogin),
          legacyCapture: await call('dex:login-capture', fakeLogin),
          suggest: await call('dex:credential-suggest', { username: args.savedUsername }),
          list: await call('dex:logins'),
          remove: await call('dex:login-delete', { origin: args.origin, username: args.savedUsername }),
          save: await call('dex:login-save', { token: 'not-a-normal-consent-token', save: true }),
        };
      }
      return [await probe(page), await probe(win.webContents)];
    }, { loginUrl, origin, username: PRIVATE_USER, password: PRIVATE_SECRET, savedUsername: USER });
    const denied = { legacyQuery: 'unregistered', legacyCapture: 'unregistered', suggest: 'null',
      list: 'denied', remove: 'denied', save: 'denied' };
    expect(boundary).toEqual([denied, denied]);

    // Submit through Chromium with distinct throwaway values and wait for the
    // same successful response that enables normal-profile credential capture.
    expect(await active(loginUrl, 'submit', { fields: [['#user', PRIVATE_USER], ['#pass', PRIVATE_SECRET]] }, true)).toBe(true);
    await expect.poll(() => privatePage(origin + '/signed-in', 'document.readyState')).toBe('complete');
    await expect(bar).toBeHidden();
    await expect(privateWindow.getByText(/save (this )?password/i)).toHaveCount(0);
    await privateWindow.close();
    expect(saved()).toEqual(initialLogins);
    expect(await fields(loginUrl)).toEqual([USER, SECRET]);
    // Save a second fabricated login through the same trusted capture path.
    expect(await active(loginUrl, 'submit', { fields: [['#user', ALTERNATE_USER], ['#pass', ALTERNATE_SECRET]] })).toBe(true);
    await expect(bar).toContainText('Save password for ' + ALTERNATE_USER);
    await bar.getByRole('button', { name: 'Save password' }).click();
    await expect.poll(() => saved().length).toBe(2);
    expect(JSON.stringify(saved())).not.toContain(ALTERNATE_SECRET);

    const choice = win.locator('#loginchoice');
    const users = choice.getByRole('combobox');
    const fill = choice.getByRole('button', { name: 'Fill login' });
    const multiplePrivateOpened = app.waitForEvent('window');
    await invoke(win, 'dex:new-private-window');
    const multiplePrivate = await multiplePrivateOpened;
    const multipleAddress = multiplePrivate.getByRole('textbox', { name: 'Private address and search' });
    await multipleAddress.fill(loginUrl);
    await multipleAddress.press('Enter');
    await expect.poll(() => privatePage(loginUrl, 'document.readyState')).toBe('complete');
    await active(loginUrl, 'click', '#pass', true);
    expect(await privatePage(loginUrl, '[document.querySelector("#user").value, document.querySelector("#pass").value]')).toEqual(['', '']);
    await expect(multiplePrivate.getByText(/saved logins/i)).toHaveCount(0);
    await expect(choice).toBeHidden();
    await multiplePrivate.close();
    const offer = async url => {
      expect(await active(url, 'click', '#pass')).toBe(true);
      await expect(choice).toBeVisible();
      await expect(choice).toContainText(new URL(url).host);
      await expect(users.locator('option')).toHaveText(['Choose a username', USER, ALTERNATE_USER]);
      await expect(fill).toBeDisabled();
    };
    const chooseAlternate = async () => {
      await users.selectOption({ label: ALTERNATE_USER });
      await fill.click();
      await expect(choice).toBeHidden();
    };
    await navigate(win, loginUrl);
    await expect.poll(() => fields(loginUrl)).toEqual(['', '']);
    expect(await active(loginUrl, 'eval', `(async () => {
      const denied = await window.dexerion.invoke('dex:login-choice-pick', {index: 1}).then(() => false, () => true);
      window.leakedChoice = false;
      window.dexerion.on('dex:credential-choice-fill', () => { window.leakedChoice = true; });
      document.querySelector('#pass').click();
      return denied;
    })()`)).toBe(true);
    await expect(choice).toBeHidden();
    await offer(loginUrl);
    await expect.poll(() => fields(loginUrl)).toEqual(['', '']);
    await win.keyboard.press('Escape');
    await expect(choice).toBeHidden();

    await offer(loginUrl);
    await active(loginUrl, 'eval', 'document.querySelector("form").action = "https://other.test/sign-in"');
    await chooseAlternate();
    await expect.poll(() => fields(loginUrl)).toEqual(['', '']);
    const retryUrl = loginUrl + '?retry=1';
    await navigate(win, retryUrl); // a new document; do not reinstate the old form
    await active(retryUrl, 'eval', `void (window.leakedChoice = false, window.dexerion.on('dex:credential-choice-fill', () => { window.leakedChoice = true; }))`);
    const tabId = (await invoke(win, 'dex:get-state')).active;
    await offer(retryUrl);
    const background = await invoke(win, 'dex:new-tab', 'about:blank', false);
    await expect(choice).toBeHidden();
    await invoke(win, 'dex:activate-tab', tabId);
    await expect.poll(() => fields(retryUrl)).toEqual(['', '']);
    await invoke(win, 'dex:close-tab', background);

    await offer(retryUrl);
    await active(retryUrl, 'eval', 'history.replaceState(null, "", "#next")');
    await expect(choice).toBeHidden();
    const moved = retryUrl + '#next';
    await offer(moved);
    await chooseAlternate();
    await expect.poll(() => fields(moved)).toEqual([ALTERNATE_USER, ALTERNATE_SECRET]);
    expect(await active(moved, 'eval', 'window.leakedChoice')).toBe(false);
    expect((await invoke(win, 'dex:get-state')).tabs.find(t => t.id === tabId).url).toBe(moved); // never auto-submit

    await navigate(win, other.origin + '/login');
    await expect.poll(() => fields(other.origin + '/login')).toEqual(['', '']);
    await active(other.origin + '/login', 'click', '#pass');
    await expect(choice).toBeHidden();
    await navigate(win, loginUrl);
    await offer(loginUrl);
    const account = await invoke(win, 'dex:account-create', { name: 'Isolated test profile' });
    const anotherWindow = app.waitForEvent('window');
    await invoke(win, 'dex:account-switch', account.id);
    await expect(choice).toBeHidden();
    const second = await anotherWindow;
    await second.waitForLoadState('domcontentloaded');
    await navigate(win, origin + '/signed-in');
    await navigate(second, loginUrl);
    await expect.poll(() => fields(loginUrl)).toEqual(['', '']);
    await active(loginUrl, 'click', '#pass');
    await expect(second.locator('#loginchoice')).toBeHidden();
    expect(await invoke(second, 'dex:logins')).toEqual([]);
  } finally {
    if (run) { await run.app.close(); fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
    for (const local of [endpoint, other]) await new Promise(resolve => local.server.close(resolve));
  }
});
