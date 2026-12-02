// Shared listbox and input handling for the address bar and New Tab.
'use strict';
window.DexerionSuggestions = (() => {
  const bridge = window.dexerion;
  const svg = (mark) => '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + mark + '</svg>';
  const icons = {
    '⌕': svg('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>'),
    '◷': svg('<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>'),
    '★': svg('<path d="m12 4 2.5 5 5.5.9-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.9Z"/>'),
  };
  function paint(panel, items, index) {
    const rows = items.map((item, i) => {
      const row = document.createElement('div');
      row.id = panel.id + '-' + i;
      row.className = 'dex-suggestion';
      row.dataset.index = i;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', i === index ? 'true' : 'false');
      const icon = document.createElement('span');
      icon.className = 'dex-suggestion-icon';
      icon.setAttribute('aria-hidden', 'true');
      if (icons[item.icon]) icon.innerHTML = icons[item.icon];
      const text = document.createElement('span');
      text.className = 'dex-suggestion-text';
      const label = document.createElement('span');
      label.className = 'dex-suggestion-label';
      if (item.boldFrom > 0 && item.boldFrom < item.label.length) {
        label.textContent = item.label.slice(0, item.boldFrom);
        const bold = document.createElement('b');
        bold.textContent = item.label.slice(item.boldFrom);
        label.append(bold);
      } else label.textContent = item.label;
      text.append(label);
      if (item.sub) {
        const detail = document.createElement('small');
        detail.textContent = item.sub;
        text.append(detail);
      }
      row.append(icon, text);
      return row;
    });
    panel.replaceChildren(...rows);
    panel.hidden = !rows.length;
    if (panel.scrollHeight > panel.clientHeight) select(panel, index);
  }
  function select(panel, index) {
    const rows = panel.children;
    for (let i = 0; i < rows.length; i++) rows[i].setAttribute('aria-selected', i === index ? 'true' : 'false');
    const row = rows[index];
    if (!row || !panel.clientHeight) return;
    const box = panel.getBoundingClientRect();
    const option = row.getBoundingClientRect();
    // Only scroll the list, never the surrounding page/toolbar.
    if (option.top < box.top) panel.scrollTop -= box.top - option.top;
    else if (option.bottom > box.bottom) panel.scrollTop += option.bottom - box.bottom;
  }
  function invoke(channel, ...args) {
    return bridge.invoke('dex:suggest-' + channel, ...args).catch(() => {});
  }
  function bindRows(panel, pick) {
    // Keep keyboard focus on the search box for in-document suggestions.
    panel.addEventListener('mousedown', (e) => { if (e.button === 0) e.preventDefault(); });
    panel.addEventListener('click', (e) => {
      const row = e.target.closest('.dex-suggestion');
      if (row) pick(Number(row.dataset.index));
    });
  }
  function attach(input, panel, { embedded = false, onPick, onEscape, getTarget, max = 10 } = {}) {
    let token = 0, index = 0, items = [], timer = null, active = false;
    panel.setAttribute('role', 'listbox');
    panel.setAttribute('aria-label', 'Search suggestions');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', panel.id);
    input.setAttribute('aria-expanded', 'false');
    function paintInput() {
      input.setAttribute('aria-expanded', items.length ? 'true' : 'false');
      if (items.length) input.setAttribute('aria-activedescendant', panel.id + '-' + index);
      else input.removeAttribute('aria-activedescendant');
    }
    function reset() {
      clearTimeout(timer);
      token += 1;
      index = 0;
      items = [];
      active = false;
      paint(panel, items, index);
      paintInput();
    }
    function close() {
      if (active) invoke('close', token);
      reset();
    }
    function pick(item) {
      const value = input.value;
      if (!item && !value.trim()) return close();
      const target = getTarget?.();
      close();
      onPick(item, value, target);
    }
    function anchor() {
      const r = input.getBoundingClientRect();
      return { x: r.left, y: r.bottom + 5, width: r.width };
    }
    function updateAnchor() {
      if (active && !embedded) invoke('anchor', token, anchor());
    }
    function receive(packet) {
      if (!packet || packet.token !== token || !active) return;
      // Enrichment only appends within a request. A queued packet can carry
      // the index from before an Arrow key reached main. Only initialize here;
      // explicit native overlay commands still arrive on their own channel.
      const selected = items.length ? index : packet.index;
      items = packet.items;
      index = Math.min(selected, Math.max(0, items.length - 1));
      paint(panel, items, index);
      paintInput();
    }
    bridge.on('dex:suggest-data', receive);
    bridge.on('dex:suggest-closed', (oldToken) => { if (oldToken === token) reset(); });
    if (embedded) bindRows(panel, (i) => { if (items[i]) pick(items[i]); });
    else {
      bridge.on('dex:suggest-activate', (packet) => {
        if (packet.token === token && active) pick(packet.item);
      });
      bridge.on('dex:suggest-selection', ({ token: selectedToken, index: i }) => {
        if (selectedToken !== token || !active) return;
        index = i;
        select(panel, index);
        paintInput();
      });
      const observer = new ResizeObserver(updateAnchor);
      observer.observe(input);
      observer.observe(document.body);
    }
    function queue(e) {
      const delay = active ? 0 : (embedded ? 180 : 120);
      close();
      if (!input.value.trim() || e.isComposing) return;
      const requestToken = token;
      timer = setTimeout(async () => {
        if (requestToken !== token || input !== document.activeElement) return;
        active = true;
        const ok = await invoke('show', input.value, { token, max, anchor: embedded ? undefined : anchor() });
        if (!ok && requestToken === token) reset();
      }, delay);
    }
    input.addEventListener('input', queue);
    input.addEventListener('compositionend', queue);
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!items.length) return;
        e.preventDefault();
        index = (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        select(panel, index);
        paintInput();
        invoke('select', token, index);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        pick(items[index]);
      } else if (e.key === 'Escape') {
        close();
        onEscape?.();
      }
    });
    input.addEventListener('blur', (e) => {
      // A native click on the in-window overlay may blur the shell renderer
      // without a related DOM target. Main handles clicks into other views;
      // don't destroy the surface that the pointer is trying to select.
      if (embedded || e.relatedTarget || !active) close();
    });
    document.addEventListener('pointerdown', (e) => {
      if (e.target !== input && !panel.contains(e.target)) close();
    }, true);
    return { close, updateAnchor };
  }
  return { attach, paint, select, bindRows, invoke };
})();
