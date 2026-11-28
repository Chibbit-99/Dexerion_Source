'use strict';

// Native, window-scoped audio controls. Observe only while the tool is visible;
// never run code inside a site or create a background media renderer.
function createNowPlaying(publish, activate) {
  const open = new WeakMap();
  const mutedHere = new WeakMap();

  function contents(tab) {
    if (!tab?.view || tab.sleeping || tab.lazy || tab.failure) return null;
    try {
      const wc = tab.view.webContents;
      return wc.isDestroyed() ? null : wc;
    } catch { return null; }
  }

  function entries(st, rec) {
    return [...rec.watching].flatMap(([id, { wc }]) => {
      const tab = st.tabs.get(id);
      if (wc !== contents(tab) || !/^(https?:\/\/|file:\/\/)/i.test(wc.getURL())) return [];
      const muted = wc.isAudioMuted();
      const audible = wc.isCurrentlyAudible();
      if (!audible && !(muted && mutedHere.get(wc) === wc.getURL())) return [];
      return [{
        id, title: (tab.title || wc.getTitle() || 'Media tab').slice(0, 160),
        muted, active: id === st.active,
      }];
    });
  }

  function refresh(st) {
    const rec = open.get(st);
    if (!rec) return;
    const items = entries(st, rec);
    const next = JSON.stringify(items);
    if (next === rec.last) return;
    rec.last = next;
    publish(st, items);
  }

  function sync(st) {
    const rec = open.get(st);
    if (!rec) return;
    for (const [id, observer] of rec.watching) {
      if (observer.wc !== contents(st.tabs.get(id))) {
        rec.watching.delete(id);
        observer.stop();
      }
    }
    for (const [id, tab] of st.tabs) {
      const wc = contents(tab);
      if (!wc || rec.watching.has(id)) continue;
      // Defer to let the browser's normal title and navigation handlers
      // update tab state before building the optional tool's list.
      const changed = () => queueMicrotask(() => { if (open.get(st) === rec) refresh(st); });
      const destroyed = () => queueMicrotask(() => { if (open.get(st) === rec) sync(st); });
      const listeners = [
        ['audio-state-changed', changed],
        ['page-title-updated', changed],
        ['did-navigate', changed],
        ['destroyed', destroyed],
      ];
      for (const [event, handler] of listeners) wc.on(event, handler);
      rec.watching.set(id, { wc, stop: () => {
        for (const [event, handler] of listeners) wc.removeListener(event, handler);
      } });
    }
    refresh(st);
  }

  function setVisible(st, visible) {
    const prev = open.get(st);
    if (!visible) {
      if (prev) {
        open.delete(st);
        for (const row of prev.watching.values()) row.stop();
      }
      return;
    }
    if (!prev) {
      open.set(st, { watching: new Map(), last: null });
      sync(st);
    }
  }

  function action(st, id, command) {
    const rec = open.get(st);
    if (!rec || typeof id !== 'string') return false;
    const item = entries(st, rec).find(row => row.id === id);
    const wc = rec.watching.get(id)?.wc;
    if (!item || !wc) return false;
    if (command === 'switch') { activate(st, id); return true; }
    if (command !== 'mute' && command !== 'unmute') return false;
    const mute = command === 'mute';
    if (mute === item.muted) return true;
    if (mute) mutedHere.set(wc, wc.getURL());
    else mutedHere.delete(wc);
    wc.setAudioMuted(mute);
    refresh(st);
    return true;
  }

  // Navigation resets mute tracking even if the panel has been closed since
  // its button was used. This does not query or modify the site's media.
  function forgetDocument(wc) { mutedHere.delete(wc); }
  return { setVisible, sync, refresh, action, forgetDocument };
}

module.exports = { createNowPlaying };
