'use strict';

const { test, expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { launchDexerion } = require('./app');
const { clickOption } = require('./options-menu-fixture');

const RAW = '\n { "n" : 9007199254740993123, "dup" : -0, "dup": 1E+101, ' +
  '"nested": ["<img src=/trap onerror=alert(1)>", "https://example.test/no-link", ' +
  Array.from({ length: 79 }, (_, i) => i === 78 ? '"last-entry"' : String(i)).join(',') + '] } \n';

test('the explicit JSON view uses the exact committed document without replaying a request', async () => {
  const visits = new Map();
  const server = http.createServer((req, res) => {
    const key = req.method + ' ' + req.url;
    visits.set(key, (visits.get(key) || 0) + 1);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const finish = () => {
      switch (req.url) {
        case '/start':
          res.setHeader('Content-Type', 'text/html');
          return res.end('<!doctype html><title>JSON launch fixture</title><form method="post" action="/response"><button id="send">Open response</button></form>');
        case '/response':
          res.setHeader('Content-Security-Policy', "default-src 'none'");
          return res.end(RAW);
        case '/plain':
          res.setHeader('Content-Type', 'text/plain');
          return res.end(RAW);
        case '/embedded':
          res.setHeader('Content-Type', 'text/html');
          return res.end('<!doctype html><title>Embedded JSON fixture</title><iframe src="/inside"></iframe>');
        case '/inside': return res.end('{"embedded":"no viewer"}');
        case '/invalid': return res.end('{"incomplete":');
        case '/large': return res.end('"' + 'x'.repeat(1024 * 1024) + '"');
        case '/deep': return res.end('['.repeat(42) + '0' + ']'.repeat(42));
        case '/fixture-download':
          res.setHeader('Content-Disposition', 'attachment; filename="dex-json-fixture.json"');
          return res.end(RAW);
        default:
          res.writeHead(404);
          return res.end('{}');
      }
    };
    req.resume();
    req.on('end', finish);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let run;
  try {
    run = await launchDexerion();
    const { app, win, profile } = run;
    const invoke = (name, ...args) => win.evaluate(([channel, payload]) => window.dexerion.invoke(channel, ...payload), [name, args]);
    const command = () => invoke('dex:browser-command', 'json-view');
    const state = () => invoke('dex:get-state');
    const urlFor = route => origin + route;
    const active = async () => { const s = await state(); return s.tabs.find(t => t.id === s.active); };
    async function page(route, mode, param = null) {
      return app.evaluate(async ({ BrowserWindow }, [url, operation, input]) => {
        const owner = BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && w.contentView.children.some(v =>
          v.webContents && !v.webContents.isDestroyed() && v.getVisible() && v.webContents.getURL() === url));
        const wc = owner?.contentView.children.find(v => v.webContents && !v.webContents.isDestroyed() &&
          v.getVisible() && v.webContents.getURL() === url)?.webContents;
        if (!wc) return null;
        if (operation === 'eval') return wc.executeJavaScript(input);
        if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
        const send = (method, params) => wc.debugger.sendCommand(method, params || {});
        try {
          const { root } = await send('DOM.getDocument', { depth: -1, pierce: true });
          if (operation === 'main-click') {
            const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: input });
            return await click(nodeId);
          }
          const find = (node) => {
            const idIndex = node.attributes?.indexOf('id') ?? -1;
            if (idIndex >= 0 && node.attributes[idIndex + 1] === 'dexerion-json-tree') return node;
            for (const child of node.children || []) { const found = find(child); if (found) return found; }
            return null;
          };
          const shadow = find(root)?.shadowRoots?.[0];
          if (!shadow) return null;
          if (operation === 'shadow-click') {
            const { nodeId } = await send('DOM.querySelector', { nodeId: shadow.nodeId, selector: input });
            return await click(nodeId);
          }
          const scan = n => [n, ...(n.children || []).flatMap(scan)];
          const all = scan(shadow);
          return { type: shadow.shadowRootType, text: all.filter(n => n.nodeType === 3).map(n => n.nodeValue),
            tags: all.filter(n => n.nodeType === 1).map(n => n.localName) };
        } finally { if (!wc.isDestroyed() && wc.debugger.isAttached()) wc.debugger.detach(); }

        async function click(nodeId) {
          if (!nodeId) return false;
          await send('DOM.scrollIntoViewIfNeeded', { nodeId });
          const { model: { border } } = await send('DOM.getBoxModel', { nodeId });
          const x = Math.round((border[0] + border[4]) / 2), y = Math.round((border[1] + border[5]) / 2);
          owner.focus();
          wc.focus();
          wc.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, x, y });
          wc.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, x, y });
          return true;
        }
      }, [urlFor(route), mode, param]);
    }
    const evaluate = (route, js) => page(route, 'eval', js);
    const shown = route => evaluate(route, 'Boolean(document.querySelector("#dexerion-json-tree"))');
    const pre = route => evaluate(route, '(() => { const p = document.querySelector("pre"); return p && { raw: p.textContent, hidden: p.hidden }; })()');
    async function ready(route) {
      await expect.poll(async () => { const t = await active(); return t?.url === urlFor(route) && !t.loading; }).toBe(true);
      await expect.poll(() => evaluate(route, 'document.readyState')).toBe('complete');
    }

    await expect.poll(async () => Boolean((await state()).active)).toBe(true);
    const tabId = await invoke('dex:new-tab', urlFor('/start'), false);
    await ready('/start');
    expect(await page('/start', 'main-click', '#send')).toBe(true);
    await ready('/response');
    await expect.poll(() => pre('/response')).toEqual({ raw: RAW, hidden: false });
    expect(await shown('/response')).toBe(false); // no automatic injection
    expect(await evaluate('/response',
      'window.dexerion ? window.dexerion.invoke("dex:browser-command", "json-view").then(() => false, () => true) : true')).toBe(true);

    await win.getByRole('button', { name: 'Open menu' }).click();
    await expect.poll(() => clickOption(app, 'json-view')).toBe(true);
    await expect.poll(async () => ({
      shown: await shown('/response'),
      status: await win.locator('#browser-command-status').textContent(),
      shape: await evaluate('/response', '({ mime: document.contentType, tags: [...document.body.children].map(el => [el.tagName, el.className]) })'),
    })).toMatchObject({ shown: true });
    expect(await evaluate('/response', 'document.querySelector("#dexerion-json-tree").shadowRoot === null')).toBe(true);
    expect(await pre('/response')).toEqual({ raw: RAW, hidden: true });
    expect(await evaluate('/response', 'document.querySelector(".json-formatter-container").hidden')).toBe(true);
    let tree = await page('/response', 'tree');
    expect(tree.type).toBe('closed');
    expect(tree.text).toContain('9007199254740993123');
    expect(tree.text).toContain('-0');
    expect(tree.text).toContain('1E+101');
    expect(tree.text.filter(s => s === '"dup"')).toHaveLength(2);
    expect(tree.text).not.toContain('"last-entry"');
    expect(await page('/response', 'shadow-click', 'details details summary')).toBe(true);
    await expect.poll(async () => (await page('/response', 'tree')).text).toContain('Show 1 more');
    expect(await page('/response', 'shadow-click', 'button.more')).toBe(true);
    tree = await page('/response', 'tree');
    expect(tree.text).toContain('"<img src=/trap onerror=alert(1)>"');
    expect(tree.text).toContain('"last-entry"');
    expect(tree.tags).not.toContain('img');
    expect(tree.tags).not.toContain('a');
    expect(visits.get('GET /trap')).toBeUndefined();
    expect(await page('/response', 'shadow-click', 'button#raw')).toBe(true);
    await expect.poll(() => pre('/response')).toEqual({ raw: RAW, hidden: false });
    expect(await page('/response', 'shadow-click', 'button#tree')).toBe(true);
    await expect.poll(() => pre('/response')).toEqual({ raw: RAW, hidden: true });
    expect(await page('/response', 'shadow-click', 'button#original')).toBe(true);
    await expect.poll(() => shown('/response')).toBe(false);
    expect(await pre('/response')).toEqual({ raw: RAW, hidden: false });
    expect(await evaluate('/response', 'document.querySelector(".json-formatter-container").hidden')).toBe(false);
    expect(await command()).toEqual({ ok: true });
    await invoke('dex:nav', tabId, 'back');
    await ready('/start'); // the JSON mode did not add a history entry
    expect(visits.get('POST /response')).toBe(1);
    expect(visits.get('GET /response')).toBeUndefined();

    for (const [route, expected] of [['/plain', 'Open a JSON response'], ['/embedded', 'Open a JSON response'],
      ['/invalid', 'not valid JSON'], ['/large', 'too large or nested'], ['/deep', 'too large or nested']]) {
      await invoke('dex:navigate', tabId, urlFor(route));
      await ready(route);
      expect(await command()).toMatchObject({ ok: false, error: expect.stringContaining(expected) });
      expect(await shown(route)).toBe(false);
      if (route === '/embedded') {
        expect(await evaluate(route, 'document.querySelector("iframe").contentDocument.querySelector("#dexerion-json-tree") === null')).toBe(true);
      } else expect(await evaluate(route, 'document.querySelector("pre").hidden')).toBe(false);
    }
    // Content-Disposition follows the existing download path. It is never
    // intercepted or turned into a viewer, even when its MIME is JSON.
    const downloadDir = path.join(profile, 'fixture-downloads');
    await invoke('dex:settings-save', { downloadDir });
    await invoke('dex:navigate', tabId, urlFor('/fixture-download'));
    await expect.poll(async () => (await invoke('dex:downloads')).some(item =>
      item.url === urlFor('/fixture-download') && item.state === 'completed')).toBe(true);
    expect(fs.readFileSync(path.join(downloadDir, 'dex-json-fixture.json'), 'utf8')).toBe(RAW);
    expect(visits.get('GET /fixture-download')).toBe(1);
  } finally {
    try {
      if (run) await run.app.close();
    } finally {
      if (run) fs.rmSync(run.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
});
