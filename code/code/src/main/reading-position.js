'use strict';

// Only used by Reading List actions. Keep the record small, local, and
// independent of page text, form values, browsing history and timers.
const MIN = 50, MAX = 950, MAX_HEIGHT = 10000000;

function marker(value) {
  if (!value || !Number.isInteger(value.at) || value.at < MIN || value.at >= MAX ||
      !Number.isInteger(value.height) || value.height < 100 || value.height > MAX_HEIGHT) return null;
  return { at: value.at, height: value.height };
}

function advance(current, sample) {
  const previous = marker(current);
  const next = marker(sample);
  // A deliberate save records the furthest usable point, not a later
  // re-reading of an earlier paragraph or a position near the footnotes.
  return next && (!previous || next.at > previous.at) ? next : null;
}

function articleKey(raw) {
  if (typeof raw !== 'string' || raw.length > 8192 || raw.includes('#')) return null;
  try {
    const u = new URL(raw);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
    return u.href;
  } catch { return null; }
}

// These execute synchronously in the existing reader isolated world of the
// top-level WebContents. Check the real location again inside that document
// so a stale main-process check cannot apply a position to a new route.
function positionScript(raw, saved) {
  const key = articleKey(raw);
  const target = saved === undefined ? null : marker(saved);
  if (!key || (saved !== undefined && !target)) return null;
  return `(() => {
    if (location.href !== ${JSON.stringify(key)} || document.visibilityState !== 'visible') return null;
    const root = document.scrollingElement;
    if (!root) return null;
    const height = root.scrollHeight;
    const room = height - root.clientHeight;
    if (room < root.clientHeight / 2 || root.clientHeight < 1 || height > ${MAX_HEIGHT}) return null;
    const saved = ${JSON.stringify(target)};
    if (!saved) return { at: Math.round(1000 * root.scrollTop / room), height };
    // Skip over navigation/history scroll and substantial changes in length.
    // Never wait for scripts/images to grow the page and scroll later.
    if (root.scrollTop !== 0 || height < saved.height * 0.75 || height > saved.height * 1.33) return null;
    root.scrollTo({ top: Math.round(room * saved.at / 1000), behavior: 'instant' });
    return true;
  })()`;
}

// Arm only for an explicit Resume. Electron can signal document completion
// while it still considers the main frame loading. Wait for both, keeping
// input cancellation armed until the isolated script can run immediately.
function watchResume(wc, url, saved, isCurrent) {
  const script = positionScript(url, saved);
  if (!script) return;
  let initialStart = false, finished = false, armed = true;
  const timeout = setTimeout(() => cleanup(), 12000);
  timeout.unref();
  const cleanup = () => {
    armed = false;
    clearTimeout(timeout);
    wc.removeListener('did-finish-load', ready);
    wc.removeListener('did-start-navigation', started);
    wc.removeListener('did-redirect-navigation', redirected);
    wc.removeListener('did-stop-loading', applyIfReady);
    wc.removeListener('did-fail-load', failed);
    wc.removeListener('render-process-gone', cleanup);
    wc.removeListener('before-input-event', cleanup);
    wc.removeListener('before-mouse-event', mouseIntent);
    wc.removeListener('input-event', wheelIntent);
    wc.removeListener('destroyed', cleanup);
  };
  const started = (e, oldUrl, oldSame, oldMain) => {
    if (!(e.isMainFrame ?? oldMain)) return;
    if (initialStart || (e.isSameDocument ?? oldSame) || (e.url ?? oldUrl) !== url) cleanup();
    initialStart = true;
  };
  const redirected = (e, _url, _same, oldMain) => { if (e.isMainFrame ?? oldMain) cleanup(); };
  const mouseIntent = (_e, mouse) => {
    if (mouse?.type === 'mouseDown') cleanup();
  };
  // Chromium forwards wheel events separately from its normal mouse callback.
  const wheelIntent = (_e, input) => { if (input?.type === 'mouseWheel') cleanup(); };
  const failed = (_event, _code, _description, _url, mainFrame) => { if (mainFrame) cleanup(); };
  const applyIfReady = () => {
    if (!armed || !finished || wc.isLoadingMainFrame()) return;
    cleanup();
    if (!initialStart || wc.isDestroyed() || wc.getURL() !== url || !isCurrent()) return;
    // The isolated script independently checks the exact current location,
    // visibility, geometry and any scroll already made in the document.
    void wc.executeJavaScriptInIsolatedWorld(792, [{ code: script }]).catch(() => {});
  };
  const ready = () => { finished = true; applyIfReady(); };
  wc.once('did-finish-load', ready);
  wc.on('did-start-navigation', started);
  wc.on('did-redirect-navigation', redirected);
  wc.on('did-stop-loading', applyIfReady);
  wc.on('did-fail-load', failed);
  wc.once('render-process-gone', cleanup);
  wc.once('before-input-event', cleanup);
  wc.on('before-mouse-event', mouseIntent);
  wc.on('input-event', wheelIntent);
  wc.once('destroyed', cleanup);
}

module.exports = { advance, articleKey, marker, positionScript, watchResume };
