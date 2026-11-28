'use strict';
const { expect } = require('@playwright/test');

function sidebarSettings({ app, win }) {
  let tabId;
  const invoke = (channel, ...args) => win.evaluate(([name, values]) => window.dexerion.invoke(name, ...values), [channel, args]);
  const page = script => app.evaluate(({ webContents }, code) => {
    const page = webContents.getAllWebContents().find(wc => /^dexerion:\/\/settings\/?#sidebar$/.test(wc.getURL()));
    return page ? page.executeJavaScript(code) : null;
  }, script);
  async function open() {
    await expect.poll(async () => Boolean((await invoke('dex:get-state')).active)).toBe(true);
    await win.getByRole('button', { name: 'Tab sidebar settings' }).click();
    await expect.poll(() => page('document.querySelector("#sidebar")?.dataset.ready')).toBe('true');
    tabId = (await invoke('dex:get-state')).tabs.find(t => /^dexerion:\/\/settings\/?#sidebar$/.test(t.url))?.id;
    expect(tabId).toBeTruthy();
  }
  async function close() {
    if (tabId) await invoke('dex:close-tab', tabId);
    tabId = null;
  }
  const locator = label => 'Array.from(document.querySelectorAll("#sidebar [aria-label]")).find(e => e.getAttribute("aria-label") === ' + JSON.stringify(label) + ')';
  async function set(label, value) {
    const code = locator(label);
    await page(`(() => {
      const input = (${code});
      if (!input || input.disabled) throw new Error('Sidebar control not available');
      document.querySelector('#sidebar-save-status').textContent = '';
      if (input.type === 'checkbox') input.checked = ${JSON.stringify(value)};
      else input.value = ${JSON.stringify(String(value))};
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await expect.poll(() => page('document.querySelector("#sidebar-save-status").textContent')).toBe('Sidebar settings saved.');
  }
  const get = label => page(`(() => { const input = (${locator(label)}); return input?.type === 'checkbox' ? input.checked : input?.value; })()`);
  return { open, close, set, get };
}
module.exports = { sidebarSettings };
