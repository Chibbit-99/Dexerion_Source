'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_THEME, DEFAULT_ACCENT, appearancePatch } = require('../../code/src/main/appearance');

test('appearance accepts only supported modes and canonical opaque hex accents', () => {
  assert.equal(DEFAULT_THEME, 'dark');
  assert.equal(DEFAULT_ACCENT, '#35c4ff');
  assert.deepEqual(appearancePatch({ theme: 'light', accent: '#A1b2C3', unrelated: true }), { theme: 'light', accent: '#a1b2c3' });
  assert.deepEqual(appearancePatch({ theme: 'dark' }), { theme: 'dark' });
  for (const accent of [null, '', '#abc', '#aabbcc00', 'red', 'url(local.svg)', '#abc000; color:red']) {
    assert.deepEqual(appearancePatch({ theme: 'invalid', accent }), {});
  }
  assert.deepEqual(appearancePatch({ theme: '', accent: '#FF6600' }), { accent: '#ff6600' });
  assert.deepEqual(appearancePatch(undefined), {});
});

test('Settings appearance controls save only that preference and reject malformed hex', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { JSDOM } = require('jsdom');
  const source = path.resolve(__dirname, '../../code/src/renderer/pages/settings.html');
  const dom = new JSDOM(fs.readFileSync(source, 'utf8'), { url: 'https://fixture.invalid/', runScripts: 'outside-only' });
  const state = { theme: DEFAULT_THEME, accent: DEFAULT_ACCENT, searchEngine: 'google' };
  const patches = [];
  const listen = {};
  const flush = () => new Promise(resolve => setImmediate(resolve));
  dom.window.dexerion = {
    on(channel, handler) { listen[channel] = handler; },
    async invoke(channel, patch) {
      if (channel === 'dex:settings') return { ...state };
      if (channel === 'dex:settings-save') {
        patches.push(JSON.parse(JSON.stringify(patch)));
        Object.assign(state, patch);
        return { ...state };
      }
      if (channel === 'dex:default-status') return { platform: 'linux' };
      if (channel === 'dex:ai-status') return { hasKey: false };
      if (channel === 'dex:logins' || channel === 'dex:ai-memory-list') return [];
      if (channel === 'dex:memory') return null;
      throw new Error('Unexpected call: ' + channel);
    },
  };
  try {
    const doc = dom.window.document;
    for (const script of doc.querySelectorAll('script:not([src])')) dom.window.eval(script.textContent);
    await flush();
    const dark = doc.querySelector('[data-theme-opt=dark]');
    const light = doc.querySelector('[data-theme-opt=light]');
    const hex = doc.getElementById('accentHex');
    assert.equal(dark.getAttribute('aria-pressed'), 'true');
    light.click();
    await flush();
    assert.equal(light.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(patches.map(p => Object.keys(p)), [['theme']]);
    assert.equal(doc.documentElement.dataset.theme, 'light');

    hex.value = '#nothex';
    hex.dispatchEvent(new dom.window.Event('change'));
    await flush();
    assert.equal(hex.getAttribute('aria-invalid'), 'true');
    assert.equal(patches.length, 1);
    hex.value = '112244';
    hex.dispatchEvent(new dom.window.Event('change'));
    await flush();
    assert.deepEqual(patches.at(-1), { accent: '#112244' });
    assert.equal(hex.value, '#112244');
    assert.equal(hex.hasAttribute('aria-invalid'), false);

    state.theme = 'dark';
    state.accent = '#eeeeee';
    listen['dex:ui-theme']({ ...state });
    assert.equal(dark.getAttribute('aria-pressed'), 'true');
    assert.equal(hex.value, '#eeeeee');
    doc.getElementById('resetAccent').click();
    await flush();
    assert.deepEqual(patches.at(-1), { accent: DEFAULT_ACCENT });
    assert.equal(doc.querySelector('[aria-label="Dexerion blue"]').getAttribute('aria-pressed'), 'true');
  } finally { dom.window.close(); }
});
