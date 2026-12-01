'use strict';
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');
const src = path.join(__dirname, '../../code');
const html = readFileSync(path.join(src, 'src/renderer/pages/settings.html'), 'utf8');
const js = readFileSync(path.join(src, 'assets/settings-search-page.js'), 'utf8');

test('settings search filters authored sections without reading private control values or saving', () => {
  const browser = new JSDOM(html, { runScripts: 'outside-only', url: 'dexerion://settings' });
  try {
    const { document, Event, KeyboardEvent } = browser.window;
    const get = id => document.getElementById(id);
    const search = get('settings-search');
    get('aikey').value = 'fixturePrivateNeedle';
    get('dl').value = 'fixturePrivateFolder';
    Object.defineProperty(browser.window, 'dexerion', { get() { throw Error('no settings IPC allowed'); } });
    browser.window.eval(js);
    const searchFor = value => {
      search.value = value;
      search.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const names = () => [...document.querySelectorAll('[data-settings-search]:not([hidden]) h3')].map(e => e.textContent);
    assert.equal(names().length, 13);
    searchFor('SiDE   ani');
    assert.deepEqual(names(), ['Sidebar']);
    assert.equal(get('settings-search-status').textContent, '1 matching settings section.');
    searchFor('fixturePrivateNeedle');
    assert.deepEqual(names(), []);
    searchFor('fixturePrivateFolder');
    assert.deepEqual(names(), []);
    assert.equal(get('settings-search-status').textContent, 'No settings sections match.');
    get('clear-settings-search').click();
    assert.equal(document.activeElement, search);
    assert.equal(names().length, 13);
    searchFor('accent');
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(names().length, 13);
    searchFor('welcome');
    assert.deepEqual(names(), ['Startup and setup']);
    document.querySelector('a[href="#sidebar"]').click();
    assert.equal(get('sidebar').hidden, false);
    const key = () => new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true });
    get('dl').focus();
    get('dl').dispatchEvent(key());
    assert.equal(document.activeElement, get('dl'));
    document.body.dispatchEvent(key());
    assert.equal(document.activeElement, search);
  } finally { browser.window.close(); }
});
