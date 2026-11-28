'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { findLaunchUrls } = require('../../code/src/main/defaultbrowser');

test('desktop activation accepts multiple web and file URLs, but not arbitrary schemes or flags', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dexerion-launch-args-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'a page #1.html');
  writeFileSync(file, 'local fixture');
  assert.deepEqual(findLaunchUrls([
    'dexerion', '--user-data-dir=somewhere', 'http://', 'javascript:alert(0)',
    'https://example.com/?x=a%20b&y=2', 'http://localhost:8000/next',
    file, 'file:///already-encoded.htm', path.join(dir, 'missing.htm'),
  ]), ['https://example.com/?x=a%20b&y=2', 'http://localhost:8000/next',
    pathToFileURL(file).href, 'file:///already-encoded.htm']);
});

test('bulk inputs have a startup budget', () => {
  const args = Array.from({ length: 200 }, (_, i) => 'https://example.com/' + i);
  assert.deepEqual(findLaunchUrls(['dexerion', ...args]), args.slice(0, 100));
});
