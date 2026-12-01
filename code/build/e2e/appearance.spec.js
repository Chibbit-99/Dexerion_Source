'use strict';
const { test, expect } = require('@playwright/test');
const { launchDexerion } = require('./app');
const fs = require('node:fs');

test('Settings light mode and custom accent update live and survive restart', async () => {
  let run, profile;
  const invoke = (channel, ...args) => run.win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
  const inPage = (url, expression) => run.app.evaluate(({ webContents }, [target, source]) => {
    const page = webContents.getAllWebContents().find(wc => wc.getURL() === target);
    return page ? page.executeJavaScript(source) : null;
  }, [url, expression]);
  const atSettings = expression => inPage('dexerion://settings', expression);
  const shellAccent = () => run.win.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  function expectReady() {
    return expect.poll(() => atSettings('document.getElementById("accentHex").disabled')).toBe(false);
  }
  const readPage = `(() => {
    const html = document.documentElement, css = getComputedStyle(html);
    const contrast = document.createElement('span');
    contrast.style.color = 'var(--accent-ink)';
    document.body.append(contrast);
    const color = getComputedStyle(contrast).color;
    contrast.remove();
    return { mode: html.dataset.theme, scheme: css.colorScheme, accent: css.getPropertyValue('--accent').trim(), color };
  })()`;
  try {
    run = await launchDexerion({ attempts: 1 });
    profile = run.profile;
    await expect.poll(async () => Boolean((await invoke('dex:get-state')).active)).toBe(true);
    await expect(run.win.locator('html')).toHaveAttribute('data-theme', 'dark');
    await invoke('dex:new-tab', 'dexerion://bookmarks', false);
    await expect.poll(() => inPage('dexerion://bookmarks', 'document.documentElement.dataset.theme')).toBe('dark');
    await invoke('dex:new-tab', 'dexerion://settings', false);
    await expectReady();
    const findSettings = query => atSettings(`(() => {
      const input = document.getElementById('settings-search');
      input.value = ${JSON.stringify(query)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return [...document.querySelectorAll('[data-settings-search]')]
        .filter(card => getComputedStyle(card).display !== 'none').map(card => card.querySelector('h3').textContent);
    })()`);
    await expect.poll(() => atSettings('document.getElementById("settings-search-area").hidden')).toBe(false);
    expect(await findSettings('siDE ani')).toEqual(['Sidebar']);
    expect(await findSettings('not-a-real-setting')).toEqual([]);
    expect(await atSettings('document.getElementById("settings-search-status").textContent')).toBe('No settings sections match.');
    await atSettings('document.getElementById("clear-settings-search").click()');
    expect(await atSettings('document.activeElement.id')).toBe('settings-search');
    expect(await findSettings('accent')).toEqual(['Appearance']);

    await atSettings('document.querySelector("[data-theme-opt=light]").click()');
    await expect(run.win.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect.poll(() => atSettings('document.querySelector("[data-theme-opt=light]").getAttribute("aria-pressed")')).toBe('true');
    await expect.poll(() => inPage('dexerion://bookmarks', 'document.documentElement.dataset.theme')).toBe('light');
    await expect.poll(() => atSettings('matchMedia("(prefers-color-scheme: light)").matches')).toBe(true);

    const rose = `document.querySelector('[data-c="#ff6b9d"]')`;
    await atSettings(rose + '.click()');
    await expect.poll(shellAccent).toBe('#ff6b9d');
    await expect.poll(() => atSettings(rose + '.getAttribute("aria-pressed")')).toBe('true');

    await atSettings(`(() => {
      const picker = document.getElementById('customAccent');
      picker.value = '#28516a';
      picker.dispatchEvent(new Event('change', {bubbles: true}));
    })()`);
    await expect.poll(shellAccent).toBe('#28516a');

    await atSettings(`(() => {
      const hex = document.getElementById('accentHex');
      hex.value = '#112244';
      hex.dispatchEvent(new Event('change', {bubbles: true}));
    })()`);
    await expect.poll(shellAccent).toBe('#112244');
    await expect.poll(() => atSettings(readPage)).toEqual({
      mode: 'light', scheme: 'light', accent: '#112244', color: 'rgb(255, 255, 255)',
    });
    await expect.poll(() => inPage('dexerion://bookmarks', 'document.documentElement.style.getPropertyValue("--accent")')).toBe('#112244');

    await invoke('dex:settings-save', {theme: 'invalid', accent: 'transparent'});
    await expect(run.win.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect.poll(shellAccent).toBe('#112244');

    await run.app.close();
    run = null;
    run = await launchDexerion({ attempts: 1, profile });
    await expect(run.win.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect.poll(shellAccent).toBe('#112244');
    await expectReady();
    await expect.poll(() => atSettings('document.getElementById("accentHex").value')).toBe('#112244');
    await atSettings('document.getElementById("resetAccent").click()');
    await expect.poll(shellAccent).toBe('#35c4ff');
    await expect.poll(() => atSettings(readPage)).toEqual({
      mode: 'light', scheme: 'light', accent: '#35c4ff', color: 'rgb(0, 0, 0)',
    });
  } finally {
    try { if (run) await run.app.close(); }
    finally { if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  }
});
