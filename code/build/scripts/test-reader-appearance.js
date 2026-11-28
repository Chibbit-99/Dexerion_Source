'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULTS, readerAppearance, readerPatch, readerSurface } = require('../../code/src/main/reader-appearance');
const { prepareReader, readerPage } = require('../../code/src/main/browser-parity');

test('only whitelisted appearance fields and values can be saved', () => {
  const input = { theme: 'dark', size: 'arbitrary CSS', spacing: 'relaxed', width: { value: 'wide' }, url: 'https://example.com/' };
  assert.deepEqual(readerAppearance(input), { theme: 'dark', size: 'medium', spacing: 'relaxed', width: 'medium' });
  assert.deepEqual(readerAppearance(null), DEFAULTS);
  for (const patch of [null, [], { theme: 'sepia' }, { theme: 'dark', url: 'https://example.test' }, { width: '42%' }, { constructor: 'anything' }]) {
    assert.equal(readerPatch(patch), null);
  }
  assert.deepEqual(readerPatch({ width: 'narrow' }), { width: 'narrow' });
});

test('explicit appearance overrides the launch palette without changing the system option', () => {
  assert.equal(readerSurface(DEFAULTS, true).palette, 'dark');
  assert.equal(readerSurface(DEFAULTS, false).palette, 'light');
  assert.equal(readerSurface({ theme: 'light' }, true).palette, 'light');
  assert.equal(readerSurface({ theme: 'dark' }, false).palette, 'dark');
  const page = readerPage(prepareReader('https://example.test/?q=<unsafe>', {
    title: '<svg onload=x>', blocks: [{ tag: 'script', text: '<img src=x onerror=x>' }],
  }), { theme: 'light', size: 'larger', spacing: 'tight', width: 'wide' }, true);
  assert.match(page, /data-reader-theme="light"/);
  assert.match(page, /data-reader-palette="light"/);
  assert.match(page, /data-reader-size="larger"/);
  assert.match(page, /data-reader-spacing="tight"/);
  assert.match(page, /data-reader-width="wide"/);
  assert.match(page, /&lt;img/);
  assert.doesNotMatch(page, /<script|<svg|<img/);
});
