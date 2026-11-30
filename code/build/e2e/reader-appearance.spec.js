'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { launchDexerion } = require('./app');

test('Reader appearance is live, scriptless and persisted per normal account', async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-reader-'));
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
    onboardingDecision: 'finished', restoreSession: true, welcomeDaily: false, theme: 'dark',
  }));
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><title>Reading field notes</title><script>window.fixtureScriptRan=true</script>' +
      '<main><article><h1>Reading field notes</h1>' +
      '<p>The paper sample contains clear reading text, with a footpath between distant hills and a row of Victorian snow gums.</p>' +
      '<p>From the second footpath, several ridges and a lake are visible. This paragraph gives us enough readable content for the extractor.</p>' +
      '<p>Escaped text stays text: &lt;img onerror=alert(1)&gt; and all formatting from the source must stay unprivileged.</p>' +
      '</article></main>');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  let run;

  const invoke = (win, channel, ...args) => win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
  const state = win => invoke(win, 'dex:get-state');
  const active = async win => { const s = await state(win); return s.tabs.find(t => t.id === s.active)?.url; };
  const page = (url, script, defaultOnly = false) => run.app.evaluate(({ webContents, session }, [url, script, defaultOnly]) => {
    const wc = webContents.getAllWebContents().find(w => w.getURL() === url && (!defaultOnly || w.session === session.defaultSession));
    return wc ? wc.executeJavaScript(script) : null;
  }, [url, script, defaultOnly]);
  function appearance(url, defaultOnly) {
    return page(url, `(() => {
      const form = document.querySelector('#reader-appearance');
      const state = document.documentElement.dataset;
      const article = document.querySelector('main');
      if (!form || !article) return null;
      const css = getComputedStyle(article);
      return { ready: form && !form.disabled, theme:state.readerTheme, palette:state.readerPalette, size:state.readerSize,
        spacing:state.readerSpacing, width:state.readerWidth, pixels:css.fontSize, leading:css.lineHeight,
        measure:css.getPropertyValue('--r-measure').trim(), paper:getComputedStyle(document.body).backgroundColor,
        blocks:document.querySelector('main').textContent, scripts:document.scripts.length, ran:Boolean(window.fixtureScriptRan) };
    })()`, defaultOnly);
  }
  async function set(url, k, value) {
    await page(url, `(() => {
      const select = document.getElementById('reader-' + ${JSON.stringify(k)});
      select.value = ${JSON.stringify(value)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await expect.poll(async () => (await appearance(url))?.[k]).toBe(value);
  }
  async function navigate(win, url) {
    await invoke(win, 'dex:new-tab', url, false);
    await expect.poll(() => page(url, 'document.readyState')).toBe('complete');
  }
  async function openReader(win) {
    expect(await invoke(win, 'dex:browser-command', 'reader')).toMatchObject({ ok: true });
    await expect.poll(() => active(win)).toMatch(/^dexerion:\/\/reader\//);
    const url = await active(win);
    await expect.poll(async () => (await appearance(url))?.ready).toBe(true);
    return url;
  }
  async function accountWindow(id) {
    let found;
    await expect.poll(async () => {
      for (const candidate of run.app.windows().filter(w => !w.isClosed() && w.url().includes('shell.html'))) {
        const s = await state(candidate).catch(() => null);
        if (s?.account.id === id && s.active) { found = candidate; return true; }
      }
      return false;
    }).toBe(true);
    return found;
  }
  const file = id => path.join(profile, 'Accounts', id, 'reader-appearance.json');

  try {
    run = await launchDexerion({ attempts: 1, profile });
    const normal = await accountWindow('default');
    await navigate(normal, base + '/article');
    expect(await page(base + '/article', 'window.fixtureScriptRan')).toBe(true);
    expect(await page(base + '/article', 'window.dexerion.invoke("dex:reader-appearance-save", {theme:"light"}).then(()=>false,()=>true)')).toBe(true);
    // This spec also runs against installed packages. Reuse the live article
    // and profile instead of launching a second app just for the Library.
    expect(await invoke(normal, 'dex:browser-command', 'save-reading')).toMatchObject({
      ok: true, message: 'Saved to reading list',
    });
    const readingUrl = 'dexerion://reading';
    const readingTab = await invoke(normal, 'dex:new-tab', readingUrl, false);
    await expect.poll(() => active(normal)).toBe(readingUrl);
    await expect.poll(() => page(readingUrl, 'document.querySelector("#count")?.textContent')).toBe('1 saved · 1 unread');
    const searchReading = text => page(readingUrl, `(() => {
      const field = document.querySelector('#query');
      field.value = ${JSON.stringify(text)};
      field.dispatchEvent(new Event('input', { bubbles: true }));
      return document.querySelector('#list').textContent;
    })()`);
    expect(await searchReading('not saved')).toContain('No pages match this search');
    expect(await searchReading('READING 127.0.0.1')).toContain('Reading field notes');
    await invoke(normal, 'dex:close-tab', readingTab);
    await expect.poll(() => active(normal)).toBe(base + '/article');
    const tabs = (await state(normal)).tabs.length;
    const reader = await openReader(normal);
    const initial = await appearance(reader);
    expect(initial).toMatchObject({ theme: 'system', size: 'medium', spacing: 'normal', width: 'medium', scripts: 0, ran: false });
    expect(initial.blocks).toContain('Victorian snow gums');
    expect(initial.blocks).toContain('<img onerror=alert(1)>');
    expect(await page(reader, 'document.querySelectorAll("img").length')).toBe(0);
    expect((await state(normal)).tabs).toHaveLength(tabs);
    expect(fs.existsSync(file('default'))).toBe(false);

    // The system palette is a real, unoverridden startup snapshot. A
    // conflicting browser theme change must not recolor System Reader pages.
    const opposite = initial.palette === 'dark' ? 'light' : 'dark';
    await invoke(normal, 'dex:settings-save', { theme: opposite });
    await expect(normal.locator('html')).toHaveAttribute('data-theme', opposite);
    expect((await appearance(reader)).palette).toBe(initial.palette);

    await set(reader, 'theme', 'light');
    expect(await appearance(reader)).toMatchObject({ palette: 'light', paper: 'rgb(250, 249, 245)' });
    await set(reader, 'theme', 'dark');
    expect(await appearance(reader)).toMatchObject({ palette: 'dark', paper: 'rgb(22, 26, 36)' });
    await set(reader, 'size', 'larger');
    await set(reader, 'spacing', 'relaxed');
    await set(reader, 'width', 'narrow');
    const desired = { theme: 'dark', size: 'larger', spacing: 'relaxed', width: 'narrow' };
    expect(await appearance(reader)).toMatchObject({ ...desired, pixels: '25px', leading: '48.75px', measure: '52ch' });
    expect(await page(reader, 'window.dexerion.invoke("dex:reader-appearance-save", {width:"wide",url:location.href}).then(()=>false,()=>true)')).toBe(true);
    expect(JSON.parse(fs.readFileSync(file('default'), 'utf8'))).toEqual(desired);
    await expect(normal.locator('html')).toHaveAttribute('data-theme', opposite);
    expect((await invoke(normal, 'dex:history', '')).some(h => h.url.startsWith('dexerion://reader/'))).toBe(false);

    const separate = await invoke(normal, 'dex:account-create', { name: 'Reader isolation fixture' });
    await invoke(normal, 'dex:account-switch', separate.id);
    const isolated = await accountWindow(separate.id);
    await invoke(isolated, 'dex:new-tab', reader, false);
    // The default account already has this URL open; inspect its matching
    // private partition explicitly to verify the text is not shared.
    await expect.poll(() => run.app.evaluate(({ webContents, session }, url) => {
      const wc = webContents.getAllWebContents().find(w => w.getURL() === url && w.session !== session.defaultSession);
      return wc ? wc.executeJavaScript('document.body.textContent') : null;
    }, reader)).toContain('Reader view has expired');
    await navigate(isolated, base + '/separate');
    const sr = await openReader(isolated);
    expect(await appearance(sr)).toMatchObject({ theme: 'system', size: 'medium', spacing: 'normal', width: 'medium' });
    expect(fs.existsSync(file(separate.id))).toBe(false);
    await set(sr, 'theme', 'light');
    await set(sr, 'width', 'wide');
    const second = { theme: 'light', size: 'medium', spacing: 'normal', width: 'wide' };
    expect(JSON.parse(fs.readFileSync(file(separate.id), 'utf8'))).toEqual(second);
    expect(await appearance(reader, true)).toMatchObject(desired);

    await run.app.close();
    run = null;
    // A Windows CDP relaunch can connect both sockets yet never complete its
    // Playwright handshake. Use the established bounded retry on this same
    // disposable profile; all restart and isolation assertions still run.
    run = await launchDexerion({ attempts: 2, profile });
    const nextNormal = await accountWindow('default');
    const nextIsolated = await accountWindow(separate.id);
    expect((await state(nextIsolated)).tabs.some(t => t.url === base + '/article')).toBe(false);
    await expect.poll(() => page(base + '/article', 'document.readyState')).toBe('complete');
    await expect.poll(() => page(base + '/separate', 'document.readyState')).toBe('complete');
    expect(await appearance(await openReader(nextNormal))).toMatchObject(desired);
    expect(await appearance(await openReader(nextIsolated))).toMatchObject(second);
  } finally {
    try { if (run) await run.app.close(); }
    finally {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  }
});
