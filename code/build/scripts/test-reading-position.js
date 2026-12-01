'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { advance, articleKey, marker, positionScript } = require('../../code/src/main/reading-position');
const url = 'https://reader.example/notes?edition=2';

function evaluate(script, { href = url, height = 2800, viewport = 800, top = 0, visible = true } = {}) {
  const positions = [];
  const result = vm.runInNewContext(script, {
    location: { href },
    document: { visibilityState: visible ? 'visible' : 'hidden', scrollingElement: {
      scrollHeight: height, clientHeight: viewport, scrollTop: top,
      scrollTo: ({ top, behavior }) => positions.push([top, behavior]),
    } },
  });
  return [result && typeof result === 'object' ? { ...result } : result, positions];
}

test('the marker is small, bounded and advances only to a further partial reading point', () => {
  const halfway = { at: 500, height: 2800 };
  assert.deepEqual(marker({ ...halfway, ignored: 'x' }), halfway);
  for (const bad of [null, { ...halfway, at: 49 }, { ...halfway, at: 950 }, { ...halfway, at: Infinity },
    { ...halfway, height: '2800' }, { ...halfway, height: 10000001 }]) assert.equal(marker(bad), null);
  assert.equal(advance(halfway, { at: 250, height: 2800 }), null);
  assert.equal(advance(halfway, halfway), null);
  assert.deepEqual(advance(halfway, { at: 650, height: 3000 }), { at: 650, height: 3000 });
});
test('only an exact ordinary web article with no fragment is eligible', () => {
  assert.equal(articleKey(url), url);
  assert.notEqual(articleKey(url.replace('2', '3')), url);
  for (const u of [url + '#', url + '#part', 'file:///etc/example', 'dexerion://reader/example',
    'https://name:pass@reader.example/notes', '']) assert.equal(articleKey(u), null);
});
test('on-demand sampling does not modify or retain the page', () => {
  const script = positionScript(url);
  assert.deepEqual(evaluate(script, { top: 750 }), [{ at: 375, height: 2800 }, []]);
  assert.deepEqual(evaluate(script, { height: 900 }), [null, []]);
  assert.deepEqual(evaluate(script, { visible: false }), [null, []]);
  assert.deepEqual(evaluate(script, { href: url + '#part' }), [null, []]);
});
test('resume applies once at the current unscrolled exact URL, or does nothing', () => {
  assert.equal(positionScript(url, { at: 999, height: 2800 }), null);
  const script = positionScript(url, { at: 500, height: 2800 });
  assert.deepEqual(evaluate(script, { viewport: 720 }), [true, [[1040, 'instant']]]);
  assert.deepEqual(evaluate(script, { top: 12 }), [null, []]);
  assert.deepEqual(evaluate(script, { href: url.replace('2', '3') }), [null, []]);
  assert.deepEqual(evaluate(script, { href: url + '#part' }), [null, []]);
  assert.deepEqual(evaluate(script, { height: 1600 }), [null, []]);
  assert.deepEqual(evaluate(script, { height: 4000 }), [null, []]);
});

test('loading resume cancels on wheel or pointer intent without swallowing the event', () => {
  const { EventEmitter } = require('node:events');
  const { watchResume } = require('../../code/src/main/reading-position');
  function run(interleave, { loading = false, current = true, beforeStop = () => {} } = {}) {
    const contents = new EventEmitter();
    const called = [];
    Object.assign(contents, {
      isDestroyed: () => false, isLoadingMainFrame: () => loading, getURL: () => url,
      executeJavaScriptInIsolatedWorld: async (world, scripts) => { called.push([world, scripts]); },
    });
    const started = { isMainFrame: true, isSameDocument: false, url };
    watchResume(contents, url, { at: 500, height: 2800 }, () => current);
    contents.emit('did-start-navigation', started);
    contents.emit('dom-ready');
    assert.equal(called.length, 0, 'must not queue execution while Electron can defer it');
    interleave(contents, started);
    contents.emit('did-finish-load');
    if (loading) assert.equal(called.length, 0, 'document completion while still loading must not queue a scroll');
    beforeStop(contents);
    loading = false;
    contents.emit('did-stop-loading');
    contents.emit('did-finish-load');
    assert.deepEqual(contents.eventNames(), [], 'temporary listeners cleaned');
    return called.length;
  }
  assert.equal(run(() => {}), 1);
  assert.equal(run(() => {}, { loading: true }), 1);
  assert.equal(run(() => {}, { loading: true, beforeStop: wc => wc.emit('input-event', {}, { type: 'mouseWheel' }) }), 0);
  assert.equal(run(() => {}, { loading: true, beforeStop: wc => wc.emit('did-fail-load', {}, -3, '', url, true) }), 0);
  assert.equal(run(() => {}, { current: false }), 0);
  const inputContinues = { preventDefault() { assert.fail('browser input must still reach the page'); } };
  assert.equal(run(wc => wc.emit('input-event', inputContinues, { type: 'mouseWheel' })), 0);
  assert.equal(run(wc => wc.emit('before-mouse-event', inputContinues, { type: 'mouseDown' })), 0);
  assert.equal(run(wc => wc.emit('input-event', inputContinues, { type: 'mouseMove' })), 1);
  assert.equal(run(wc => wc.emit('before-mouse-event', inputContinues, { type: 'mouseMove' })), 1);
  assert.equal(run(wc => wc.emit('before-input-event', {})), 0);
  assert.equal(run(wc => wc.emit('did-start-navigation', { isMainFrame: false, url: url + '#nested' })), 1);
  assert.equal(run((wc, started) => wc.emit('did-start-navigation', started)), 0);
  assert.equal(run(wc => wc.emit('did-redirect-navigation', { isMainFrame: true })), 0);
  assert.equal(run(wc => wc.emit('did-stop-loading')), 1);
  assert.equal(run(wc => wc.emit('render-process-gone')), 0);
});
