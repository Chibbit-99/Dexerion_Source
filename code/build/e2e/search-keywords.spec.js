'use strict';

const { test, expect } = require('@playwright/test');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { launchDexerion } = require('./app');

test('explicit address shortcuts stay local until submitted and are scoped to the normal profile', async () => {
  const requests = [];
  const server = http.createServer((req, res) => {
    const address = new URL(req.url, 'http://127.0.0.1');
    if (address.pathname !== '/favicon.ico') {
      requests.push({ path: address.pathname, query: Object.fromEntries(address.searchParams), referer: req.headers.referer || null });
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end('<!doctype html><title>Address keyword fixture</title><main>Local synthetic fixture</main>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const lookup = origin + '/lookup?q=%s&mode=fixture';
  const fallback = input => origin + '/fallback?q=' + encodeURIComponent(input);
  let run, profile;
  const invoke = (win, channel, ...args) =>
    win.evaluate(([name, a]) => window.dexerion.invoke(name, ...a), [channel, args]);
  const state = win => invoke(win, 'dex:get-state');
  const activeUrl = async win => { const s = await state(win); return s.tabs.find(t => t.id === s.active)?.url; };
  const omni = win => win.getByRole('combobox', { name: 'Search Dexerion or type a URL' });
  function page(address, expression) {
    return run.app.evaluate(({ BrowserWindow }, [url, js]) => {
      const wc = BrowserWindow.getAllWindows().filter(win => !win.isDestroyed()).flatMap(win => win.contentView.children)
        .find(v => v.getVisible() && v.webContents && !v.webContents.isDestroyed() && v.webContents.getURL() === url)?.webContents;
      return wc ? wc.executeJavaScript(js) : null;
    }, [address, expression]);
  }
  const ready = url => expect.poll(() => page(url, 'document.readyState')).toBe('complete');
  async function open(win, url) {
    await expect.poll(async () => Boolean((await state(win)).active)).toBe(true);
    await invoke(win, 'dex:new-tab', url, false);
    await ready(url);
  }
  async function submit(win, text, expected, suggestion) {
    await omni(win).fill(text);
    if (suggestion) {
      await expect(win.locator('#address-suggestions [role="option"]')).toHaveCount(1);
      await expect(win.locator('#address-suggestions [role="option"]').first()).toContainText(suggestion);
    }
    await omni(win).press('Enter');
    await expect.poll(() => activeUrl(win)).toBe(expected);
    await ready(expected);
  }
  async function shellForAccount(accountId) {
    let found;
    await expect.poll(async () => {
      for (const win of run.app.windows()) {
        if (win.isClosed() || !win.url().endsWith('/shell.html')) continue;
        const id = await state(win).then(s => s?.account?.id).catch(() => null);
        if (id === accountId) { found = win; return true; }
      }
      return false;
    }).toBe(true);
    return found;
  }

  const mockAutocomplete = () => run.app.evaluate(() => {
    // Fixed synthetic autocomplete probe: never actually call the public
    // provider, and distinguish a matching local branch from ordinary input.
    const original = globalThis.fetch;
    globalThis.fixtureAutocomplete = [];
    globalThis.fetch = (input, ...args) => {
      let url;
      try { url = new URL(typeof input?.url === 'string' ? input.url : String(input)); }
      catch { return original(input, ...args); }
      if (url.origin !== 'https://suggestqueries.google.com') return original(input, ...args);
      const q = url.searchParams.get('q');
      globalThis.fixtureAutocomplete.push(q);
      return Promise.resolve(new Response(JSON.stringify([q, []]), { status: 200 }));
    };
  });
  function wireDefaultFallback(activeFixture) {
    return run.app.evaluate(({ webContents }, [activeUrl, localFallback]) => {
      const wc = webContents.getAllWebContents().find(w => !w.isDestroyed() && w.getURL() === activeUrl);
      if (!wc || !wc.session.storagePath) throw new Error('Expected a normal fixture session.');
      // This synthetic test substitutes only the browser's existing public
      // search navigation with an inert local response. It first verifies
      // the genuine Google URL and will never send test terms off-runner.
      globalThis.fixtureNormalSearches ||= [];
      wc.session.webRequest.onBeforeRequest({ urls: ['https://www.google.com/search*'] }, (details, callback) => {
        const url = new URL(details.url);
        if (url.pathname !== '/search' || details.resourceType !== 'mainFrame') return callback({ cancel: true });
        const query = url.searchParams.get('q');
        globalThis.fixtureNormalSearches.push(query);
        callback({ redirectURL: localFallback + '?q=' + encodeURIComponent(query) });
      });
    }, [activeFixture, origin + '/fallback']);
  }
  try {
    run = await launchDexerion();
    profile = run.profile;
    let win = run.win;
    await mockAutocomplete();
    const fetches = () => run.app.evaluate(() => globalThis.fixtureAutocomplete);
    const settings = 'dexerion://settings#search-shortcuts';
    await open(win, settings);
    await expect.poll(() => page(settings, 'document.querySelector("#keyword-empty").hidden')).toBe(false);
    const ruleFile = path.join(profile, 'Accounts', 'default', 'search-keywords.json');
    expect(fs.existsSync(ruleFile)).toBe(false);
    const form = (keyword, kind, target) => page(settings, `(() => {
      document.querySelector('#keyword-word').value = ${JSON.stringify(keyword)};
      const kind = document.querySelector('#keyword-kind');
      kind.value = ${JSON.stringify(kind)};
      kind.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#keyword-target').value = ${JSON.stringify(target)};
      document.querySelector('#keyword-form').requestSubmit();
      return true;
    })()`);
    const status = () => page(settings, 'document.querySelector("#keyword-status").textContent');
    expect(await form('find', 'search', 'https://example.test/%s')).toBe(true);
    await expect.poll(status).toContain('whole query value');
    expect(fs.existsSync(ruleFile)).toBe(false);
    expect(await form('FiNd', 'search', lookup)).toBe(true);
    await expect.poll(status).toContain('Shortcut saved');
    expect(await form('Docs', 'open', origin + '/docs')).toBe(true);
    await expect.poll(() => page(settings, 'document.querySelectorAll("#keyword-list li").length')).toBe(2);
    expect(await form('DOCS', 'open', origin + '/other')).toBe(true);
    await expect.poll(status).toContain('already in use');
    await page(settings, 'void document.querySelector("#keyword-list button[aria-label=\'Edit !docs\']").click()');
    expect(await form('Manual', 'open', origin + '/manual')).toBe(true);
    await expect.poll(() => page(settings, 'Array.from(document.querySelectorAll("#keyword-list code"), item => item.textContent)')).toEqual(['!find', '!manual']);
    expect(JSON.parse(fs.readFileSync(ruleFile, 'utf8')).map(x => x.keyword).sort()).toEqual(['find', 'manual']);

    await omni(win).fill('ordinary autocomplete control');
    await expect.poll(fetches).toContain('ordinary autocomplete control');
    const before = (await fetches()).length;
    const query = 'A/B &q=wrong #tag 🐇';
    const target = lookup.replace('%s', encodeURIComponent(query));
    await omni(win).fill('!FiNd ' + query);
    await expect(win.locator('#address-suggestions [role="option"]')).toHaveCount(1);
    await expect(win.locator('#address-suggestions [role="option"]').first()).toContainText('Search ' + new URL(origin).host);
    expect(await fetches()).toHaveLength(before);
    expect(requests.some(r => r.path === '/lookup')).toBe(false); // suggestion never visits its target
    await omni(win).press('Enter');
    await expect.poll(() => activeUrl(win)).toBe(target);
    await ready(target);
    expect(requests.filter(r => r.path === '/lookup')).toEqual([{ path: '/lookup', query: { q: query, mode: 'fixture' }, referer: null }]);
    expect(await fetches()).toHaveLength(before);

    const exposed = await page(target, `Promise.all([
      window.dexerion.invoke('dex:search-keywords'),
      window.dexerion.invoke('dex:navigate', null, '!manual', { source: 'typed' })
    ].map(p => p.then(() => false, () => true)))`);
    expect(exposed).toEqual([true, true]);
    expect(await invoke(win, 'dex:navigate', (await state(win)).active, '!find stale secret', { source: 'keyword', revision: -1 }))
      .toMatchObject({ error: expect.stringContaining('shortcut changed') });
    expect(await fetches()).toHaveLength(before);
    await submit(win, '!MANUAL', origin + '/manual', 'Open ' + new URL(origin).host);
    expect(await fetches()).toHaveLength(before);

    await wireDefaultFallback(origin + '/manual');
    for (const text of ['find usual words', '!manual extra words', '!find']) await submit(win, text, fallback(text));
    await submit(win, origin + '/literal/!manual', origin + '/literal/!manual');
    // Even chrome's ordinary programmatic navigation does not expand it.
    await invoke(win, 'dex:navigate', (await state(win)).active, '!manual');
    await ready(fallback('!manual'));
    expect(await run.app.evaluate(() => globalThis.fixtureNormalSearches)).toEqual([
      'find usual words', '!manual extra words', '!find', '!manual',
    ]);

    const account = await invoke(win, 'dex:account-create', { name: 'Keyword isolation fixture' });
    await invoke(win, 'dex:account-switch', account.id);
    const separate = await shellForAccount(account.id);
    const separateSettings = 'dexerion://settings?fixture=other-profile#search-shortcuts';
    await open(separate, separateSettings);
    await expect.poll(() => page(separateSettings, 'document.querySelector("#keyword-empty").hidden')).toBe(false);
    await wireDefaultFallback(separateSettings);
    await submit(separate, '!manual', fallback('!manual'));
    await separate.close();

    await invoke(win, 'dex:new-private-window');
    let privateWindow;
    await expect.poll(() => {
      privateWindow = run.app.windows().find(w => !w.isClosed() && w.url().endsWith('/private.html'));
      return Boolean(privateWindow);
    }).toBe(true);
    const privateAddress = privateWindow.getByRole('textbox', { name: 'Private address and search' });
    await privateAddress.fill(origin + '/private-start');
    await privateAddress.press('Enter');
    await ready(origin + '/private-start');
    await run.app.evaluate(({ webContents }, privateUrl) => {
      const wc = webContents.getAllWebContents().find(w => !w.isDestroyed() && w.getURL() === privateUrl);
      if (!wc || wc.session.storagePath !== null) throw new Error('Expected an isolated private partition.');
      globalThis.fixturePrivateQueries = [];
      wc.session.webRequest.onBeforeRequest({ urls: ['https://www.google.com/search*'] }, (details, callback) => {
        globalThis.fixturePrivateQueries.push(new URL(details.url).searchParams.get('q'));
        callback({ cancel: true }); // verify the normal private fallback without outgoing traffic
      });
    }, origin + '/private-start');
    await privateAddress.fill('!manual');
    await privateAddress.press('Enter');
    await expect.poll(() => run.app.evaluate(() => globalThis.fixturePrivateQueries)).toEqual(['!manual']);
    expect(requests.filter(entry => entry.path === '/manual')).toHaveLength(1);
    await privateWindow.close();

    await run.app.close();
    run = null;
    run = await launchDexerion({ profile, attempts: 2 });
    await mockAutocomplete();
    win = await shellForAccount('default');
    const restartSettings = 'dexerion://settings?fixture=restart#search-shortcuts';
    await open(win, restartSettings);
    await expect.poll(() => page(restartSettings, 'document.querySelectorAll("#keyword-list li").length')).toBe(2);
    await wireDefaultFallback(restartSettings);
    await submit(win, '!manual', origin + '/manual');
    await open(win, restartSettings);
    await page(restartSettings, 'void document.querySelector("#keyword-list button[aria-label=\'Remove !manual\']").click()');
    await expect.poll(() => page(restartSettings, 'document.querySelector("#keyword-status").textContent')).toContain('Shortcut removed');
    await submit(win, '!manual', fallback('!manual'));
    expect(JSON.parse(fs.readFileSync(ruleFile, 'utf8')).map(x => x.keyword)).toEqual(['find']);
  } finally {
    try { if (run) await run.app.close().catch(() => {}); }
    finally {
      if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
});
