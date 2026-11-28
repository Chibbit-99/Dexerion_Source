'use strict';

(function expose(root) {
  const defaults = Object.freeze({ railMode: 'auto', railWidth: 220, railHoverDelay: 280, railCloseDelay: 380 });
  function preferences(input = {}, base = defaults) {
    const result = { ...defaults };
    for (const [key, min, max] of [['railWidth', 176, 300], ['railHoverDelay', 0, 900], ['railCloseDelay', 0, 1500]]) {
      const n = input[key];
      result[key] = Number.isFinite(n) ? Math.round(Math.max(min, Math.min(max, n))) : base[key];
    }
    result.railMode = ['auto', 'expanded', 'compact'].includes(input.railMode) ? input.railMode : base.railMode;
    return result;
  }
  function createRailController(onChange, { setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    let prefs = defaults, open = false, pointer = false, focus = false, dragging = false, suppressed = false;
    let timer = null, pending = null;
    function cancel() { if (timer !== null) clearTimer(timer); timer = null; pending = null; }
    function transition(next) {
      cancel();
      if (open === next) return;
      open = next;
      onChange(open);
    }
    function reconcile(immediate = false) {
      if (prefs.railMode !== 'auto') { transition(prefs.railMode === 'expanded'); return; }
      if (suppressed) { transition(false); return; }
      const next = pointer || focus || dragging;
      if (next === open) { cancel(); return; }
      const delay = next ? (focus || dragging ? 0 : prefs.railHoverDelay) : prefs.railCloseDelay;
      if (immediate || !delay) { transition(next); return; }
      if (pending === next) return;
      cancel(); pending = next;
      timer = setTimer(() => transition(next), delay);
    }
    return {
      setPreferences(input) {
        const next = preferences(input);
        if (Object.keys(defaults).every(key => next[key] === prefs[key])) return;
        const changedMode = next.railMode !== prefs.railMode;
        prefs = next; cancel();
        if (changedMode) suppressed = false;
        reconcile(changedMode);
      },
      pointerOver(value) {
        pointer = value;
        if (!value && !focus) suppressed = false;
        reconcile();
      },
      keyboardFocus(value) {
        focus = value;
        if (!value && !pointer) suppressed = false;
        reconcile();
      },
      drag(value) { dragging = value; reconcile(); },
      dismiss() { suppressed = pointer || focus; reconcile(true); },
    };
  }
  function mount(doc, win, reportWidth) {
    const rail = doc.getElementById('tabstrip');
    const pin = doc.getElementById('rail-pin');
    const settingsButton = doc.getElementById('rail-settings-btn');
    const panel = doc.getElementById('rail-settings');
    const status = doc.getElementById('rail-settings-status');
    const controls = [...panel.querySelectorAll('[data-rail-pref]')];
    const storageKey = 'dexerion.tabSidebar.v1';
    let prefs = defaults, lastUnpinned = 'auto', policyOpen = false, toolPopup = false;
    function applyWidth() {
      const expanded = policyOpen || !panel.hidden;
      const open = expanded || toolPopup;
      rail.classList.toggle('rail-open', open);
      rail.classList.toggle('rail-collapsed', !open);
      reportWidth();
      rail.dispatchEvent(new win.CustomEvent('dexerion:rail-layout', { detail: { expanded } }));
    }
    const policy = createRailController(open => { policyOpen = open; applyWidth(); });
    function show(next) {
      prefs = next;
      if (next.railMode !== 'expanded') lastUnpinned = next.railMode;
      rail.style.setProperty('--tab-rail-width', next.railWidth + 'px');
      const pinned = next.railMode === 'expanded';
      const pinLabel = pinned ? 'Unpin tab sidebar' : 'Keep tab sidebar expanded';
      pin.setAttribute('aria-pressed', String(pinned));
      pin.setAttribute('aria-label', pinLabel);
      pin.title = pinLabel;
      for (const control of controls) {
        const key = control.dataset.railPref;
        if (control.type === 'checkbox') control.checked = next[key];
        else control.value = next[key];
        if (key === 'railHoverDelay' || key === 'railCloseDelay') control.disabled = next.railMode !== 'auto';
      }
      policy.setPreferences(next);
      applyWidth();
    }
    function read() {
      try {
        const value = JSON.parse(win.localStorage.getItem(storageKey) || '{}');
        return preferences(value && typeof value === 'object' ? value : {});
      } catch { return prefs; }
    }
    function save(patch) {
      const next = preferences(patch, read());
      try {
        win.localStorage.setItem(storageKey, JSON.stringify(next));
        status.hidden = true;
      } catch {
        status.textContent = 'These settings could not be saved on this device.';
        status.hidden = false;
      }
      show(next);
    }
    function toggleSettings(open) {
      panel.hidden = !open;
      settingsButton.setAttribute('aria-expanded', String(open));
      applyWidth();
      if (open) controls[0].focus();
      else if (rail.classList.contains('rail-open')) settingsButton.focus();
      else pin.focus();
    }

    show(read());
    win.addEventListener('storage', e => { if (e.key === storageKey || e.key === null) show(read()); });
    rail.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') policy.pointerOver(true); });
    rail.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') policy.pointerOver(false); });
    const reportFocus = () => {
      const active = doc.activeElement;
      policy.keyboardFocus(Boolean(active && rail.contains(active) && active.matches(':focus-visible')));
    };
    rail.addEventListener('focusin', reportFocus);
    rail.addEventListener('focusout', () => queueMicrotask(reportFocus));
    rail.addEventListener('dragstart', () => policy.drag(true));
    doc.addEventListener('dragend', () => policy.drag(false));
    doc.addEventListener('drop', () => policy.drag(false));
    doc.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.key !== 'Escape' || !rail.contains(doc.activeElement)) return;
      if (!panel.hidden) toggleSettings(false);
      else policy.dismiss();
    });
    win.addEventListener('blur', () => { policy.pointerOver(false); policy.keyboardFocus(false); policy.drag(false); });
    pin.addEventListener('click', () => save({ railMode: prefs.railMode === 'expanded' ? lastUnpinned : 'expanded' }));
    settingsButton.addEventListener('click', () => toggleSettings(panel.hidden));
    for (const el of controls) {
      el.addEventListener('change', () => {
        const key = el.dataset.railPref;
        if (el.type === 'number' && (!el.checkValidity() || !Number.isFinite(el.valueAsNumber))) {
          status.textContent = 'Enter a value between ' + el.min + ' and ' + el.max + '.';
          status.hidden = false;
          el.value = prefs[key];
          return;
        }
        const value = el.type === 'number' ? el.valueAsNumber : el.type === 'checkbox' ? el.checked : el.value;
        save({ [key]: value });
      });
    }
    return { isExpanded: () => policyOpen || !panel.hidden, setToolPopup(open) {
      if (toolPopup === open) return;
      toolPopup = open;
      applyWidth();
    } };
  }

  const api = { defaults, preferences, createRailController, mount };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DexTabRail = api;
})(globalThis);
