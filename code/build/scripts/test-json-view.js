'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { LIMITS, parseJsonTree, showJsonView } = require('../../code/src/main/json-view');

test('JSON tree keeps original source spans, ordering, large integers and duplicate keys', () => {
  const raw = ' {"z":9007199254740993123, "a":-0,"a":1E+099,"__proto__":[null,true,false,"\\u003cimg>"]} ';
  const result = parseJsonTree(raw, LIMITS);
  const slice = value => raw.slice(value.from, value.to);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.root.entries.map(item => raw.slice(...item.key)), ['"z"', '"a"', '"a"', '"__proto__"']);
  assert.deepEqual(result.root.entries.slice(0, 3).map(item => slice(item.value)), ['9007199254740993123', '-0', '1E+099']);
  assert.deepEqual(result.root.entries[3].value.entries.map(item => slice(item.value)), ['null', 'true', 'false', '"\\u003cimg>"']);
  for (const scalar of ['null', 'false', 'true', '""', '"a\\n"', '200.00', '0e-5', '-0', '[]', '{}']) {
    assert.equal(parseJsonTree(scalar, LIMITS).status, 'ok', scalar);
  }
});

test('reject malformed JSON and cap document length, depth and total nodes before display', () => {
  for (const invalid of ['', '01', 'truex', '[1,]', '{"x":1,}', '{"x" 1}', '[[]', '"bad\\v"', '"bad\\u123x"',
    '"control\u0009"', '1.', '-1e', '1 2', 'undefined', '\u00a01']) {
    assert.throws(() => JSON.parse(invalid), undefined, invalid);
    assert.equal(parseJsonTree(invalid, LIMITS).status, 'invalid', invalid);
  }
  const limits = { chars: 20, depth: 2, nodes: 8 };
  assert.equal(parseJsonTree(' '.repeat(21) + '{}', limits).status, 'limit');
  assert.equal(parseJsonTree('[[[[]]]]', limits).status, 'limit');
  assert.equal(parseJsonTree('[0,1,2,3,4,5,6,7,8]', limits).status, 'limit');
  assert.equal(parseJsonTree('[[[]]]', limits).status, 'ok');
});

test('JSON viewer stops before applying DOM changes if the tab or native main frame changes', async () => {
  function fixture(inspect) {
    const wc = new EventEmitter();
    const source = 'https://example.test/data';
    wc.mainFrame = { url: source, parent: null };
    wc.getURL = () => source;
    wc.isDestroyed = () => false;
    wc.isLoadingMainFrame = () => false;
    wc.calls = [];
    wc.executeJavaScriptInIsolatedWorld = async (_world, [script]) => {
      wc.calls.push(script.code);
      if (wc.calls.length === 1) { inspect(wc); return 'candidate'; }
      return 'shown';
    };
    return wc;
  }
  for (const change of [
    wc => wc.emit('did-start-navigation', { isMainFrame: true, url: 'https://example.test/data' }),
    wc => { wc.mainFrame = { ...wc.mainFrame }; },
    wc => { wc.isLoadingMainFrame = () => true; },
  ]) {
    const wc = fixture(change);
    assert.equal((await showJsonView(wc, () => true)).ok, false);
    assert.equal(wc.calls.length, 1);
    assert.equal(wc.listenerCount('did-start-navigation'), 0);
  }
  const tab = fixture(() => {});
  assert.equal((await showJsonView(tab, () => tab.calls.length === 0)).ok, false);
  assert.equal(tab.calls.length, 1);
  const current = fixture(wc => wc.emit('did-start-navigation', { isMainFrame: false }));
  assert.deepEqual(await showJsonView(current, () => true), { ok: true });
  assert.equal(current.calls.length, 2);
  for (const code of current.calls) assert.doesNotThrow(() => new Function(code));
  assert.equal(current.listenerCount('did-start-navigation'), 0);
});
