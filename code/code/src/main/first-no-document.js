'use strict';

const { webUrl } = require('./browser-parity');

function requestUrl(raw) {
  const url = webUrl(raw);
  if (!url) return null;
  url.hash = '';
  return url.href;
}

// A deliberately narrow, read-only observer: no header interception, retries,
// diagnostics, or saved state. Subscribe only while the same session has an
// explicit first-load candidate; normal pages and private sessions need none.
function createFirstNoDocument(responses) {
  const pending = new WeakMap();
  const subscribed = new Map();
  const committed = new WeakSet();

  function cancel(contents) {
    const item = pending.get(contents);
    if (!item) return;
    pending.delete(contents);
    const count = subscribed.get(item.session);
    if (count.tabs > 1) count.tabs -= 1;
    else {
      subscribed.delete(item.session);
      count.unsubscribe();
    }
  }

  function observeResponse(session, details) {
    if (details.resourceType !== 'mainFrame' || details.method !== 'GET' ||
        (details.statusCode !== 204 && details.statusCode !== 205)) return;
    const item = pending.get(details.webContents);
    if (!item || item.session !== session || item.requestId === undefined || item.requestId !== details.id ||
        requestUrl(details.url) !== item.expected) return;
    if (Object.keys(details.responseHeaders || {}).some(key => key.toLowerCase() === 'content-disposition')) return;
    item.noContent = true;
  }

  function begin(contents, target) {
    cancel(contents);
    const expected = requestUrl(target);
    if (!expected || committed.has(contents) || contents.isDestroyed() || contents.getURL() !== '' ||
        contents.isLoadingMainFrame()) return null;
    const session = contents.session;
    let count = subscribed.get(session);
    if (!count) {
      const unsubscribe = responses.subscribe(session, details => observeResponse(session, details));
      if (!unsubscribe) return null; // No observer means the old browser behavior.
      count = { tabs: 0, unsubscribe };
      subscribed.set(session, count);
    }
    count.tabs += 1;
    const item = { expected, target, session, started: false, requestId: undefined, noContent: false };
    pending.set(contents, item);
    return item;
  }

  function started(contents, raw) {
    const item = pending.get(contents);
    if (!item) return;
    if (item.started || requestUrl(raw) !== item.expected) cancel(contents);
    else item.started = true;
  }

  function allowedRequest(contents, details) {
    const item = pending.get(contents);
    if (!item) return;
    // Native request metadata and WebContents navigation notifications are
    // separate streams. Capture the matching request either way, but only
    // classify after the expected main-frame navigation also started.
    if (details.resourceType !== 'mainFrame' || details.method !== 'GET' || !Number.isSafeInteger(details.id) ||
        requestUrl(details.url) !== item.expected || (item.requestId !== undefined && item.requestId !== details.id)) {
      cancel(contents);
    } else item.requestId = details.id;
  }

  function didCommit(contents) {
    committed.add(contents);
    cancel(contents);
  }

  function finish(contents, item, rejected) {
    if (!item || pending.get(contents) !== item) return null;
    cancel(contents);
    return rejected && item.started && item.noContent && !contents.isDestroyed() && contents.getURL() === '' ? item.target : null;
  }

  return { begin, started, allowedRequest, didCommit, cancel, finish };
}

module.exports = { createFirstNoDocument };
