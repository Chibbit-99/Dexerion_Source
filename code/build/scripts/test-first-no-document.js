'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createFirstNoDocument } = require('../../code/src/main/first-no-document');
const { createMainFrameResponses } = require('../../code/src/main/main-frame-responses');

function helper() {
  const responses = createMainFrameResponses();
  return Object.assign(createFirstNoDocument(responses), { responses });
}

const target = 'https://example.test/a?local=1#chosen';
const netUrl = 'https://example.test/a?local=1';

function session() {
  return { webRequest: { onResponseStarted(filter, listener) {
    this.changes ||= [];
    this.changes.push(filter);
    this.listener = listener;
  } } };
}
function contents(owner = session(), url = '') {
  return { session: owner, url, loading: false, gone: false,
    getURL() { return this.url; }, isDestroyed() { return this.gone; },
    isLoadingMainFrame() { return this.loading; } };
}
function details(wc, patch) {
  return { webContents: wc, id: 7, url: netUrl, method: 'GET', statusCode: 204, resourceType: 'mainFrame', ...patch };
}
function track(flow, wc, patch) {
  flow.responses.enable(wc.session);
  const candidate = flow.begin(wc, target);
  assert.ok(candidate);
  flow.started(wc, target);
  flow.allowedRequest(wc, details(wc, patch));
  return candidate;
}

test('a proven empty response preserves only an explicit safe retry target and unsubscribes on settlement', () => {
  for (const statusCode of [204, 205]) {
    const flow = helper(), wc = contents();
    const candidate = track(flow, wc);
    const observer = wc.session.webRequest;
    assert.deepEqual(observer.changes, [{ urls: ['http://*/*', 'https://*/*'], types: ['mainFrame'] }]);
    observer.listener(details(wc, { statusCode }));
    assert.equal(flow.finish(wc, candidate, true), target);
    assert.deepEqual(observer.changes.slice(1), [null]);
    assert.equal(flow.finish(wc, candidate, true), null);
    assert.equal(wc.getURL(), '');
  }
});

test('navigation start and native request may arrive in either order, but both must correlate', () => {
  for (const start of [target, null, 'https://other.test/']) {
    const flow = helper(), wc = contents();
    flow.responses.enable(wc.session);
    const candidate = flow.begin(wc, target);
    flow.allowedRequest(wc, details(wc));
    wc.session.webRequest.listener(details(wc));
    if (start) flow.started(wc, start);
    assert.equal(flow.finish(wc, candidate, true), start === target ? target : null);
  }
});

test('refuses prior documents, intentional blank, credentialed or non-web URLs, and an existing provisional navigation', () => {
  const flow = helper(), space = session();
  const issued = contents(space);
  for (const url of ['about:blank', 'file:///a', 'https://example.test/a']) {
    assert.equal(flow.begin(contents(space, url), target), null);
  }
  for (const url of ['https://name:secret@example.test/', 'ftp://example.test/', 'dexerion://newtab']) {
    assert.equal(flow.begin(issued, url), null);
  }
  issued.loading = true;
  assert.equal(flow.begin(issued, target), null);
  issued.loading = false;
  flow.didCommit(issued);
  assert.equal(flow.begin(issued, target), null);
  assert.equal(space.webRequest.changes, undefined);
});

test('ordinary aborts, downloads, subframe responses, different requests and successful loads never offer retry', () => {
  for (const patch of [undefined, { statusCode: 200 }, { method: 'POST' }, { resourceType: 'subFrame' }, { id: 8 },
    { url: 'https://example.test/other?local=1' }, { responseHeaders: { 'Content-Disposition': ['attachment'] } }]) {
    const flow = helper(), wc = contents(), candidate = track(flow, wc);
    if (patch) wc.session.webRequest.listener(details(wc, patch));
    assert.equal(flow.finish(wc, candidate, true), null, JSON.stringify(patch));
  }
  const flow = helper(), wc = contents(), candidate = track(flow, wc);
  wc.session.webRequest.listener(details(wc));
  assert.equal(flow.finish(wc, candidate, false), null);
});

test('Stop, redirect or superseding navigation, ambiguous request ID and renderer loss drop a candidate', () => {
  const invalidate = [
    (f, w) => f.cancel(w),                 // Stop and redirect are explicit cancel calls in main
    (f, w) => f.started(w, target),         // even an identical new navigation supersedes it
    (f, w) => f.allowedRequest(w, details(w, { id: 9 })),
    (f, w) => { w.gone = true; f.cancel(w); },
    (f, w) => { w.url = 'about:blank'; f.didCommit(w); },
  ];
  for (const abandon of invalidate) {
    const flow = helper(), wc = contents(), candidate = track(flow, wc);
    wc.session.webRequest.listener(details(wc));
    abandon(flow, wc);
    assert.equal(flow.finish(wc, candidate, true), null);
    assert.equal(wc.session.webRequest.listener, undefined);
  }
});

test('never borrows another tab or profile response, and removes a session observer after its last candidate', () => {
  const flow = helper(), shared = session(), isolated = session();
  const a = contents(shared), b = contents(shared), c = contents(isolated);
  const first = track(flow, a), second = track(flow, b), third = track(flow, c);
  assert.equal(shared.webRequest.changes.length, 1);
  shared.webRequest.listener(details(c));
  shared.webRequest.listener(details(a, { webContents: undefined }));
  shared.webRequest.listener(details(b));
  assert.equal(flow.finish(a, first, true), null);
  assert.equal(shared.webRequest.changes.length, 1);
  assert.equal(flow.finish(c, third, true), null);
  assert.equal(isolated.webRequest.listener, undefined);
  assert.equal(flow.finish(b, second, true), target);
  assert.equal(shared.webRequest.listener, undefined);
});

test('shared response owner never subscribes an unguarded session or drops another native consumer', () => {
  const f = helper(), wc = contents();
  const native = wc.session.webRequest;
  assert.equal(f.begin(wc, target), null);
  assert.equal(native.changes, undefined);
  f.responses.enable(wc.session);
  let observations = 0;
  const unrelated = f.responses.subscribe(wc.session, () => { observations += 1; });
  const candidate = track(f, wc);
  assert.equal(native.changes.length, 1);
  native.listener(details(wc));
  assert.equal(f.finish(wc, candidate, true), target);
  assert.equal(observations, 1);
  assert.equal(native.changes.length, 1);
  native.listener(details(wc));
  assert.equal(observations, 2);
  unrelated();
  unrelated();
  assert.deepEqual(native.changes.slice(1), [null]);
});
