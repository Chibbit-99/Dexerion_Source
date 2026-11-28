'use strict';

// Deliberately independent of createBrowser: no account data, history,
// bookmarks, known passwords, extension access, tab restore or AI bridge.
const { BrowserWindow, WebContentsView, ipcMain, session } = require('electron');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { canNavigatePrivate, resolvePrivateAddress } = require('./private-policy');

const shellFile = path.join(__dirname, '../renderer/private.html');
const shellURL = pathToFileURL(shellFile).href;
const toolbarHeight = 96;
const sharedOptions = { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, devTools: false,
  disableHtmlFullscreenWindowResize: true };

function createPrivateWindows(readAppearance) {
  let current = null;
  const windows = new Map(); // keyed by the private chrome's WebContents, never a page
  function context() {
    if (current) return current;
    const memory = session.fromPartition('dexerion-private-' + randomUUID(), { cache: false });
    // Never attach normal session protocols, extensions, permissions, login
    // prompts, webRequest policy, or download/history listeners to this session.
    memory.setPermissionCheckHandler(() => false);
    memory.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    memory.setDevicePermissionHandler(() => false);
    memory.setDisplayMediaRequestHandler((_request, done) => done({}));
    memory.on('will-download', (e, _item, contents) => {
      e.preventDefault();
      for (const state of windows.values()) {
        if ([...state.tabs.values()].some(tab => tab.view?.webContents === contents)) {
          notice(state, 'Downloads are unavailable in private windows.');
          break;
        }
      }
    });
    current = { memory, size: 0 };
    return current;
  }
  function clearContext(ctx) {
    if (ctx !== current || ctx.size !== 0) return;
    // A new private window receives a new partition immediately, even if
    // Chromium is still finishing the previous partition's async cleanup.
    current = null;
    void Promise.allSettled([
      ctx.memory.closeAllConnections(), ctx.memory.clearStorageData(),
      ctx.memory.clearCache(), ctx.memory.clearAuthCache(),
    ]);
  }

  function emit(state) {
    if (state.win.isDestroyed()) return;
    const currentTab = state.tabs.get(state.active);
    const history = currentTab?.view?.webContents.navigationHistory;
    state.win.webContents.send('dex-private:state', {
      appearance: state.appearance,
      tabs: [...state.tabs.values()].map(tab => ({ id: tab.id, title: tab.title, url: tab.url })),
      active: state.active, loading: Boolean(currentTab?.loading), error: state.notice,
      canBack: Boolean(history?.canGoBack()), canForward: Boolean(history?.canGoForward()),
    });
  }
  function notice(state, message) { state.notice = message; emit(state); }
  function layout(state) {
    if (state.win.isDestroyed()) return;
    const view = state.tabs.get(state.active)?.view || null;
    if (state.attached !== view) {
      if (state.attached) {
        state.attached.setVisible(false);
        state.win.contentView.removeChildView(state.attached);
      }
      state.attached = view;
      if (view) state.win.contentView.addChildView(view);
    }
    if (view) {
      view.setVisible(true);
      const { width, height } = state.win.getContentBounds();
      view.setBounds({ x: 0, y: toolbarHeight, width, height: Math.max(0, height - toolbarHeight) });
    }
  }
  function focusAddress(state) {
    if (!state.win.isDestroyed()) {
      state.win.webContents.focus();
      state.win.webContents.send('dex-private:focus');
    }
  }
  function select(state, id) {
    if (!state.tabs.has(id)) return false;
    state.active = id;
    state.notice = '';
    layout(state);
    emit(state);
    return true;
  }
  function newTab(state, url) {
    if (state.tabs.size >= 30) {
      notice(state, 'This window can hold up to 30 private tabs.');
      return false;
    }
    const tab = { id: String(++state.seq), title: 'Private tab', url: '', view: null, loading: false };
    state.tabs.set(tab.id, tab);
    select(state, tab.id);
    if (url) go(state, tab, url);
    else focusAddress(state);
    return true;
  }
  function closeTab(state, id) {
    const tab = state.tabs.get(id);
    if (!tab) return false;
    const ids = [...state.tabs.keys()];
    state.tabs.delete(id);
    if (state.active === id) {
      const index = ids.indexOf(id);
      state.active = ids[index + 1] || ids[index - 1] || null;
    }
    layout(state);
    if (tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.close();
    if (!state.active) state.win.close();
    else emit(state);
    return true;
  }
  function go(state, tab, raw) {
    const url = resolvePrivateAddress(raw, state.appearance.searchEngine);
    if (!url) {
      notice(state, 'Use an HTTP or HTTPS address, or enter search terms.');
      return false;
    }
    state.notice = '';
    tab.url = url;
    tab.title = 'Private tab';
    if (!tab.view) tab.view = buildPage(state, tab);
    layout(state);
    tab.view.webContents.loadURL(url).catch(() => {});
    if (state.active === tab.id) tab.view.webContents.focus();
    emit(state);
    return true;
  }
  function command(state, action, value) {
    const tab = state.tabs.get(state.active);
    const contents = tab?.view?.webContents;
    const history = contents?.navigationHistory;
    switch (action) {
      case 'new-window': open(); return true;
      case 'close-window': state.win.close(); return true;
      case 'new-tab': return newTab(state);
      case 'select-tab': return select(state, value);
      case 'close-tab': return closeTab(state, value ?? state.active);
      case 'goto': return tab ? go(state, tab, value) : false;
      case 'address': focusAddress(state); return true;
      case 'back': if (history?.canGoBack()) history.goBack(); return true;
      case 'forward': if (history?.canGoForward()) history.goForward(); return true;
      case 'reload': if (contents) contents.reload(); return true;
      case 'stop': if (contents) contents.stop(); return true;
      case 'next':
      case 'previous': {
        const ids = [...state.tabs.keys()], index = ids.indexOf(state.active);
        return select(state, ids[(index + ids.length + (action === 'next' ? 1 : -1)) % ids.length]);
      }
      default: return false;
    }
  }
  function keyboard(state, contents) {
    contents.on('before-input-event', (e, input) => {
      const mod = process.platform === 'darwin' ? input.meta : input.control;
      if (!mod || input.alt || input.type !== 'keyDown' || input.isAutoRepeat) return;
      const key = input.key.toLowerCase();
      const action = key === 'tab' ? (input.shift ? 'previous' : 'next')
        : input.shift ? ({ p: 'new-window' })[key]
          : ({ t: 'new-tab', w: 'close-tab', l: 'address', r: 'reload' })[key];
      if (!action) return;
      e.preventDefault();
      command(state, action);
    });
  }
  function buildPage(state, tab) {
    const view = new WebContentsView({ webPreferences: { ...sharedOptions, session: state.ctx.memory } });
    const contents = view.webContents;
    const updateFrom = url => { if (canNavigatePrivate(url)) tab.url = url; emit(state); };
    const guard = details => {
      if (!canNavigatePrivate(details.url, details.isMainFrame !== false)) {
        details.preventDefault();
        if (details.isMainFrame !== false) notice(state, 'This private window can only open web addresses.');
      }
    };
    // Cover renderer-initiated links, navigation in subframes and redirects.
    // Our own loadURL calls also validate the address before creating a view.
    contents.on('will-frame-navigate', guard);
    contents.on('will-navigate', guard);
    contents.on('will-redirect', guard);
    contents.setWindowOpenHandler(({ url }) => {
      if (canNavigatePrivate(url)) setImmediate(() => { if (!state.win.isDestroyed()) newTab(state, url); });
      else notice(state, 'This private window can only open web addresses.');
      return { action: 'deny' };
    });
    contents.on('did-navigate', (_event, url) => updateFrom(url));
    contents.on('did-navigate-in-page', (_event, url, main) => { if (main) updateFrom(url); });
    contents.on('did-start-loading', () => { tab.loading = true; emit(state); });
    contents.on('did-stop-loading', () => { tab.loading = false; emit(state); });
    contents.on('page-title-updated', (_e, title) => { tab.title = String(title).slice(0, 180) || 'Private tab'; emit(state); });
    contents.on('did-fail-load', (_e, code, _message, _url, main) => {
      if (main && code !== -3 && state.active === tab.id) notice(state, 'This page could not be opened.');
    });
    keyboard(state, contents);
    return view;
  }

  function open() {
    const ctx = context();
    const appearance = readAppearance();
    const win = new BrowserWindow({
      title: 'Dexerion — Private Window', width: 1120, height: 790, minWidth: 500, minHeight: 400,
      show: false, autoHideMenuBar: true,
      icon: path.join(__dirname, '../../assets/logo.png'),
      backgroundColor: appearance.theme === 'light' ? '#f9f9f9' : '#171717',
      webPreferences: { ...sharedOptions, session: ctx.memory, preload: path.join(__dirname, '../renderer/private-preload.js') },
    });
    win.removeMenu();
    const state = { win, ctx, appearance, active: null, tabs: new Map(), seq: 0, attached: null, notice: '' };
    const chrome = win.webContents;
    windows.set(chrome, state); ctx.size++;
    chrome.on('will-navigate', e => e.preventDefault());
    chrome.on('will-frame-navigate', e => e.preventDefault());
    chrome.setWindowOpenHandler(() => ({ action: 'deny' }));
    keyboard(state, chrome);
    win.on('resize', () => layout(state));
    win.on('page-title-updated', e => e.preventDefault());
    win.on('closed', () => {
      for (const { view } of state.tabs.values()) {
        if (view && !view.webContents.isDestroyed()) view.webContents.close();
      }
      state.tabs.clear();
      state.attached = null;
      windows.delete(chrome); ctx.size--; clearContext(ctx);
    });
    chrome.once('did-finish-load', () => {
      if (win.isDestroyed()) return;
      win.show();
      newTab(state);
    });
    win.loadFile(shellFile).catch(() => { if (!win.isDestroyed()) win.close(); });
    return win.id;
  }

  ipcMain.handle('dex-private:command', (e, action, value) => {
    const state = windows.get(e.sender);
    const frame = e.senderFrame;
    if (!state || !frame || frame !== e.sender.mainFrame || frame.url !== shellURL) throw new Error('denied');
    return command(state, action, value);
  });
  return { open };
}

module.exports = { createPrivateWindows };
