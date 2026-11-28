'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { canNavigatePrivate, resolvePrivateAddress } = require('../../code/src/main/private-policy');

test('private navigation accepts web addresses only and does not search for forbidden protocols', () => {
  assert.equal(resolvePrivateAddress('http://127.0.0.1:8898/fixture'), 'http://127.0.0.1:8898/fixture');
  assert.equal(resolvePrivateAddress('example.test/path'), 'https://example.test/path');
  assert.equal(resolvePrivateAddress('https://example.test:443/path?token=local'), 'https://example.test/path?token=local');
  assert.equal(resolvePrivateAddress('example query', 'bing'), 'https://www.bing.com/search?q=example%20query');
  for (const url of ['file:///tmp/test', 'dexerion://settings', 'dexsite://test', 'javascript:0',
    'data:text/plain,fixture', 'mailto:fixture@example.test', 'https://user:pass@example.test/', '/tmp/local']) {
    assert.equal(resolvePrivateAddress(url), null, url);
    assert.equal(canNavigatePrivate(url), false, url);
  }
  assert.equal(canNavigatePrivate('data:text/plain,fixture', false), true);
  assert.equal(canNavigatePrivate('about:blank'), true);
  assert.equal(resolvePrivateAddress('a'.repeat(8193)), null);
});
