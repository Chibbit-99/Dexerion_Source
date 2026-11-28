// Preload: controlled bridge for the shell UI + future AI hook point.
// contextIsolated; the shell never gets raw Node access. Future Dexerion
// Assist/Agent/Vision systems will call window.dexerion.* which routes
// through permission checks in the main process.
const { contextBridge, ipcRenderer } = require('electron');

// Dexerion's own renderers may call any channel: the shell (file://) and the
// internal pages (dexerion://) are first-party code, and every privileged
// handler re-checks the sender in the main process (needChrome/chromeSender)
// before it acts.
//
// A page on the WEB is different. It runs in the same preload, so without a
// rule here concrete page script could request privileged operations. Only
// Google sign-in detection is public. Credential IPC belongs exclusively to
// the isolated top-frame preload and is never reachable via this bridge.
const WEB_CHANNELS = new Set(['dex:google-detected']);

if (process.isMainFrame && (window.location.protocol === 'https:' || window.location.protocol === 'http:')) {
  // Other contexts can use a sandboxed version of this preload, where local
  // require is unavailable. Main separately accepts only attached normal tabs.
  try { require('./src/preload/credential-controller').installCredentialController(window, ipcRenderer); } catch {}
}

if (process.isMainFrame && window.location.protocol === 'dexerion:' && window.location.hostname === 'reader') {
  // The article itself remains scriptless: only this isolated, bundled
  // preload can wire its native controls, with sender checks in main.
  window.addEventListener('DOMContentLoaded', () => {
    try { require('./src/preload/reader-controller').installReaderController(window, ipcRenderer); } catch {}
  }, { once: true });
}

function isWebPage() {
  try {
    const proto = String(window.location.protocol || '').toLowerCase();
    return proto !== 'file:' && proto !== 'dexerion:';
  } catch {
    // If the protocol cannot be read, treat the page as untrusted.
    return true;
  }
}

// Main-process -> renderer events have their own allowlist. They are one-way
// notifications for first-party pages only; web pages keep the WEB_CHANNELS
// restriction above and cannot subscribe here.
const RENDERER_EVENTS = new Set([
  'dex:window-fullscreen', // BrowserWindow has entered or left OS fullscreen
  'dex:overlay-fullscreen-changed', // preview overlay button label/aria-pressed
]);

function refused(ch) {
  return new Error('Dexerion: "' + ch + '" is not available to this page.');
}

contextBridge.exposeInMainWorld('dexerion', {
  invoke: (ch, ...args) => {
    if (isWebPage() && !WEB_CHANNELS.has(ch)) return Promise.reject(refused(ch));
    return ipcRenderer.invoke(ch, ...args);
  },
  on: (ch, fn) => {
    if (isWebPage() && !WEB_CHANNELS.has(ch)) return;
    ipcRenderer.on(ch, (e, ...a) => fn(...a));
  },
  // Allowlisted, one-way renderer events. Kept separate from `on` so adding a
  // main->renderer notification never widens the web-page channel set.
  onRendererEvent: (ch, fn) => {
    if (isWebPage() || !RENDERER_EVENTS.has(ch)) return;
    ipcRenderer.on(ch, (e, ...a) => fn(...a));
  },
  // Namespaced future-AI capability API (deny-by-default, see permissions.js).
  ai: {
    request: (perm) => {
      if (isWebPage()) return Promise.reject(refused('dex:ai-request'));
      return ipcRenderer.invoke('dex:ai-request', perm);
    },
  },
});
