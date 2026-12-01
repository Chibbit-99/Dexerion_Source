// Dexerion shell UI: tabstrip, omnibox, nav, bookmarks bar, ext toolbar, menu.
let S = null; // latest dex:state
let addressSuggestions;
let pendingStoreUrl = null;
const $ = (s) => document.querySelector(s);
const omni = $('#omnibox');

// Focus isn't the same as editing: a native tab view can take focus while the
// shell still reports the input as its active element. Only an unsubmitted
// draft for the current tab should take precedence over the committed URL.
let editedOmniboxTab = null;
function renderOmnibox(tab) {
  if (editedOmniboxTab !== null && editedOmniboxTab === tab?.id) return;
  if (editedOmniboxTab !== null) {
    // Discard the old tab's draft (and its suggestions) on a keyboard switch.
    editedOmniboxTab = null;
    omni.blur();
  }
  const value = displayUrl(tab?.url);
  // Assigning even the same value risks disturbing a selection or caret.
  if (omni.value !== value) omni.value = value;
}
function restoreOmnibox() {
  editedOmniboxTab = null;
  renderOmnibox(S?.tabs?.find(tab => tab.id === S.active));
}
function releaseOmnibox() {
  omni.blur();
  restoreOmnibox();
}
function navigateOmnibox(item, value = omni.value, tabId = S?.active) {
  if (tabId === S?.active) releaseOmnibox();
  const input = item ? (item.kind === 'goto' && item.url ? item.url : item.phrase || item.label) : value;
  const source = item?.kind === 'keyword' ? { source: 'keyword', revision: item.revision }
    : !item && typeof input === 'string' && /^\s*![A-Za-z][A-Za-z0-9-]{0,23}(?: |$)/.test(input) ? { source: 'typed' } : null;
  if (!source) return window.dexerion.invoke('dex:navigate', tabId, input, { source: 'omnibox' });
  return window.dexerion.invoke('dex:navigate', tabId, input, source).then(result => {
    if (result?.error) commandStatus(result.error);
  });
}
omni.addEventListener('input', () => { editedOmniboxTab = S?.active ?? null; });
omni.addEventListener('blur', restoreOmnibox);
omni.addEventListener('pointerdown', e => {
  if (!e.isPrimary || e.button !== 0 || document.activeElement === omni) return;
  // On first entry, prevent Chromium's pointer gesture from dropping the
  // selection at the clicked character. Later clicks use normal text editing.
  e.preventDefault();
  omni.focus();
  omni.select();
});
window.dexerion.on('dex:omnibox-release', tabId => {
  if (tabId === S?.active) releaseOmnibox();
});

// ---------- chrome themes ----------
// The chosen theme (Settings > Theme) arrives with the shell state and swaps
// src/renderer/skins/<name>.css in live, so picking one never reopens a window.
// 'dexerion' means no skin file at all: the shipped look is shell.css alone.
// `?skin=<name>` (used by the design-preview windows) overrides the state,
// pins the colour mode and adds a badge naming the file.
const SKIN_LABELS = { dexerion: 'Dexerion', machined: 'Machined', vellum: 'Vellum', halo: 'Halo', riso: 'Riso' };
const SKIN_QUERY = new URLSearchParams(location.search);
const SKIN = /^[a-z0-9-]+$/.test(SKIN_QUERY.get('skin') || '') ? SKIN_QUERY.get('skin') : '';
const SKIN_MODE = /^(light|dark)$/.test(SKIN_QUERY.get('mode') || '') ? SKIN_QUERY.get('mode') : '';
let activeSkin = null;
function applySkin(name) {
  const want = /^[a-z0-9-]+$/.test(name || '') && name !== 'dexerion' ? name : '';
  if (want === activeSkin) return;
  activeSkin = want;
  const link = document.getElementById('dex-skin');
  if (!want) {
    if (link) link.remove();
    delete document.documentElement.dataset.skin;
    return;
  }
  document.documentElement.dataset.skin = want;
  if (link) link.href = 'skins/' + want + '.css';
  else {
    const l = document.createElement('link');
    l.id = 'dex-skin'; l.rel = 'stylesheet'; l.href = 'skins/' + want + '.css';
    document.head.appendChild(l);
  }
}
if (SKIN) {
  applySkin(SKIN);
  document.title = 'Dexerion — ' + (SKIN_LABELS[SKIN] || SKIN);
  const tag = document.createElement('span');
  tag.id = 'skin-tag';
  tag.textContent = (SKIN_LABELS[SKIN] || SKIN) + ' · skins/' + SKIN + '.css' + (SKIN_MODE ? ' · ' + SKIN_MODE : '');
  $('#toolbar-controls').appendChild(tag);
}

// Icon set. Real vector glyphs instead of unicode symbols — they stay crisp at
// any DPI, inherit currentColor, and keep the toolbar visually even.
const ICONS = {
  reload: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-1.6 6"/><path d="M20 4v7h-7"/></svg>',
  stop: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  lock: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7"/></svg>',
  dex: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.6 21.4 12 12 21.4 2.6 12z"/></svg>',
  globe: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="8.2"/><path d="M3.8 12h16.4M12 3.8c2.1 2.3 3.2 5.1 3.2 8.2S14.1 17.9 12 20.2C9.9 17.9 8.8 15.1 8.8 12S9.9 6.1 12 3.8z"/></svg>',
  star: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m12 4 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 9.7l5.4-.8z"/></svg>',
  starOn: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"><path d="m12 4 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 9.7l5.4-.8z"/></svg>',
  snip: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6.5" r="2.6"/><circle cx="6" cy="17.5" r="2.6"/><path d="M8.2 8.1 20 18M20 6 8.2 15.9"/></svg>',
  rec: '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="6"/></svg>',
  ext: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M10 4.5a2 2 0 1 1 4 0V6h2.5a2 2 0 1 1 0 4H16v3.5a2 2 0 1 1-4 0V13H9.5a2 2 0 1 1 0-4H10z"/></svg>',
  x: '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
function setIcon(el, name) {
  if (!el || el._icon === name) return;
  el._icon = name;
  el.innerHTML = ICONS[name] || '';
}

// Geometry is read-only and comes from Chromium. Windows does not always
// publish the fullscreen geometry change, so also follow the native state.
const windowOverlay = navigator.windowControlsOverlay;
let windowFullscreen = false;
let lastWindowOverlay = '';
function updateWindowOverlay() {
  const rect = !windowFullscreen && windowOverlay?.visible ? windowOverlay.getTitlebarAreaRect() : null;
  const visible = Boolean(rect?.height > 0);
  // Some frames have a tiny resize border even with captions on the right.
  const onLeft = visible && rect.x > 4;
  const state = visible ? `${rect.height}:${onLeft}` : 'hidden';
  if (state === lastWindowOverlay) return; // CSS handles changing safe widths.
  lastWindowOverlay = state;
  document.documentElement.toggleAttribute('data-window-overlay', visible);
  document.documentElement.toggleAttribute('data-window-caption-left', onLeft);
  reportChrome();
}

async function refresh() {
  S = await window.dexerion.invoke('dex:get-state');
  if (S) render(S);
}

window.dexerion.on('dex:state', (s) => { S = s; render(s); });
window.dexerion.on('dex:store-detected', ({ url }) => {
  pendingStoreUrl = url;
  $('#store-banner').hidden = false;
});
window.dexerion.on('dex:menu', (action) => menuAction(action));
window.dexerion.on('dex:history-updated', () => {});
// Video fullscreen: the main process owns the window state; the shell only
// drops/restores its chrome (rail, toolbar/searchbar, bookmark bar, banners,
// AI sidebar) so the tab view covers every pixel while the flag is set.
window.dexerion.on('dex:html-fullscreen', (on) => {
  document.body.classList.toggle('html-fs', Boolean(on));
  if (!on) reportChrome();
});

function render(s) {
  // theme / accent / layout
  document.documentElement.dataset.theme = SKIN_MODE || (s.ui && s.ui.theme) || 'dark';
  // The accent is one signal colour. Without a saved choice it comes from the
  // design token (--dx-accent), never a hardcoded hex copy of it: the token is
  // the single source for the palette.
  const savedAccent = (s.ui && s.ui.accent) || '';
  const tokenAccent = getComputedStyle(document.documentElement).getPropertyValue('--dx-accent').trim();
  document.documentElement.style.setProperty('--accent', savedAccent || tokenAccent || '#35c4ff');
  document.body.classList.add('vertical');
  const activeWorkspace = s.workspaces?.find(w => w.id === s.activeWorkspace);
  $('#workspace-name').textContent = activeWorkspace?.name || 'Main';
  $('#workspace-btn').title = 'Workspaces: ' + (activeWorkspace?.name || 'Main');
  const exitSplit = $('#split-exit');
  exitSplit.hidden = !s.split;
  if (s.split) {
    const side = s.split[0] === s.active ? 'Left' : 'Right';
    $('#split-side').textContent = side + ' pane';
    exitSplit.title = 'Exit split view';
    exitSplit.setAttribute('aria-label', 'Exit split view (' + side.toLowerCase() + ' pane focused)');
  }
  // The design-preview query wins; otherwise follow the saved Theme setting.
  applySkin(SKIN || (s.ui && s.ui.skin) || '');
  // tabs — diffed: rebuilding mid-drag or mid-click eats the gesture, so
  // only touch the DOM when something actually changed.
  const key = s.tabs.map(t => t.id + '|' + (t.title || '') + '|' + (t.url || '') + '|' + (t.loading ? 1 : 0) + '|' + (t.sleeping ? 1 : 0) + '|' + (t.pinned ? 1 : 0) + '|' + (t.favicon || '') + '|' + (t.groupId || '')).join('~') + '@' + s.active + ':' + (s.split?.join(',') || '') + '#' + ((s.groups || []).map(g => g.id + '|' + (g.name || '') + '|' + g.color).join('~'));
  reconcileTabSelection(s);
  if (key !== lastTabKey && !draggingTab) {
    lastTabKey = key;
    buildTabs(s);
  }
  updateTabFailure(s.tabFailure, s.navigationWaiting);
  updateChromeRest(s);
  updateTimer(s);
  updateTasks(s);
  updateInspector(s);
  updateMemBar(s);
}

function updateTabFailure(failure, navigationWaiting) {
  const bar = $('#tab-failure');
  if (!bar) return;
  const waiting = !failure && Boolean(navigationWaiting);
  bar.hidden = !failure && !waiting;
  const label = $('#tab-failure-message');
  label.hidden = !failure;
  $('#tab-stall-message').hidden = !waiting;
  $('#tab-stop-loading').hidden = !waiting;
  $('#tab-retry').hidden = !failure?.canRetry;
  if (!failure) return;
  const message = failure.kind === 'renderer' ? 'This tab stopped unexpectedly.' :
    failure.kind === 'certificate' ? 'Dexerion could not establish a secure connection.' :
    failure.kind === 'no-document' ? 'This address did not open a page.' :
    failure.kind === 'blocked' ? 'A browser setting or extension blocked this page.' :
    'This page could not load.';
  if (label.textContent !== message) label.textContent = message;
}

// Memory notice (Memory Saver): the current tab is over the budget. Allow and
// Close both report back to the main process; the bar hides as soon as the
// state says the notice is gone.
function updateMemBar(s) {
  const bar = document.getElementById('membar');
  if (!bar) return;
  const n = s && s.memNotice;
  if (!n) { if (!bar.hidden) bar.hidden = true; return; }
  const fmt = (mb) => (mb >= 1536 ? (mb / 1024).toFixed(1) + ' GB' : Math.round(mb) + ' MB');
  // Both figures: the tab alone is usually under the cap; the total is why
  // the notice exists. Comparing like-for-like keeps the sentence honest.
  document.getElementById('membar-tx').textContent =
    'This tab is the largest at ' + fmt(n.mb) + ' — Dexerion is using ' + fmt(n.total || n.mb) +
    ', over the ' + fmt(n.capMB) + ' memory budget.';
  bar.hidden = false;
}

// The inspector's header bar. Its rectangle comes from the main process (which
// laid the panel out), so the shell never guesses where the seam is.
function updateInspector(s) {
  const bar = document.getElementById('inspector');
  if (!bar) return;
  const ins = s.ui && s.ui.inspector;
  if (!ins) {
    if (!bar.hidden) bar.hidden = true;
    document.body.classList.remove('ins-right');
    return;
  }
  const h = ins.header || {};
  bar.hidden = false;
  document.body.classList.toggle('ins-right', ins.dock === 'right');
  bar.style.left = (h.x || 0) + 'px';
  bar.style.top = (h.y || 0) + 'px';
  bar.style.width = (h.width || 0) + 'px';
  bar.style.height = (h.height || 30) + 'px';
  const host = document.getElementById('ins-host');
  if (host && host.textContent !== (ins.host || '')) host.textContent = ins.host || '';
  const dock = document.getElementById('ins-dock');
  if (dock) dock.title = ins.dock === 'right' ? 'Dock to the bottom' : 'Dock to the right';
}

let lastTabKey = '', draggingTab = false;
document.addEventListener('dragstart', (e) => { if (e.target.closest && e.target.closest('.tab')) draggingTab = true; });
document.addEventListener('dragend', () => { draggingTab = false; lastTabKey = ''; if (S) render(S); });
document.addEventListener('drop', () => { draggingTab = false; lastTabKey = ''; });

// Tab-group colors (names match the main-process GROUP_COLORS).
const G_COLORS = { grey: '#8b91ab', blue: '#35c4ff', red: '#ff6b6d', yellow: '#ffd75e', green: '#3ddc84', pink: '#ff6b9d', purple: '#8b7bff', cyan: '#4de3ff', orange: '#ffb020' };
const collapsedGroups = new Set();

const bulk = $('#tab-bulk');
const bulkDestination = $('#tab-bulk-destination');
const selectedTabs = new Set();
let selectionAnchor = null, selectionWorkspace = null, bulkBusy = false, lastDestinations = '';

function selectableTabs(s = S) {
  return (s?.tabs || []).filter(t => !t.pinned && !collapsedGroups.has(t.groupId)).map(t => t.id);
}
function paintTabSelection(row) {
  const button = row.querySelector('.tab-select');
  const selected = selectedTabs.has(row.dataset.tabId);
  row.toggleAttribute('data-multi-selected', selected);
  if (selected) button.setAttribute('aria-description', 'Selected for tab actions.');
  else button.removeAttribute('aria-description');
}
function paintBulkControls(s = S) {
  const n = selectedTabs.size;
  bulk.hidden = !n;
  if (!n) return;
  const plural = n === 1 ? ' tab' : ' tabs';
  const announcement = n + plural + ' selected';
  if ($('#tab-bulk-status').textContent !== announcement) $('#tab-bulk-status').textContent = announcement;
  const count = $('#tab-bulk-count');
  if (count.firstElementChild.textContent !== String(n)) count.firstElementChild.textContent = n;
  const workspaces = (s?.workspaces || []).filter(w => w.id !== s.activeWorkspace);
  const signature = JSON.stringify(workspaces);
  if (lastDestinations !== signature) {
    lastDestinations = signature;
    const prompt = new Option('Move to workspace…', '');
    prompt.disabled = true;
    bulkDestination.replaceChildren(prompt, ...workspaces.map(w => new Option(w.name, w.id)));
    bulkDestination.value = '';
  }
  $('#tab-bulk-move').hidden = !workspaces.length;
  $('#tab-bulk-save').disabled = bulkBusy;
  bulkDestination.disabled = bulkBusy;
  const confirmMove = $('#tab-bulk-confirm');
  const destination = workspaces.find(w => w.id === bulkDestination.value);
  confirmMove.hidden = !destination;
  confirmMove.disabled = bulkBusy;
  const countDestination = count.lastElementChild;
  const destinationLabel = destination ? ' → ' + destination.name : '';
  if (countDestination.textContent !== destinationLabel) countDestination.textContent = destinationLabel;
  if (destination) {
    const label = 'Move ' + n + plural + ' to ' + destination.name;
    confirmMove.title = label;
    confirmMove.setAttribute('aria-label', label);
  }
  $('#tab-bulk-clear').disabled = bulkBusy;
}
function paintSelection() {
  for (const row of document.querySelectorAll('#tabs .tab')) paintTabSelection(row);
  paintBulkControls();
}
function reconcileTabSelection(s) {
  if (selectionWorkspace !== s.activeWorkspace) {
    bulkDestination.value = '';
    selectionWorkspace = s.activeWorkspace;
    selectedTabs.clear();
    selectionAnchor = null;
  }
  if (selectedTabs.size || selectionAnchor) {
    const visible = new Set(selectableTabs(s));
    for (const id of selectedTabs) {
      if (!visible.has(id)) { selectedTabs.delete(id); bulkDestination.value = ''; }
    }
    if (!visible.has(selectionAnchor)) selectionAnchor = null;
  }
  paintBulkControls(s);
}
function clearTabSelection(focus = false) {
  const anchor = selectionAnchor;
  if (selectedTabs.size) {
    bulkDestination.value = '';
    selectedTabs.clear();
    paintSelection();
  }
  if (focus) {
    const id = selectableTabs().includes(anchor) ? anchor : S?.active;
    const row = [...document.querySelectorAll('#tabs .tab')].find(el => el.dataset.tabId === id);
    (row?.querySelector('.tab-select') || $('#newtab-btn')).focus();
  }
}
function pickTabForBulk(id, range, additive) {
  if (bulkBusy) return;
  const visible = selectableTabs();
  const target = visible.indexOf(id);
  if (target < 0) return;
  bulkDestination.value = '';
  if (!range) {
    if (selectedTabs.has(id)) selectedTabs.delete(id);
    else selectedTabs.add(id);
    selectionAnchor = id;
  } else {
    const start = visible.includes(selectionAnchor) ? selectionAnchor
      : visible.includes(S?.active) ? S.active : id;
    const anchorIndex = visible.indexOf(start);
    if (!additive) selectedTabs.clear();
    for (const selected of visible.slice(Math.min(target, anchorIndex), Math.max(target, anchorIndex) + 1)) {
      selectedTabs.add(selected);
    }
    selectionAnchor = start;
  }
  paintSelection();
}
function tabClick(event, tab) {
  const multi = event.ctrlKey || event.metaKey;
  if (multi || event.shiftKey) {
    event.preventDefault();
    pickTabForBulk(tab.id, event.shiftKey, multi);
    return;
  }
  clearTabSelection();
  selectionAnchor = tab.pinned ? null : tab.id;
  window.dexerion.invoke('dex:activate-tab', tab.id).catch(() => {});
}
async function runBulk(action, destination) {
  if (bulkBusy || !selectedTabs.size) return;
  const workspace = selectionWorkspace;
  bulkBusy = true;
  paintBulkControls();
  try {
    const result = await window.dexerion.invoke('dex:tabs-bulk', action, workspace, [...selectedTabs], destination);
    if (result?.ok && workspace === selectionWorkspace) {
      if (action === 'move') await refresh();
      if (workspace === selectionWorkspace) clearTabSelection(true);
    }
    commandStatus(result?.message || result?.error || 'Could not update the selected tabs.');
  } catch {
    commandStatus('Could not update the selected tabs.');
  } finally {
    bulkBusy = false;
    bulkDestination.value = '';
    paintBulkControls();
  }
}
$('#tab-bulk-save').onclick = () => runBulk('bookmark');
bulkDestination.onchange = () => paintBulkControls();
$('#tab-bulk-confirm').onclick = () => { if (bulkDestination.value) runBulk('move', bulkDestination.value); };
$('#tab-bulk-clear').onclick = () => clearTabSelection(true);
$('#tabstrip').addEventListener('keydown', e => {
  if (e.key === 'Escape' && selectedTabs.size && !bulkBusy) {
    e.preventDefault();
    e.stopPropagation();
    clearTabSelection(true);
  }
});

const tabsEl = $('#tabs');
function buildTabs(s) {
  // The + button lives inside the scroll region, directly under the last tab,
  // so hold it aside across the wipe and re-park it at the end.
  const plus = $('#newtab-btn');
  const focused = document.activeElement;
  const focusRow = focused?.closest('.tab');
  const focusPart = focused?.dataset.tabPart;
  tabsEl.innerHTML = '';
  // Keep the rename/color editor open across re-renders unless its group died.
  if (geditFor && !(s.groups || []).some(g => g.id === geditFor)) closeGroupEditor();
  const groups = new Map((s.groups || []).map(g => [g.id, g]));
  for (const id of collapsedGroups) if (!groups.has(id)) collapsedGroups.delete(id);
  let lastG = null;
  s.tabs.forEach((t, i) => {
    const g = t.groupId ? groups.get(t.groupId) : null;
    if (g && g.id !== lastG) tabsEl.appendChild(groupChip(g, s));
    lastG = g ? g.id : null;
    if (g && collapsedGroups.has(g.id)) return;
    tabsEl.appendChild(tabEl(t, i, s, g));
  });
  if (plus) tabsEl.appendChild(plus);
  if (focusRow && focusPart) {
    const row = [...tabsEl.querySelectorAll('.tab')].find(el => el.dataset.tabId === focusRow.dataset.tabId);
    (row?.querySelector('[data-tab-part="' + focusPart + '"]') || row?.querySelector('.tab-select')
      || tabsEl.querySelector('.tab.active .tab-select') || plus)?.focus({ preventScroll: true });
  }
  if (geditFor) positionGroupEditor();
}

function groupChip(g, s) {
  const count = s.tabs.filter(t => t.groupId === g.id).length;
  const collapsed = collapsedGroups.has(g.id);
  const d = document.createElement('div');
  d.dataset.groupId = g.id;
  d.className = 'gchip' + (collapsed ? ' collapsed' : '');
  d.style.setProperty('--gc', G_COLORS[g.color] || G_COLORS.grey);
  d.title = (g.name || 'Tab group') + ` (${count} tab${count === 1 ? '' : 's'}) — click to ${collapsed ? 'expand' : 'collapse'}, right-click for group options`;
  d.setAttribute('role', 'button');
  d.setAttribute('aria-expanded', String(!collapsed));
  d.tabIndex = 0;
  const state = document.createElement('span'); state.className = 'gstate'; state.textContent = collapsed ? '▸' : '▾';
  const dot = document.createElement('span'); dot.className = 'gdot';
  const nm = document.createElement('span'); nm.className = 'gnm'; nm.textContent = g.name || 'Group';
  const n = document.createElement('span'); n.className = 'gct'; n.textContent = count;
  d.append(state, dot, nm, n);
  const toggle = (e) => {
    e.preventDefault(); e.stopPropagation(); closeGroupEditor();
    if (collapsedGroups.has(g.id)) collapsedGroups.delete(g.id); else collapsedGroups.add(g.id);
    lastTabKey = '';
    if (S) render(S);
  };
  d.onclick = toggle;
  d.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') toggle(e);
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault(); e.stopPropagation(); openGroupEditor(g);
    }
  };
  const groupOptions = e => {
    e.preventDefault(); e.stopPropagation();
    if (geditFor !== g.id) openGroupEditor(g);
  };
  d.oncontextmenu = groupOptions;
  d.onpointerup = e => { if (e.button === 2) groupOptions(e); };
  d.ondragover = (e) => {
    if (!e.dataTransfer.types.includes('text/tab') || e.dataTransfer.types.includes('text/tab-pin')) return;
    e.preventDefault(); d.classList.add('drop');
  };
  d.ondragleave = () => d.classList.remove('drop');
  d.ondrop = (e) => {
    e.preventDefault(); d.classList.remove('drop');
    const id = e.dataTransfer.getData('text/tab');
    if (id) window.dexerion.invoke('dex:group-add', id, g.id);
  };
  return d;
}

function tabEl(t, i, s, g) {
    const d = document.createElement('div');
    d.className = 'tab' + (t.id === s.active ? ' active' : '') + (t.loading ? ' loading' : '') + (g ? ' grouped' : '') + (t.sleeping ? ' sleeping' : '') + (t.pinned ? ' pinned' : '');
    d.dataset.tabId = t.id;
    if (g) d.style.setProperty('--gc', G_COLORS[g.color] || G_COLORS.grey);
    d.draggable = true;
    const fav = document.createElement('span');
    fav.className = 'fav';
    // Chrome shows the known favicon during loads — the spinner is only a
    // stand-in until we actually have an icon.
    if (t.favicon) {
      const img = document.createElement('img');
      img.className = 'favimg'; img.src = t.favicon; img.draggable = false;
      img.onerror = () => { fav.innerHTML = ''; fav.appendChild(t.loading ? ringEl() : letterAvatar(t.url)); };
      fav.appendChild(img);
    } else if (t.loading) {
      fav.appendChild(ringEl());
    } else {
      fav.appendChild(letterAvatar(t.url));
    }
    const title = document.createElement('span');
    title.className = 't'; title.textContent = t.title || t.url || 'New Tab';
    const select = document.createElement('button');
    select.type = 'button'; select.className = 'tab-select'; select.dataset.tabPart = 'select';
    const pane = s.split?.indexOf(t.id);
    const side = pane === 0 ? 'left' : pane === 1 ? 'right' : '';
    if (side) d.dataset.splitSide = side;
    select.setAttribute('aria-label', title.textContent + (t.pinned ? ' (pinned)' : '') + (side ? ' (' + side + ' pane)' : ''));
    if (t.id === s.active) select.setAttribute('aria-current', 'page');
    select.append(fav, title);
    if (!t.pinned) select.setAttribute('aria-keyshortcuts', 'Control+Space Shift+Space');
    select.onclick = event => tabClick(event, t);
    const pin = document.createElement('button');
    pin.type = 'button'; pin.className = 'tab-pin-btn'; pin.dataset.tabPart = 'pin';
    pin.title = t.pinned ? 'Unpin tab' : 'Pin tab';
    pin.setAttribute('aria-label', pin.title);
    pin.innerHTML = '<svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M9 4h6l-1 6 4 4v2H6v-2l4-4-1-6zm3 12v5"/></svg>';
    pin.onclick = () => window.dexerion.invoke('dex:tab-pin', t.id, !t.pinned);
    const bar = document.createElement('span');
    bar.className = 'loadbar';
    d.append(select, pin);
    paintTabSelection(d);
    if (!t.pinned) {
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'x'; x.dataset.tabPart = 'close'; x.title = 'Close tab';
      x.setAttribute('aria-label', 'Close ' + title.textContent);
      x.innerHTML = ICONS.x;
      x.onclick = () => window.dexerion.invoke('dex:close-tab', t.id);
      d.appendChild(x);
    }
    d.appendChild(bar);
    if (t.sleeping) {
      const zzz = document.createElement('span');
      zzz.className = 'zzz';
      zzz.title = 'Sleeping — click to wake';
      zzz.textContent = 'zzz';
      d.appendChild(zzz);
    }
    d.title = t.url || '';
    d.onclick = e => { if (!e.target.closest('button')) tabClick(e, t); };
    d.ondblclick = e => {
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.target.closest('.x, .tab-pin-btn')) {
        window.dexerion.invoke('dex:duplicate-tab', t.id).catch(() => {});
      }
    };
    d.oncontextmenu = (e) => {
      e.preventDefault();
      window.dexerion.invoke('dex:tab-menu', t.id).catch(() => {});
    };
    select.onkeydown = (e) => {
      const multi = e.ctrlKey || e.metaKey;
      if (e.key === ' ' && (multi || e.shiftKey) && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) pickTabForBulk(t.id, e.shiftKey, multi);
        return;
      }
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        e.preventDefault();
        window.dexerion.invoke('dex:tab-menu', t.id).catch(() => {});
      }
    };
    d.ondragstart = (e) => { clearTabSelection(); e.dataTransfer.setData('text/tab', t.id); if (t.pinned) e.dataTransfer.setData('text/tab-pin', '1'); d.classList.add('dragging'); };
    d.ondragend = () => { d.classList.remove('dragging'); clearDropMarks(); };
    // Drop zones: the centre of a tab joins its group; the leading/trailing edge
    // reorders — left/right horizontally, up/down in the vertical rail. The
    // drop-before / drop-after classes paint the insertion indicator.
    d.ondragover = (e) => {
      if (!e.dataTransfer.types.includes('text/tab')) return;
      e.preventDefault();
      const r = d.getBoundingClientRect();
      const vertical = document.body.classList.contains('vertical');
      const pinned = e.dataTransfer.types.includes('text/tab-pin');
      const tileAxis = vertical && t.pinned && pinned && !SKIN &&
        $('#tabstrip').classList.contains('rail-open');
      const useBlockAxis = vertical && !tileAxis;
      const pos = useBlockAxis ? e.clientY - r.top
        : (tileAxis && document.dir === 'rtl' ? r.right - e.clientX : e.clientX - r.left);
      const size = useBlockAxis ? r.height : r.width;
      const edge = t.pinned || pinned ? (pos < size / 2 ? -1 : 1)
        : (pos < size * 0.25 ? -1 : (size - pos < size * 0.25 ? 1 : 0));
      d.classList.toggle('drop-group', edge === 0);
      d.classList.toggle('drop-before', edge === -1);
      d.classList.toggle('drop-after', edge === 1);
      d._edge = edge;
    };
    d.ondragleave = () => d.classList.remove('drop-group', 'drop-before', 'drop-after');
    d.ondrop = (e) => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/tab');
      d.classList.remove('drop-group', 'drop-before', 'drop-after');
      if (!id || id === t.id) return;
      const edge = d._edge || 0;
      const where = edge === 0 ? 'center' : (edge === -1 ? 'before' : 'after');
      // The main process owns the move: it keeps each group one contiguous run,
      // reorders inside a group, and ungroups a tab dragged out of its run.
      window.dexerion.invoke('dex:tab-drop', id, t.id, where);
    };
    return d;
}

function clearDropMarks() {
  document.querySelectorAll('#tabs .drop-group,#tabs .drop-before,#tabs .drop-after,#tabs .drop-left,#tabs .drop-right,#tabs .gchip.drop')
    .forEach(el => el.classList.remove('drop-group', 'drop-before', 'drop-after', 'drop-left', 'drop-right', 'drop'));
  tabsEl.classList.remove('drop-end');
}

// Group rename / recolor editor (floating panel anchored to the chip).
let geditFor = null, geditSave = null, tabRailController = null;
function groupEditorAnchor(id) {
  return [...tabsEl.querySelectorAll('.gchip')].find(chip => chip.dataset.groupId === id);
}
function positionGroupEditor() {
  const panel = $('#gedit'), rail = $('#tabstrip'), chip = groupEditorAnchor(geditFor);
  if (!panel || !chip) return;
  const row = chip.getBoundingClientRect(), list = tabsEl.getBoundingClientRect();
  const edge = 8, height = panel.offsetHeight, max = Math.max(edge, rail.clientHeight - height - edge);
  const top = rail.getBoundingClientRect().top;
  const below = Math.min(list.bottom, Math.max(list.top, row.bottom)) - top + edge;
  const above = row.top - top - height - edge;
  panel.style.top = Math.max(edge, Math.min(max, below <= max ? below : above)) + 'px';
}
function openGroupEditor(g) {
  closeGroupEditor();
  if (!tabRailController) return;
  geditFor = g.id;
  const p = document.createElement('div');
  p.id = 'gedit';
  p.style.setProperty('--gc', G_COLORS[g.color] || G_COLORS.grey);
  p.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  const nm = document.createElement('input');
  nm.value = g.name || ''; nm.placeholder = 'Group name'; nm.maxLength = 40;
  const namePatch = () => {
    const v = nm.value.trim();
    return v !== (g.name || '') ? { name: v } : {};
  };
  const saveName = () => {
    const patch = namePatch();
    return Object.keys(patch).length ? window.dexerion.invoke('dex:group-set', g.id, patch) : Promise.resolve(true);
  };
  geditSave = saveName;
  const commit = (restore = false) => { saveName().catch(() => {}); closeGroupEditor(restore); };
  nm.setAttribute('aria-label', 'Group name');
  p.setAttribute('role', 'group');
  p.setAttribute('aria-label', 'Tab group options');
  p.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    if (e.key === 'Escape' || (e.target === nm && e.key === 'Enter')) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') closeGroupEditor(true);
      else commit(true);
    }
  });
  p.addEventListener('focusout', (e) => {
    if (geditFor === g.id && e.relatedTarget && !p.contains(e.relatedTarget)) commit();
  });
  const sw = document.createElement('div'); sw.className = 'gsw';
  for (const name of Object.keys(G_COLORS)) {
    const b = document.createElement('button');
    b.className = 'gswb' + (name === g.color ? ' on' : '');
    b.type = 'button'; b.style.background = G_COLORS[name]; b.title = name;
    b.setAttribute('aria-label', name);
    b.setAttribute('aria-pressed', String(name === g.color));
    b.onclick = async () => {
      const patch = namePatch(); patch.color = name;
      await window.dexerion.invoke('dex:group-set', g.id, patch);
      closeGroupEditor();
    };
    sw.appendChild(b);
  }
  const row = document.createElement('div'); row.className = 'grow';
  const un = document.createElement('button'); un.textContent = 'Ungroup';
  un.onclick = async () => {
    await saveName();
    const members = ((S && S.tabs) || []).filter(t => t.groupId === g.id);
    for (const m of members) await window.dexerion.invoke('dex:tab-ungroup', m.id).catch(() => {});
    closeGroupEditor();
  };
  const cl = document.createElement('button'); cl.textContent = 'Close group'; cl.classList.add('danger');
  cl.onclick = async () => {
    await saveName();
    await window.dexerion.invoke('dex:group-close', g.id).catch(() => {});
    closeGroupEditor();
  };
  row.append(un, cl);
  p.append(nm, sw, row);
  const rail = $('#tabstrip');
  rail.appendChild(p);
  tabRailController.setGroupEditor(true);
  positionGroupEditor();
  requestAnimationFrame(() => {
    if (!p.isConnected) return;
    nm.focus({ preventScroll: true });
    nm.select();
  });
  document.addEventListener('pointerdown', geditOutside, true);
  tabsEl.addEventListener('scroll', positionGroupEditor);
  rail.addEventListener('dexerion:rail-layout', positionGroupEditor);
  window.addEventListener('resize', positionGroupEditor);
}
function geditOutside(e) {
  if (!document.getElementById('gedit')) return;
  if (e.target.closest && (e.target.closest('#gedit') || e.target.closest('.gchip'))) return;
  geditSave?.().catch(() => {});
  closeGroupEditor();
}
function closeGroupEditor(restoreFocus = false) {
  const id = geditFor;
  geditFor = null;
  geditSave = null;
  document.removeEventListener('pointerdown', geditOutside, true);
  tabsEl.removeEventListener('scroll', positionGroupEditor);
  $('#tabstrip').removeEventListener('dexerion:rail-layout', positionGroupEditor);
  window.removeEventListener('resize', positionGroupEditor);
  $('#gedit')?.remove();
  if (restoreFocus) groupEditorAnchor(id)?.focus({ preventScroll: true });
  tabRailController?.setGroupEditor(false);
}

let bookmarkBarKey = '';
function renderBookmarkBar(s) {
  const bar = $('#bookmarkbar');
  bar.style.display = s.bookmarksBar ? 'flex' : 'none';
  if (!s.bookmarksBar) return;
  const links = (s.bookmarks?.roots?.bar || []).filter(b => b && !b.tabFolderId);
  const folders = Array.isArray(s.bookmarks?.tabFolders) ? s.bookmarks.tabFolders : [];
  const roots = folders.filter(f => f?.root === 'bar' && f.parentId == null && typeof f.id === 'string');
  // Keep focus and scroll through unrelated tab state updates.
  const key = JSON.stringify([links.map(b => [b.title, b.url]), roots.map(f => [f.name, f.id])]);
  if (key === bookmarkBarKey) return;
  bookmarkBarKey = key;
  bar.replaceChildren();
  for (const b of links) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = b.title || b.url;
    button.title = b.url;
    button.onclick = () => window.dexerion.invoke('dex:navigate', null, b.url);
    bar.appendChild(button);
  }
  for (const folder of roots) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'bookmarkbar-folder';
    button.textContent = folder.name || 'Bookmark folder';
    button.title = button.textContent;
    button.setAttribute('aria-label', button.textContent);
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    const showMenu = async () => {
      if (button.getAttribute('aria-expanded') === 'true') return;
      const rect = button.getBoundingClientRect();
      const visible = bar.getBoundingClientRect();
      const x = Math.max(rect.left, visible.left);
      if (rect.right <= x || x >= visible.right || rect.height === 0) return;
      button.setAttribute('aria-expanded', 'true');
      try {
        await window.dexerion.invoke('dex:bookmark-folder-menu', folder.id, { x, y: visible.bottom });
      } catch {} finally {
        button.setAttribute('aria-expanded', 'false');
      }
    };
    button.onclick = showMenu;
    button.onkeydown = event => {
      if (event.key !== 'ArrowDown' || event.repeat) return;
      event.preventDefault();
      showMenu();
    };
    bar.appendChild(button);
  }
  if (!links.length && !roots.length) {
    const manage = document.createElement('a');
    manage.href = 'dexerion://bookmarks';
    manage.textContent = 'Manage bookmarks';
    manage.onclick = e => { e.preventDefault(); window.dexerion.invoke('dex:new-tab', manage.href, false); };
    bar.appendChild(manage);
  }
}

function updateChromeRest(s) {
  const act = s.tabs.find(t => t.id === s.active);
  // Preview windows name their direction in the title bar, so four of them are
  // tellable apart in the taskbar (the active tab still follows the dot).
  document.title = SKIN
    ? 'Dexerion — ' + (SKIN_LABELS[SKIN] || SKIN) + (act ? ' · ' + act.title : '')
    : (act ? act.title + ' — ' : '') + 'Dexerion';
  renderOmnibox(act);
  // nav buttons
  document.querySelector('[data-nav=back]').disabled = !(act && act.canBack);
  document.querySelector('[data-nav=forward]').disabled = !(act && act.canForward);
  const rl = document.querySelector('[data-nav=reload]');
  const loading = Boolean(act && act.loading);
  if (rl.dataset.mode !== (loading ? 'stop' : 'reload')) {
    setIcon(rl, loading ? 'stop' : 'reload');
    rl.dataset.mode = loading ? 'stop' : 'reload';
    rl.title = loading ? 'Stop (Esc)' : 'Reload (Ctrl+R)';
    rl.setAttribute('aria-label', loading ? 'Stop loading' : 'Reload page');
  }
  // connection state: a closed lock only when the transport really is secure
  const lock = $('#lock');
  const secure = Boolean(act && act.url && act.url.startsWith('https'));
  const isDex = Boolean(act && act.url && act.url.startsWith('dexerion'));
  setIcon(lock, secure ? 'lock' : isDex ? 'dex' : 'globe');
  lock.classList.toggle('secure', secure);
  lock.title = secure ? 'Connection is secure' : isDex ? 'Dexerion internal page' : 'Not a secure connection';
  // account avatar
  const av = $('#account-av');
  const an = (s.account && s.account.name) || 'D';
  const initial = (an.trim()[0] || 'D').toUpperCase();
  if (s.account && s.account.avatar) {
    // show the picture, fall back to the initial if the file is missing
    if (av.dataset.src !== s.account.avatar) {
      av.dataset.src = s.account.avatar;
      av.innerHTML = '';
      const im = document.createElement('img');
      im.src = s.account.avatar; im.alt = ''; im.draggable = false;
      im.onerror = () => {
        av.dataset.src = ''; av.textContent = initial;
        av.style.background = `linear-gradient(150deg, ${(s.account && s.account.color) || '#35c4ff'}, var(--paper-ink))`;
      };
      av.appendChild(im);
    }
  } else if (av.dataset.src) {
    av.dataset.src = ''; av.textContent = initial;
    av.style.background = `linear-gradient(150deg, ${(s.account && s.account.color) || '#35c4ff'}, var(--paper-ink))`;
  } else {
    av.textContent = initial;
  }
  if (!s.account || !s.account.avatar) {
    av.style.background = `linear-gradient(150deg, ${(s.account && s.account.color) || '#35c4ff'}, var(--paper-ink))`;
  }
  $('#account-btn').title = `Signed in as ${an}${s.account && s.account.googleEmail ? ' (' + s.account.googleEmail + ')' : ''} — manage accounts`;
  updateBookmarkStar(act);
  renderBookmarkBar(s);
  // extensions toolbar — real action icons, cached per session
  const eb = $('#extbar'); eb.innerHTML = '';
  window.__extIcons = window.__extIcons || {};
  const liveIds = new Set(s.extensions.map(x => x.id));
  for (const k of Object.keys(window.__extIcons)) if (!liveIds.has(k)) delete window.__extIcons[k];
  for (const x of s.extensions.filter(x => x.enabled)) {
    const btn = document.createElement('button');
    btn.title = `${x.name} ${x.version || ''}${x.loadError ? ' — error: ' + x.loadError : ''}`;
    if (x.loadError) btn.classList.add('exterr');
    btn.onclick = () => window.dexerion.invoke('dex:ext-popup', x.id);
    eb.appendChild(btn);
    const cached = window.__extIcons && window.__extIcons[x.id];
    if (cached) { setExtBtnIcon(btn, cached); }
    else {
      btn._icon = null; setIcon(btn, 'ext');
      window.dexerion.invoke('dex:ext-icon', x.id).then(src => {
        window.__extIcons = window.__extIcons || {};
        window.__extIcons[x.id] = src || 'fallback';
        setExtBtnIcon(btn, window.__extIcons[x.id]);
      }).catch(() => {});
    }
  }
  reportChrome();
}

// Memoised chrome measurements. The calls earlier in the module run from state
// handlers, i.e. after module evaluation, so these are initialised by then.
let lastChromeH = 0;
let lastRailW = 0;
let pomoAC = null, pomoMaster = null, pomoNodes = [], pomoPlaying = '', lofiPlayer = null;
function pomoFmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
// Rail Focus Timer, rendered from dex:state.pomodoro (full) or the cheap
// dex:pomodoro tick. Ambient audio plays only when this window is the
// audible one, so two windows never double up.
function updateTimer(s) {
  const p = s && s.pomodoro;
  const running = Boolean(p && p.running);
  const phase = $('#rt-phase'), time = $('#rt-time'), fill = $('#rt-fill'), toggle = $('#rt-toggle');
  if (!phase || !p) return;
  syncPomoAudio(p, Boolean(s && s.pomoAudio));
  if ($('#rail-timer').hidden) return;
  phase.textContent = (p.phase === 'work' ? 'Work' : p.phase === 'break' ? 'Break' : 'Ready')
    + (!running && p.phase !== 'idle' ? ' · paused' : '');
  phase.classList.toggle('work', p.phase === 'work');
  time.textContent = pomoFmt(p.remainMs);
  const total = (p.phase === 'break' ? p.breakMin : p.workMin) * 60000;
  fill.style.width = total ? Math.min(100, Math.max(0, (1 - p.remainMs / total) * 100)) + '%' : '0%';
  if (toggle) toggle.textContent = running ? '⏸' : '▶';
  // Reflect server state without fighting the user's typing.
  const w = $('#rt-work'), b = $('#rt-break');
  if (w && document.activeElement !== w) w.value = p.workMin;
  if (b && document.activeElement !== b) b.value = p.breakMin;
  const snd = $('#rt-sound');
  if (snd && snd.value !== p.sound) snd.value = p.sound;
  const vol = $('#rt-vol');
  if (vol && document.activeElement !== vol) vol.value = p.volume;
  renderPomoSites(p);
  updateRailMini(p, running);
}
// Collapsed-rail timer: idle shows only the start button; running shows the
// time remaining plus pause / skip / reset / sound stacked vertically. The
// full #rail-timer UI is untouched and shows when the rail is expanded.
function updateRailMini(p, running) {
  const start = $('#rm-start'), run = $('#rm-run');
  if (!start || !run || !p) return;
  const active = p.phase !== 'idle';
  start.hidden = active;
  run.hidden = !active;
  const t = $('#rm-time');
  if (t) t.textContent = pomoFmt(p.remainMs);
  const tg = $('#rm-toggle');
  if (tg) {
    tg.textContent = running ? '⏸' : '▶';
    tg.title = running ? 'Pause' : 'Start / resume';
  }
  const snd = $('#rm-sound');
  if (snd) {
    const off = p.sound === 'off';
    snd.textContent = off ? '🔇' : '♪';
    snd.title = off ? 'Unmute (restore White noise)' : 'Mute sound';
  }
}
function renderPomoSites(p) {
  const box = $('#rt-sites');
  if (!box) return;
  box.replaceChildren();
  const list = (p && p.blocklist) || [];
  if (!list.length) {
    const d = document.createElement('div');
    d.className = 'rt-empty';
    d.textContent = 'Nothing blocked.';
    box.appendChild(d);
    return;
  }
  for (const h of list) {
    const row = document.createElement('div');
    row.className = 'rt-site';
    const tx = document.createElement('span');
    tx.textContent = h;
    tx.title = h;
    const x = document.createElement('button');
    x.type = 'button';
    x.title = 'Unblock';
    x.setAttribute('aria-label', 'Unblock ' + h);
    x.textContent = '×';
    x.onclick = () => window.dexerion.invoke('dex:pomo-block-remove', h).catch(() => {});
    row.append(tx, x);
    box.appendChild(row);
  }
}
function pomoEnsureAudio() {
  if (!pomoAC) {
    pomoAC = new (window.AudioContext || window.webkitAudioContext)();
    pomoMaster = pomoAC.createGain();
    pomoMaster.connect(pomoAC.destination);
  }
  if (pomoAC.state === 'suspended') pomoAC.resume().catch(() => {});
  return pomoAC;
}
function pomoStopSound() {
  for (const n of pomoNodes) { try { n.stop ? n.stop() : n.disconnect(); } catch {} }
  pomoNodes = [];
  if (lofiPlayer) { try { lofiPlayer.stop(); } catch {} lofiPlayer = null; }
  pomoPlaying = '';
}
// Fixed-loop lo-fi pieces (LOFI_SONGS + LofiPlayer from lofi-player.js /
// lofi-songs.js). Same start/stop/volume rules as the noise beds.
function pomoPlayLofi(kind, volume) {
  pomoStopSound();
  lofiPlayer = new LofiPlayer(LOFI_SONGS[kind]);
  lofiPlayer.play();
  if (lofiPlayer.master) lofiPlayer.master.gain.value = Math.pow(volume / 100, 2);
  pomoPlaying = kind + '@' + volume;
}
function pomoNoiseBuffer(brown) {
  const len = 2 * pomoAC.sampleRate;
  const buf = pomoAC.createBuffer(1, len, pomoAC.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
    else d[i] = w * 0.5;
  }
  return buf;
}
function pomoPlaySound(kind, volume) {
  if (typeof LOFI_SONGS !== 'undefined' && LOFI_SONGS && LOFI_SONGS[kind]) {
    pomoPlayLofi(kind, volume);
    return;
  }
  const c = pomoEnsureAudio();
  pomoStopSound();
  pomoMaster.gain.value = Math.pow(volume / 100, 2);
  if (kind === 'pad') {
    [[110, 0], [164.81, 0.4], [220, 0.9]].forEach(([f, dt]) => {
      const o = c.createOscillator(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.value = 0.05;
      lfo.frequency.value = 0.07 + dt * 0.05; lg.gain.value = 0.03;
      lfo.connect(lg); lg.connect(g.gain);
      o.connect(g); g.connect(pomoMaster);
      o.start(c.currentTime + dt); lfo.start(c.currentTime + dt);
      pomoNodes.push(o, lfo);
    });
  } else {
    const src = c.createBufferSource();
    src.buffer = pomoNoiseBuffer(kind === 'brown');
    src.loop = true;
    const f = c.createBiquadFilter();
    if (kind === 'white') { f.type = 'highpass'; f.frequency.value = 400; }
    else if (kind === 'rain') { f.type = 'bandpass'; f.frequency.value = 2500; f.Q.value = 0.4; }
    else { f.type = 'lowpass'; f.frequency.value = 220; }
    const g = c.createGain();
    g.gain.value = kind === 'white' ? 0.5 : 0.9;
    src.connect(f); f.connect(g); g.connect(pomoMaster);
    src.start();
    pomoNodes.push(src);
  }
  pomoPlaying = kind + '@' + volume;
}
function syncPomoAudio(p, audible) {
  if (!p || !p.running || !audible || p.sound === 'off') {
    if (pomoNodes.length || lofiPlayer) pomoStopSound();
    return;
  }
  try {
    const key = p.sound + '@' + p.volume;
    if (key !== pomoPlaying) pomoPlaySound(p.sound, p.volume);
    else if (lofiPlayer && lofiPlayer.master) lofiPlayer.master.gain.value = Math.pow(p.volume / 100, 2);
    else if (pomoMaster) pomoMaster.gain.value = Math.pow(p.volume / 100, 2);
  } catch {}
}

function reportChrome() {
  // Measure the real chrome so tab content never slides underneath it.
  const vertical = document.body.classList.contains('vertical');
  const tb = document.querySelector('#toolbar');
  const bb = document.getElementById('bookmarkbar');
  const sb = document.getElementById('store-banner');
  const lb = document.getElementById('loginbar');
  const lc = document.getElementById('loginchoice');
  const mbar = document.getElementById('membar');
  const failure = document.getElementById('tab-failure');
  const ts = document.getElementById('tabstrip');
  const extra = (!sb.hidden ? sb.offsetHeight + 12 : 0) + (!lb.hidden ? lb.offsetHeight + 12 : 0)
    + (lc && !lc.hidden ? lc.offsetHeight : 0)
    + (!mbar || mbar.hidden ? 0 : mbar.offsetHeight + 12)
    + (!failure || failure.hidden ? 0 : failure.offsetHeight + 12);
  const h = tb.offsetHeight
    + (bb.style.display === 'none' ? 0 : bb.offsetHeight) + extra;
  if (h >= 40 && h <= 600 && h !== lastChromeH) {
    lastChromeH = h;
    document.documentElement.style.setProperty('--chrome-h', h + 'px');
    window.dexerion.invoke('dex:chrome-h', h).catch(() => {});
  }
  // The rail's width too: the page must start exactly where the rail ends, and
  // only the shell knows how wide its own rail came out (a skin may change it).
  const rw = vertical ? Math.round(ts.getBoundingClientRect().width) : 0;
  if (rw >= 40 && rw <= 640 && rw !== lastRailW) {
    lastRailW = rw;
    document.documentElement.style.setProperty('--rail-w', rw + 'px');
    window.dexerion.invoke('dex:rail-w', rw).catch(() => {});
  }
  addressSuggestions?.updateAnchor();
}

function setExtBtnIcon(btn, src) {
  btn._icon = null;
  btn.innerHTML = '';
  if (src && src !== 'fallback') {
    const img = document.createElement('img');
    img.src = src; img.draggable = false;
    img.onerror = () => { btn._icon = null; setIcon(btn, 'ext'); };
    btn.appendChild(img);
  } else {
    setIcon(btn, 'ext');
  }
}

function ringEl() {
  const r = document.createElement('span');
  r.className = 'ring';
  return r;
}

function letterAvatar(url) {
  const s = document.createElement('span');
  s.className = 'lat';
  let host = '', h = 0;
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch {}
  if (!url || url.startsWith('dexerion://')) { s.textContent = '◆'; s.style.setProperty('--h', 200); return s; }
  for (const c of host) h = (h * 31 + c.charCodeAt(0)) % 360;
  s.textContent = (host[0] || '○').toUpperCase();
  s.style.setProperty('--h', h);
  return s;
}

function displayUrl(u) {
  if (!u) return '';
  if (u === 'dexerion://newtab') return '';
  return u;
}

// Consult the current account's mirrored bookmarks synchronously, without
// building a full URL index for each star update or click.
function hasBookmark(url) {
  const roots = S?.bookmarks?.roots;
  if (!roots) return false;
  for (const k of Object.keys(roots)) {
    for (const b of (roots[k] || [])) if (b.url === url) return true;
  }
  return false;
}
function updateBookmarkStar(act) {
  const btn = $('#bookmark-btn');
  const url = act && act.url && /^https?:\/\//i.test(act.url) ? act.url : '';
  if (!url) {
    setIcon(btn, 'star'); btn.classList.remove('bookmarked'); btn.classList.add('disabled');
    btn.title = 'Internal page — not bookmarkable';
    return;
  }
  btn.classList.remove('disabled');
  const marked = hasBookmark(url);
  setIcon(btn, marked ? 'starOn' : 'star');
  btn.classList.toggle('bookmarked', marked);
  btn.title = marked ? 'Remove this bookmark' : 'Bookmark this page';
}

// omnibox
// The desktop pane paints above the active page view, with an accessible
// mirror in the shell so keyboard focus and selected options stay on the input.
function sugNavigate(item, value = omni.value, tabId = S?.active) {
  if (typeof navigateOmnibox === 'function') return navigateOmnibox(item, value, tabId);
  return window.dexerion.invoke('dex:navigate', tabId, item?.url || item?.phrase || item?.label || value);
}
function initializeAddressSuggestions() {
  if (!window.DexerionSuggestions || addressSuggestions) return;
  addressSuggestions = window.DexerionSuggestions.attach(omni, $('#address-suggestions'), {
    onPick: sugNavigate,
    onEscape: () => omni.blur(),
    getTarget: () => S?.active,
  });
}
initializeAddressSuggestions();
if (!addressSuggestions) {
  // A resource can be missed during a renderer reload. Enter must still work
  // while recovering the shared suggestion script.
  const retry = document.createElement('script');
  retry.src = '../../assets/search-suggestions.js';
  retry.onload = initializeAddressSuggestions;
  document.head.appendChild(retry);
  omni.addEventListener('keydown', (e) => {
    if (!addressSuggestions && e.key === 'Enter' && !e.isComposing) sugNavigate();
  });
}

// nav + chrome buttons
$('#tab-retry').onclick = () => window.dexerion.invoke('dex:nav', S?.active, 'reload').catch(() => {});
$('#tab-stop-loading').onclick = () => window.dexerion.invoke('dex:nav', S?.active, 'stop').catch(() => {});
window.addEventListener('resize', () => { if (!$('#tab-failure').hidden) reportChrome(); });
document.querySelectorAll('[data-nav]').forEach(b => b.onclick = () => {
  const mode = b.dataset.mode;
  if (b.dataset.nav === 'reload' && mode === 'stop') return window.dexerion.invoke('dex:nav', S.active, 'stop');
  window.dexerion.invoke('dex:nav', S.active, b.dataset.nav);
});
$('#newtab-btn').onclick = () => window.dexerion.invoke('dex:new-tab', 'dexerion://newtab', false);
// inspector header: the dock glyph toggles the panel between the bottom edge and
// the right edge; both states are laid out by the main process.
$('#ins-dock').onclick = () => {
  const right = document.body.classList.contains('ins-right');
  window.dexerion.invoke('dex:inspector-dock', right ? 'bottom' : 'right').catch(() => {});
};
$('#ins-close').onclick = () => window.dexerion.invoke('dex:inspector-close').catch(() => {});
$('#tabstrip').ondblclick = (e) => { if (e.target.closest('#tabs') && !e.target.closest('.tab') && !e.target.closest('.gchip') && !e.target.closest('#newtab-btn')) window.dexerion.invoke('dex:new-tab', 'dexerion://newtab', false); };
// Dropping on the empty strip (past the last tab, or below the rail in vertical
// mode) parks the tab at the end and takes it out of its group — that is how a
// tab is dragged out of a group. Tabs and chips handle their own drops.
$('#tabstrip').ondragover = (e) => {
  if (e.target.closest('.tab') || e.target.closest('.gchip')) return;
  if (!e.dataTransfer.types.includes('text/tab')) return;
  e.preventDefault();
  tabsEl.classList.add('drop-end');
};
$('#tabstrip').ondragleave = (e) => { if (!e.relatedTarget || !e.relatedTarget.closest('#tabstrip')) tabsEl.classList.remove('drop-end'); };
$('#tabstrip').ondrop = (e) => {
  if (e.target.closest('.tab') || e.target.closest('.gchip')) return;
  e.preventDefault();
  tabsEl.classList.remove('drop-end');
  const id = e.dataTransfer.getData('text/tab');
  if (id) window.dexerion.invoke('dex:tab-drop', id, null, 'end');
};
$('#bookmark-btn').onclick = toggleBookmark;
function toggleBookmark() {
  if (!S) return;
  const act = S.tabs.find(t => t.id === S.active);
  if (!act || !act.url) return;
  // Internal / non-web pages aren't bookmarkable — never silently store them.
  if (!/^https?:\/\//i.test(act.url)) return;
  const url = act.url;
  const btn = $('#bookmark-btn');
  const nowMarked = !(hasBookmark(url) || btn.classList.contains('bookmarked'));
  // Flip the star immediately; persist in the background. Nothing on the click
  // path awaits, so there is no perceptible delay.
  setIcon(btn, nowMarked ? 'starOn' : 'star');
  btn.classList.toggle('bookmarked', nowMarked);
  btn.title = nowMarked ? 'Remove this bookmark' : 'Bookmark this page';
  if (S.bookmarks && S.bookmarks.roots) {
    if (nowMarked) {
      S.bookmarks.roots[S.bookmarksBar ? 'bar' : 'other'].unshift({ id: 'tmp' + Date.now(), title: act.title, url, at: Date.now() });
    } else {
      for (const k of Object.keys(S.bookmarks.roots)) {
        S.bookmarks.roots[k] = (S.bookmarks.roots[k] || []).filter(b => b.url !== url);
      }
    }
  }
  (nowMarked
    // The tab's favicon (page-favicon-updated) travels along so main can
    // inline the site icon onto the bookmark record for the start page grid.
    ? window.dexerion.invoke('dex:bookmark-add', { title: act.title, url, favicon: act.favicon, folder: S.bookmarksBar ? 'bar' : 'other' })
    : window.dexerion.invoke('dex:bookmark-remove', url)
  ).catch(() => {});
}
const menuButton = $('#menu-btn');
window.dexerion.on('dex:options-menu-state', ({ open, restoreFocus }) => {
  menuButton.classList.toggle('open', open);
  menuButton.setAttribute('aria-expanded', String(open));
  if (restoreFocus) menuButton.focus({ preventScroll: true });
});
menuButton.onclick = (event) => {
  const r = menuButton.getBoundingClientRect();
  window.dexerion.invoke('dex:options-menu-toggle', {
    x: r.right, y: r.bottom, keyboard: event.detail === 0,
  }).catch(() => {});
};
// The menu's native view has its own focus. A click on the shell (except its
// toggle button) dismisses it without swallowing the target control's click.
document.addEventListener('pointerdown', (event) => {
  if (menuButton.classList.contains('open') && !menuButton.contains(event.target)) closeMenu();
}, true);
function closeMenu() {
  if (menuButton.classList.contains('open')) window.dexerion.invoke('dex:options-menu-close').catch(() => {});
}

// Snip tool (screenshot: area / full page + window video). The overlay is an
// in-window view over the tab content; the button just opens/focuses it
// (during a recording it brings back the Stop strip).
$('#snip-btn').onclick = () => window.dexerion.invoke('dex:snip-open').catch(() => {});
window.dexerion.on('dex:snip-active', ({ open, recording } = {}) => {
  const b = $('#snip-btn');
  if (!b) return;
  b.classList.toggle('live', Boolean(open));
  b.classList.toggle('rec', Boolean(recording));
  setIcon(b, recording ? 'rec' : 'snip');
  b.title = recording ? 'Recording — click to show Snip controls' : 'Screenshot / record (Ctrl+Shift+S)';
});
$('#ai-btn').onclick = () => window.dexerion.invoke('dex:ai-toggle').catch(() => {});
$('#account-btn').onclick = () => window.dexerion.invoke('dex:navigate', S && S.active, 'dexerion://accounts');
// Rail timer controls → pomodoro IPC. Number/select inputs commit on change
// (and Enter), so half-typed values never reconfigure mid-keystroke.
window.dexerion.on('dex:pomodoro', (p) => {
  if (!S) S = {};
  S.pomodoro = p;
  if (typeof p.audible === 'boolean') S.pomoAudio = p.audible;
  updateTimer(S);
});
$('#rt-toggle').onclick = () => window.dexerion.invoke('dex:pomo-toggle').catch(() => {});
$('#rt-skip').onclick = () => window.dexerion.invoke('dex:pomo-skip').catch(() => {});
$('#rt-reset').onclick = () => window.dexerion.invoke('dex:pomo-reset').catch(() => {});
function pomoCommitTimes() {
  const w = Math.floor(Number($('#rt-work').value));
  const b = Math.floor(Number($('#rt-break').value));
  const patch = {};
  if (Number.isFinite(w)) patch.workMin = w;
  if (Number.isFinite(b)) patch.breakMin = b;
  window.dexerion.invoke('dex:pomo-configure', patch).catch(() => {});
}
$('#rt-work').addEventListener('change', pomoCommitTimes);
$('#rt-break').addEventListener('change', pomoCommitTimes);
$('#rt-sound').addEventListener('change', (e) => window.dexerion.invoke('dex:pomo-configure', { sound: e.target.value }).catch(() => {}));
$('#rt-vol').addEventListener('change', (e) => window.dexerion.invoke('dex:pomo-configure', { volume: Math.floor(Number(e.target.value)) }).catch(() => {}));
function pomoAddSite() {
  const el = $('#rt-site');
  const v = el.value.trim();
  if (!v) return;
  el.value = '';
  window.dexerion.invoke('dex:pomo-block-add', v).catch(() => {});
}
$('#rt-site-add').onclick = pomoAddSite;
$('#rt-site').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pomoAddSite(); } });
// Collapsed-rail timer controls reuse the same pomodoro IPC as the full UI.
$('#rm-start').onclick = () => window.dexerion.invoke('dex:pomo-toggle').catch(() => {});
$('#rm-toggle').onclick = () => window.dexerion.invoke('dex:pomo-toggle').catch(() => {});
$('#rm-skip').onclick = () => window.dexerion.invoke('dex:pomo-skip').catch(() => {});
$('#rm-reset').onclick = () => window.dexerion.invoke('dex:pomo-reset').catch(() => {});
$('#rm-sound').onclick = () => {
  const cur = S && S.pomodoro && S.pomodoro.sound;
  window.dexerion.invoke('dex:pomo-configure', { sound: cur === 'off' ? 'white' : 'off' }).catch(() => {});
};
// Consent belongs to this browser window, tab and one submitted document.
let loginToken = null;
let loginBarRevision = 0;
function hideLoginBar() {
  loginBarRevision++;
  loginToken = null;
  $('#loginbar').hidden = true;
  reportChrome();
}
window.dexerion.on('dex:login-prompt', ({ token, host, username, update }) => {
  loginBarRevision++;
  loginToken = token;
  $('#loginbar-tx').textContent = `${update ? 'Update' : 'Save'} password for ${username || 'this login'} on ${host}?`;
  $('#loginbar-save').textContent = update ? 'Update password' : 'Save password';
  $('#loginbar-save').hidden = false;
  $('#loginbar').hidden = false;
  reportChrome();
});
window.dexerion.on('dex:login-dismiss', token => {
  if (token === loginToken) hideLoginBar();
});
$('#loginbar-save').onclick = async event => {
  const token = loginToken;
  if (!event.isTrusted || !token) return;
  hideLoginBar();
  const revision = loginBarRevision;
  let result;
  try { result = await window.dexerion.invoke('dex:login-save', { token, save: true }); } catch {}
  if (revision !== loginBarRevision || result?.ok || result?.reason === 'expired') return;
  $('#loginbar-tx').textContent = result?.reason === 'vault'
    ? 'Password not saved. Unlock or set up your system keyring and sign in again.'
    : 'Password not saved. Check that your Dexerion profile can be written to.';
  $('#loginbar-save').hidden = true;
  $('#loginbar').hidden = false;
  reportChrome();
};
$('#loginbar-x').onclick = () => {
  const token = loginToken;
  hideLoginBar();
  if (token) window.dexerion.invoke('dex:login-save', { token, save: false }).catch(() => {});
};

const loginChoice = $('#loginchoice');
const loginChoiceUser = $('#loginchoice-user');
const loginChoiceFill = $('#loginchoice-fill');
let loginChoiceToken = null;
function hideLoginChoice() {
  loginChoiceToken = null;
  loginChoice.hidden = true;
  loginChoiceUser.length = 1;
  loginChoiceUser.value = '';
  loginChoiceFill.disabled = true;
  reportChrome();
}
function closeLoginChoice(index) {
  const token = loginChoiceToken;
  hideLoginChoice();
  if (token) window.dexerion.invoke('dex:login-choice-pick', { token, index }).catch(() => {});
}
window.dexerion.on('dex:login-choice', ({ token, host, usernames, keyboard, mode }) => {
  loginChoiceToken = token;
  loginChoiceFill.textContent = mode === 'identifier' ? 'Fill username' : mode === 'password' ? 'Fill password' : 'Fill login';
  $('#loginchoice-label').textContent = 'Saved logins for ' + host;
  loginChoiceUser.length = 1;
  usernames.forEach((name, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = name.replace(/[\p{Bidi_Control}\p{Cc}]/gu, '�') || 'Saved login without a username';
    loginChoiceUser.appendChild(option);
  });
  loginChoiceUser.value = usernames.length === 1 ? '0' : '';
  loginChoiceFill.disabled = !loginChoiceUser.value;
  loginChoice.hidden = false;
  reportChrome();
  if (keyboard) loginChoiceUser.focus();
});
window.dexerion.on('dex:login-choice-dismiss', token => {
  if (token === loginChoiceToken) hideLoginChoice();
});
loginChoiceUser.addEventListener('change', () => { loginChoiceFill.disabled = !loginChoiceUser.value; });
loginChoice.addEventListener('submit', event => {
  event.preventDefault();
  // Programmatic requestSubmit may produce a trusted submit event. Requiring
  // a trusted button click (including keyboard activation) avoids that.
});
loginChoiceFill.addEventListener('click', event => {
  if (event.isTrusted && loginChoiceUser.value) closeLoginChoice(Number(loginChoiceUser.value));
});
$('#loginchoice-x').addEventListener('click', () => closeLoginChoice(null));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && loginChoiceToken) closeLoginChoice(null);
});

const findBox = $('#page-find'), findQuery = $('#page-find-query'), findCount = $('#page-find-count');
let findRequest = null, findTimer, findSeq = 0, findTab, lastFindQuery = '';
const earlyFindResults = new Map();
function paintFind(result) {
  if (result?.finalUpdate) findCount.textContent = result.matches ? result.activeMatchOrdinal + ' / ' + result.matches : 'No matches';
}
window.dexerion.on('dex:find-result', result => {
  if (findBox.hidden || result.tabId !== findTab || !result.finalUpdate) return;
  const key = result.tabId + ':' + result.requestId;
  if (findRequest === key) paintFind(result);
  else {
    earlyFindResults.set(key, result);
    if (earlyFindResults.size > 12) earlyFindResults.delete(earlyFindResults.keys().next().value);
  }
});
async function findPage(direction = 'new') {
  clearTimeout(findTimer);
  const seq = ++findSeq;
  const query = findQuery.value;
  // Enter can beat the input debounce. Start a fresh native search before
  // moving through results, so a changed query never continues the old one.
  if (query !== lastFindQuery) direction = 'new';
  lastFindQuery = query;
  findRequest = null;
  if (direction === 'new') findCount.textContent = '';
  try {
    const req = await window.dexerion.invoke('dex:find-page', query, direction);
    if (seq !== findSeq || !req || findBox.hidden) return;
    findRequest = req.tabId + ':' + req.requestId;
    paintFind(earlyFindResults.get(findRequest));
    earlyFindResults.delete(findRequest);
  } catch (err) { commandStatus(err.message); }
}
function hidePageFind(stop = true) {
  if (findBox.hidden) return;
  clearTimeout(findTimer);
  ++findSeq;
  findBox.hidden = true;
  findRequest = null;
  lastFindQuery = '';
  earlyFindResults.clear();
  if (stop) window.dexerion.invoke('dex:find-page', '').catch(() => {});
}
function openPageFind() {
  findTab = S.active;
  findBox.hidden = false;
  findQuery.focus();
  findQuery.select();
  if (findQuery.value) findPage();
}
findQuery.addEventListener('input', () => {
  clearTimeout(findTimer);
  findTimer = setTimeout(() => findPage(), 120);
});
findBox.addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); hidePageFind(); }
  if (e.key === 'Enter' && e.target === findQuery) { e.preventDefault(); findPage(e.shiftKey ? 'previous' : 'next'); }
});
findBox.addEventListener('submit', e => { e.preventDefault(); findPage('next'); });
$('#page-find-prev').onclick = () => findPage('previous');
$('#page-find-close').onclick = () => hidePageFind();
window.dexerion.on('dex:state', state => {
  if (state?.active !== findTab) hidePageFind(false);
});

$('#split-exit').onclick = () => window.dexerion.invoke('dex:split-exit').catch(() => {});

const workspaceDialog = $('#workspace-dialog');
const workspaceInput = $('#workspace-input');
const workspaceError = $('#workspace-error');
const workspaceForm = $('#workspace-create');
const workspaceEdit = $('#workspace-edit');
const workspaceEditName = $('#workspace-edit-name');
const workspaceRemove = $('#workspace-remove');
let workspaceBusy = false, workspaceMode = 'picker', managedWorkspace;

function workspaceErrorText(message) {
  workspaceError.textContent = message;
  workspaceError.hidden = !message;
}
function showWorkspaceMode(mode) {
  workspaceMode = mode;
  $('#workspace-picker').hidden = mode !== 'picker';
  workspaceEdit.hidden = mode !== 'edit';
  workspaceRemove.hidden = mode !== 'remove';
  workspaceErrorText('');
}
function showWorkspacePicker(focusId = S?.activeWorkspace, manage = false) {
  showWorkspaceMode('picker');
  const list = $('#workspace-list');
  const rows = [];
  let focus;
  for (const w of S?.workspaces || []) {
    const row = document.createElement('div');
    row.className = 'workspace-row';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = w.name;
    if (w.id === S.activeWorkspace) button.setAttribute('aria-current', 'true');
    button.onclick = () => changeWorkspace('dex:workspace-switch', [w.id]);
    row.append(button);
    if (w.id === focusId) focus = button;
    if (w.id !== 'main') {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'workspace-manage';
      edit.setAttribute('aria-label', 'Manage workspace: ' + w.name);
      edit.title = 'Manage workspace';
      edit.textContent = '⋯';
      edit.onclick = () => {
        if (workspaceBusy) return;
        managedWorkspace = w;
        showWorkspaceMode('edit');
        workspaceEditName.value = w.name;
        workspaceEditName.focus();
        workspaceEditName.select();
      };
      row.append(edit);
      if (w.id === focusId && manage) focus = edit;
    }
    rows.push(row);
  }
  list.replaceChildren(...rows);
  (focus || list.querySelector('[aria-current]') || workspaceInput).focus();
}
async function changeWorkspace(action, args, returnToPicker) {
  if (workspaceBusy) return;
  workspaceBusy = true;
  workspaceDialog.setAttribute('aria-busy', 'true');
  workspaceErrorText('');
  try {
    const result = await window.dexerion.invoke(action, ...args);
    if (!result || result.error) return workspaceErrorText(result?.error || 'Workspace is no longer available.');
    if (returnToPicker) {
      await refresh();
      showWorkspacePicker(action === 'dex:workspace-rename' ? args[0] : undefined);
    } else workspaceDialog.close();
  } catch {
    workspaceErrorText('Could not update the workspace.');
  } finally {
    workspaceBusy = false;
    workspaceDialog.removeAttribute('aria-busy');
  }
}
function workspaceGoBack() {
  if (workspaceMode === 'remove') {
    showWorkspaceMode('edit');
    $('#workspace-remove-open').focus();
  } else showWorkspacePicker(managedWorkspace?.id, true);
}
$('#workspace-btn').onclick = () => {
  if (!S || commandDialog.open || workspaceDialog.open) return;
  managedWorkspace = null;
  workspaceInput.value = '';
  workspaceDialog.showModal();
  showWorkspacePicker();
  window.dexerion.invoke('dex:command-palette-visible', true).catch(() => {});
};
$('#workspace-close').onclick = () => { if (!workspaceBusy) workspaceDialog.close(); };
workspaceDialog.addEventListener('cancel', e => {
  if (workspaceBusy || workspaceMode !== 'picker') {
    e.preventDefault();
    if (!workspaceBusy) workspaceGoBack();
  }
});
workspaceDialog.addEventListener('close', () => {
  if (!workspaceDialog.open && !commandDialog.open) {
    window.dexerion.invoke('dex:command-palette-visible', false).catch(() => {});
    $('#workspace-btn').focus();
  }
});
workspaceForm.addEventListener('submit', e => {
  e.preventDefault();
  changeWorkspace('dex:workspace-create', [workspaceInput.value]);
});
workspaceEdit.addEventListener('submit', e => {
  e.preventDefault();
  if (managedWorkspace) changeWorkspace('dex:workspace-rename', [managedWorkspace.id, workspaceEditName.value], true);
});
$('#workspace-edit-back').onclick = () => { if (!workspaceBusy) workspaceGoBack(); };
$('#workspace-remove-open').onclick = () => {
  if (workspaceBusy || !managedWorkspace) return;
  const note = $('#workspace-remove-note');
  note.textContent = 'Remove “' + managedWorkspace.name + '”? All its tabs will move to Main. No tabs will close.';
  showWorkspaceMode('remove');
  note.focus();
};
$('#workspace-remove-cancel').onclick = () => { if (!workspaceBusy) workspaceGoBack(); };
$('#workspace-remove-confirm').onclick = () => {
  if (managedWorkspace) changeWorkspace('dex:workspace-remove', [managedWorkspace.id], true);
};

const commandDialog = $('#command-dialog');
const commandQuery = $('#command-query');
const commandResults = $('#command-results');
const commandEmpty = $('#command-empty');
let commandActions;
let commandTabsOnly = false, commandTabs = [], commandFetch = 0, commandItems = [], commandIndex = 0, commandStatusTimer, commandReturnFocus;
const browserCommands = new Set(['bookmark-all-tabs', 'reader', 'save-reading', 'json-view', 'print', 'save-page', 'fullscreen', 'picture-in-picture', 'zoom-in', 'zoom-out', 'zoom-reset']);

function commandStatus(text) {
  if (!text) return;
  const status = $('#browser-command-status');
  status.textContent = text;
  status.hidden = false;
  clearTimeout(commandStatusTimer);
  commandStatusTimer = setTimeout(() => { status.hidden = true; }, 4200);
}
function drawCommandItems(preserveSelection = false) {
  const priorKey = preserveSelection ? commandItems[commandIndex]?.key : null;
  const query = commandQuery.value.trim().toLowerCase().split(/\s+/);
  if (!commandActions && !commandTabsOnly) {
    const template = document.createElement('template');
    template.innerHTML = optionsMenuMarkup;
    commandActions = [...template.content.querySelectorAll('.mitem[data-m]')]
      .filter(b => !['command-palette', 'tab-search'].includes(b.dataset.m))
      .map(b => ({ key: 'action:' + b.dataset.m, title: b.querySelector('.tx').textContent.trim(), meta: b.querySelector('kbd')?.textContent || '', action: () => menuAction(b.dataset.m) }));
  }
  const actions = commandTabsOnly ? [] : commandActions;
  const tabs = commandTabs.map(t => ({ key: JSON.stringify([t.winId, t.id]), title: t.title || t.url || 'New tab', meta: (t.winId !== S?.winId ? 'Other window · ' : '') + (t.workspaceName ? t.workspaceName + ' · ' : '') + (t.url || ''), action: () => window.dexerion.invoke('dex:focus-search-tab', t.winId, t.id) }));
  commandItems = [...actions, ...tabs].filter(item => query.every(word => (item.title + ' ' + item.meta).toLowerCase().includes(word))).slice(0, 80);
  commandIndex = priorKey ? commandItems.findIndex(item => item.key === priorKey) : (commandItems.length ? 0 : -1);
  commandResults.replaceChildren();
  for (const [i, item] of commandItems.entries()) {
    const b = document.createElement('button'), title = document.createElement('span'), detail = document.createElement('small');
    b.type = 'button';
    b.id = 'command-option-' + i;
    b.tabIndex = -1;
    b.setAttribute('role', 'option');
    b.onmousedown = event => event.preventDefault();
    title.textContent = item.title;
    detail.textContent = item.meta;
    b.append(title, detail);
    b.onclick = () => runCommand(i);
    commandResults.append(b);
  }
  commandEmpty.hidden = commandItems.length !== 0;
  showCommandSelection();
}
function showCommandSelection() {
  [...commandResults.children].forEach((b, i) => {
    const selected = i === commandIndex;
    b.classList.toggle('selected', selected);
    b.setAttribute('aria-selected', String(selected));
  });
  const selected = commandResults.children[commandIndex];
  if (selected) {
    commandQuery.setAttribute('aria-activedescendant', selected.id);
    selected.scrollIntoView({ block: 'nearest' });
  } else commandQuery.removeAttribute('aria-activedescendant');
}
async function runCommand(index) {
  const item = commandItems[index];
  if (!item) return;
  commandDialog.close();
  await window.dexerion.invoke('dex:command-palette-visible', false).catch(() => {});
  try { await item.action(); } catch (err) { commandStatus(err.message); }
}
function openCommands(tabsOnly) {
  if (commandDialog.open || workspaceDialog.open || document.body.classList.contains('html-fs')) return;
  commandReturnFocus = document.activeElement;
  commandTabsOnly = tabsOnly;
  $('#command-label').textContent = tabsOnly ? 'Search open tabs' : 'Command palette';
  commandQuery.placeholder = tabsOnly ? 'Search tab titles or addresses' : 'Search commands or open tabs';
  commandQuery.value = '';
  commandTabs = (S?.tabs || []).map(t => ({ ...t, winId: S.winId }));
  commandDialog.showModal();
  drawCommandItems();
  const request = ++commandFetch;
  window.dexerion.invoke('dex:search-open-tabs').then(tabs => {
    if (!commandDialog.open || request !== commandFetch) return;
    if (!Array.isArray(tabs)) return;
    commandTabs = tabs;
    drawCommandItems(true);
  }).catch(() => {});
  commandQuery.focus();
  window.dexerion.invoke('dex:command-palette-visible', true).catch(() => {});
}
commandDialog.addEventListener('close', () => {
  if (!commandDialog.open) {
    window.dexerion.invoke('dex:command-palette-visible', false).catch(() => {});
    if (commandReturnFocus && commandReturnFocus !== document.body) commandReturnFocus.focus();
  }
});
commandQuery.addEventListener('input', () => drawCommandItems());
commandDialog.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target === commandQuery) { e.preventDefault(); runCommand(commandIndex); }
  if (!commandItems.length || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  e.preventDefault();
  commandQuery.focus();
  const down = e.key === 'ArrowDown';
  commandIndex = commandIndex < 0 ? (down ? 0 : commandItems.length - 1)
    : (commandIndex + (down ? 1 : -1) + commandItems.length) % commandItems.length;
  showCommandSelection();
});

let lastAct = '', lastActT = 0;
function menuAction(m) {
  // Shortcuts can arrive twice (shell key handler + app-menu accelerator);
  // collapse duplicates so one press never opens two tabs etc.
  const now = Date.now();
  if (m === lastAct && now - lastActT < 350) return;
  lastAct = m; lastActT = now;
  closeMenu();
  if (!S) return;
  const act = S && S.tabs.find(t => t.id === S.active);
  const url = act && act.url;
  if (m === 'find-page') openPageFind();
  if (m === 'command-palette' || m === 'tab-search') openCommands(m === 'tab-search');
  if (m === 'privacy' || m === 'reading') {
    let origin = '';
    if (m === 'privacy') {
      try {
        const source = new URL(url);
        if (['http:', 'https:'].includes(source.protocol)) origin = source.origin;
      } catch {}
    }
    const target = 'dexerion://' + m + (origin ? '?popupOrigin=' + encodeURIComponent(origin) : '');
    window.dexerion.invoke('dex:new-tab', target, false).catch(err => commandStatus(err.message));
  }
  if (m === 'site-autoplay') {
    let host = '';
    try {
      const page = new URL(url);
      if (['http:', 'https:'].includes(page.protocol)) host = page.hostname;
    } catch {}
    const target = 'dexerion://privacy' + (host ? '?autoplayHost=' + encodeURIComponent(host) : '') + '#autoplay';
    window.dexerion.invoke('dex:new-tab', target, false).catch(err => commandStatus(err.message));
  }
  if (browserCommands.has(m)) window.dexerion.invoke('dex:browser-command', m)
    .then(result => commandStatus(result?.error || result?.message)).catch(err => commandStatus(err.message));
  if (m === 'new-tab') window.dexerion.invoke('dex:new-tab', 'dexerion://newtab', false);
  if (m === 'new-window') window.dexerion.invoke('dex:new-window');
  if (m === 'new-private-window') window.dexerion.invoke('dex:new-private-window').catch(() => {});
  if (m === 'close-tab') window.dexerion.invoke('dex:close-tab', S.active);
  if (m === 'reopen-tab') window.dexerion.invoke('dex:reopen-closed');
  if (m === 'reload') window.dexerion.invoke('dex:nav', S.active, 'reload');
  if (m === 'hard-reload') window.dexerion.invoke('dex:nav', S.active, 'hard-reload');
  if (m === 'focus-url') { omni.focus(); omni.select(); }
  if (m === 'bookmarks') window.dexerion.invoke('dex:navigate', S.active, 'dexerion://bookmarks');
  if (m === 'history') window.dexerion.invoke('dex:navigate', S.active, 'dexerion://history');
  if (m === 'downloads') window.dexerion.invoke('dex:navigate', S.active, 'dexerion://downloads');
  if (m === 'extensions') window.dexerion.invoke('dex:navigate', S.active, 'dexerion://extensions');
  if (m === 'settings') window.dexerion.invoke('dex:navigate', S.active, 'dexerion://settings');
  if (m === 'about') window.dexerion.invoke('dex:navigate', S.active, 'dexerion://settings#about');
  if (m === 'accounts') window.dexerion.invoke('dex:navigate', S.active, 'dexerion://accounts');
  if (m === 'ai-panel') window.dexerion.invoke('dex:ai-toggle').catch(() => {});
  if (m === 'ai-new-chat') window.dexerion.invoke('dex:ai-new-chat').catch(() => {});
  if (m === 'ai-history') window.dexerion.invoke('dex:ai-history').catch(() => {});
  if (m === 'ai-settings') window.dexerion.invoke('dex:new-tab', 'dexerion://settings#assistant', false);
  if (m === 'files') window.dexerion.invoke('dex:new-tab', 'dexerion://files', false);
  if (m === 'snip') window.dexerion.invoke('dex:snip-open').catch(() => {});
  if (m === 'inspector') window.dexerion.invoke('dex:inspector-toggle', S.active).catch(() => {});
  if (m === 'inspect-element') window.dexerion.invoke('dex:inspector-toggle', S.active).catch(() => {});
  if (m === 'bookmark') toggleBookmark();
  if (m === 'next-tab' || m === 'prev-tab') cycleTab(m === 'next-tab' ? 1 : -1);
  if (typeof m === 'string' && m.startsWith('tab-')) {
    const idx = m === 'tab-last' ? S.tabs.length - 1 : parseInt(m.slice(4), 10);
    if (S.tabs[idx]) window.dexerion.invoke('dex:activate-tab', S.tabs[idx].id);
  }
}
function cycleTab(d) {
  const i = S.tabs.findIndex(t => t.id === S.active);
  const n = S.tabs[(i + d + S.tabs.length) % S.tabs.length];
  if (n) window.dexerion.invoke('dex:activate-tab', n.id);
}

// keyboard shortcuts — routed through menuAction so the 350ms dedupe guard
// collapses double delivery (shell handler + app-menu accelerator).
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (!S || commandDialog.open || e.altKey) return;
  if (!mod && (e.key === 'F9' || e.key === 'F11')) {
    e.preventDefault(); menuAction(e.key === 'F9' ? 'reader' : 'fullscreen'); return;
  }
  if (!mod) return;
  const k = e.key.toLowerCase();
  if (k === '+' || k === '=') { e.preventDefault(); menuAction('zoom-in'); }
  else if (k === '-') { e.preventDefault(); menuAction('zoom-out'); }
  else if (k === '0') { e.preventDefault(); menuAction('zoom-reset'); }
  else if (k === 'f' && !e.shiftKey) { e.preventDefault(); menuAction('find-page'); }
  else if (k === 'k' && !e.shiftKey) { e.preventDefault(); menuAction('command-palette'); }
  else if (k === 'e' && e.shiftKey) { e.preventDefault(); menuAction('tab-search'); }
  else if (k === 'p') { e.preventDefault(); menuAction(e.shiftKey ? 'new-private-window' : 'print'); }
  else if (k === 's' && !e.shiftKey) { e.preventDefault(); menuAction('save-page'); }
  else if (k === 't' && !e.shiftKey) { e.preventDefault(); menuAction('new-tab'); }
  else if (k === 'w') { e.preventDefault(); menuAction('close-tab'); }
  else if (e.shiftKey && k === 't') { e.preventDefault(); menuAction('reopen-tab'); }
  else if (e.key === 'Tab') { e.preventDefault(); menuAction(e.shiftKey ? 'prev-tab' : 'next-tab'); }
  else if (k === 'l') { e.preventDefault(); menuAction('focus-url'); }
  else if (k === 'r' && !e.shiftKey) { e.preventDefault(); menuAction('reload'); }
  else if (e.shiftKey && k === 'r') { e.preventDefault(); menuAction('hard-reload'); }
  else if (k === 'n' && !e.shiftKey) { e.preventDefault(); menuAction('new-window'); }
  else if (k === 'd') { e.preventDefault(); menuAction(e.shiftKey ? 'bookmark-all-tabs' : 'bookmark'); }
  else if (k === 's' && e.shiftKey) { e.preventDefault(); menuAction('snip'); }
  else if (k === 'a' && e.shiftKey) { e.preventDefault(); menuAction('ai-panel'); }
  else if (k === 'o' && e.shiftKey) { e.preventDefault(); menuAction('ai-new-chat'); }
  // AI sidebar task bar shortcuts: Ctrl+Shift+N for new chat, Ctrl+Shift+H for history
  else if (e.shiftKey && k === 'n') { e.preventDefault(); menuAction('ai-new-chat'); }
  else if (e.shiftKey && k === 'h') { e.preventDefault(); menuAction('ai-history'); }
  else if (/^[1-9]$/.test(e.key)) {
    e.preventDefault();
    menuAction(e.key === '9' ? 'tab-last' : `tab-${parseInt(e.key, 10) - 1}`);
  }
});

// store banner
$('#store-install').onclick = async () => {
  try {
    await window.dexerion.invoke('dex:ext-install-store', pendingStoreUrl);
    $('#store-banner').hidden = true;
    announceToSR('Extension installed successfully');
    window.dexerion.invoke('dex:navigate', S.active, 'dexerion://extensions');
  } catch (err) {
    announceToSR('Web Store install failed: ' + err.message);
    alert('Web Store install failed: ' + err.message + '\nSee dexerion://extensions for manual options.');
  }
};
$('#store-dismiss').onclick = () => { $('#store-banner').hidden = true; };

// memory notice
$('#membar-allow').onclick = () => { $('#membar').hidden = true; window.dexerion.invoke('dex:mem-notice', 'allow').catch(() => {}); };
$('#membar-close').onclick = () => { $('#membar').hidden = true; window.dexerion.invoke('dex:mem-notice', 'close').catch(() => {}); };

// Accessibility: announce important state changes to screen readers
function announceToSR(text) {
  const live = $('#ai-taskbar-status');
  if (live) {
    live.hidden = false;
    live.textContent = text;
    setTimeout(() => { live.hidden = true; live.textContent = ''; }, 3000);
  }
}

// Focus management: trap focus within modal dialogs
function trapFocus(dialog) {
  const focusable = dialog.querySelectorAll(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
  );
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  dialog.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    if (e.shiftKey) {
      if (document.activeElement === first) { e.preventDefault(); last.focus(); }
    } else {
      if (document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  first.focus();
}

refresh();

// ---------- Tasks (additive; timer/rail logic above untouched) ----------
// Lists arrive sorted from the main process (due date, then priority, then
// oldest first). The shell only renders + forwards CRUD over dex:tasks-*.
let TASKS = [];
function updateTasks(s) {
  if (s && Array.isArray(s.tasks)) { TASKS = s.tasks; renderTasks(); }
}
window.dexerion.on('dex:tasks-updated', (list) => {
  TASKS = Array.isArray(list) ? list : [];
  renderTasks();
});
async function tasksRefresh() {
  try {
    const list = await window.dexerion.invoke('dex:tasks-list');
    if (Array.isArray(list)) { TASKS = list; renderTasks(); }
  } catch {}
}
function tkDueText(t) {
  if (!t || !t.dueMs) return '';
  const d = new Date(t.dueMs);
  const day = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (!t.hasTime) return day;
  return day + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
function tkRow(t) {
  const row = document.createElement('div');
  row.className = 'tk-row' + (t.done ? ' done' : '');
  const box = document.createElement('button');
  box.type = 'button';
  box.className = 'tk-box';
  box.textContent = '✓';
  box.title = t.done ? 'Mark open' : 'Mark done';
  box.setAttribute('aria-label', (t.done ? 'Mark open: ' : 'Mark done: ') + t.title);
  box.onclick = () => window.dexerion.invoke('dex:tasks-toggle', t.id, !t.done).catch(() => {});
  const main = document.createElement('div');
  main.className = 'tk-main';
  const b = document.createElement('b');
  b.textContent = t.title;
  b.title = t.notes || t.title;
  main.appendChild(b);
  const meta = (t.notes ? t.notes + ' · ' : '') + tkDueText(t);
  if (meta) {
    const sm = document.createElement('small');
    sm.textContent = meta;
    if (!t.done && t.dueMs < Date.now()) sm.classList.add('overdue');
    main.appendChild(sm);
  }
  const dot = document.createElement('span');
  dot.className = 'tk-dot ' + (t.priority === 'high' ? 'high' : t.priority === 'low' ? 'low' : 'medium');
  dot.title = t.priority + ' priority';
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'tk-x';
  x.textContent = '×';
  x.title = 'Delete task';
  x.setAttribute('aria-label', 'Delete task: ' + t.title);
  x.onclick = () => window.dexerion.invoke('dex:tasks-delete', t.id).catch(() => {});
  row.append(box, main, dot, x);
  return row;
}
// Tasks panel views: 'peek' (top three + "+N more"), 'list' (the full list,
// no composer) and 'compose' (composer + top three, scrollable — see
// #tk-list's compose cap). "+N more" and ⋯ open the list only; only ✚ opens
// the composer, and closing it restores whatever was shown before.
let tkView = 'peek', tkPrevView = 'peek';
function tkSyncListCap() {
  const list = $('#tk-list');
  if (!list) return;
  list.style.maxHeight = '';
  if (tkView !== 'compose') return;
  const rows = [...list.querySelectorAll('.tk-row')];
  if (rows.length <= 3) return;
  list.scrollTop = 0;
  const top = list.getBoundingClientRect().top;
  const cap = Math.ceil(rows[2].getBoundingClientRect().bottom - top);
  if (cap > 0) list.style.maxHeight = cap + 'px';
}
function tkSetView(view) {
  const full = $('#tasks-full');
  const body = $('#tasks-body');
  if (!full || !body) return;
  tkView = view;
  full.hidden = view === 'peek';
  body.classList.toggle('composing', view === 'compose');
  tkSyncListCap();
  if (view === 'compose') { const t = $('#tk-title'); if (t) t.focus(); }
}
function renderTasks() {
  if ($('#rail-tasks').hidden) return;
  const badge = $('#tm-count');
  const count = $('#tk-count');
  const peek = $('#tk-peek');
  const list = $('#tk-list');
  if (!badge || !peek || !list) return;
  const open = TASKS.filter((t) => t && !t.done);
  if (open.length) {
    badge.hidden = false;
    badge.textContent = open.length > 9 ? '9+' : String(open.length);
  } else {
    badge.hidden = true;
    badge.textContent = '';
  }
  if (count) count.textContent = open.length ? open.length + ' open' : '';
  peek.replaceChildren();
  const top = open.slice(0, 3);
  if (!top.length) {
    const d = document.createElement('div');
    d.className = 'tk-empty';
    d.textContent = 'No open tasks.';
    peek.appendChild(d);
  } else {
    for (const t of top) peek.appendChild(tkRow(t));
  }
  if (open.length > 3) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'tk-more';
    more.textContent = '+' + (open.length - 3) + ' more';
    more.onclick = () => tkSetView('list');
    peek.appendChild(more);
  }
  list.replaceChildren();
  if (!TASKS.length) {
    const d = document.createElement('div');
    d.className = 'tk-empty';
    d.textContent = 'No tasks yet — add one above.';
    list.appendChild(d);
  } else {
    for (const t of TASKS) list.appendChild(tkRow(t));
  }
  tkSyncListCap();
}
function tkShowErr(msg) {
  const el = $('#tk-err');
  if (!el) return;
  if (!msg) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false;
  el.textContent = String(msg);
}
const _tkForm = $('#tk-form');
if (_tkForm) _tkForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  tkShowErr('');
  const title = $('#tk-title').value.trim();
  const input = {
    title,
    notes: $('#tk-notes').value,
    date: $('#tk-date').value,
    time: $('#tk-time').value,
    priority: $('#tk-pri').value,
  };
  try {
    const res = await window.dexerion.invoke('dex:tasks-add', input);
    if (Array.isArray(res)) { TASKS = res; renderTasks(); }
    $('#tk-title').value = '';
    $('#tk-notes').value = '';
    $('#tk-notes').style.height = '';
    $('#tk-date').value = '';
    $('#tk-time').value = '';
  } catch (err) {
    tkShowErr(err && err.message ? err.message.replace(/^Error:\s*/, '') : 'Could not add task.');
  }
});
// Description box grows to fit its lines (wraps at the box width, never
// scrolls sideways); capped so the rail panel stays scrollable.
const _tkNotes = $('#tk-notes');
if (_tkNotes) {
  const tkGrowNotes = () => {
    _tkNotes.style.height = 'auto';
    const h = _tkNotes.scrollHeight;
    // Guard the hidden-at-load case (scrollHeight 0): clear the inline height so
    // the CSS min-height shows, instead of pinning the box to 0px. border-box
    // means scrollHeight excludes the border, so add it or a 1px scrollbar
    // lingers even when everything fits.
    const cs = getComputedStyle(_tkNotes);
    const border = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    _tkNotes.style.height = h ? Math.min(h + border, 120) + 'px' : '';
  };
  _tkNotes.addEventListener('input', tkGrowNotes);
  // Enter still adds the task (the old single-line input submitted on Enter);
  // Shift+Enter inserts a newline, matching the AI composer's convention.
  _tkNotes.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    if (_tkForm && typeof _tkForm.requestSubmit === 'function') _tkForm.requestSubmit();
  });
  tkGrowNotes();
}
const _tkAddToggle = $('#tk-add-toggle');
if (_tkAddToggle) _tkAddToggle.onclick = () => {
  if (tkView === 'compose') tkSetView(tkPrevView);
  else { tkPrevView = tkView; tkSetView('compose'); }
};
const _tkExpand = $('#tk-expand');
if (_tkExpand) _tkExpand.onclick = () => tkSetView(tkView === 'list' ? 'peek' : 'list');
const _tkClear = $('#tk-clear-done');
if (_tkClear) _tkClear.onclick = () => window.dexerion.invoke('dex:tasks-clear-done').catch(() => {});
// Independent expand: hovering one mini shows only that panel when the rail
// opens; hovering the tabs shows both. New listeners only — the rail's own
// hover/stow timers and widths are untouched.
function tkRailMode(mode) {
  const el = $('#tabstrip');
  if (!el) return;
  el.classList.toggle('show-tasks', mode === 'tasks');
  el.classList.toggle('show-pomo', mode === 'pomo');
}
(function tkBindMini() {
  const tm = $('#tm-open');
  if (tm && !tm._tkMode) {
    tm._tkMode = true;
    tm.addEventListener('mouseenter', () => tkRailMode('tasks'));
    tm.addEventListener('focus', () => tkRailMode('tasks'));
  }
  const rm = $('#rail-mini');
  if (rm && !rm._tkMode) {
    rm._tkMode = true;
    rm.addEventListener('mouseenter', () => tkRailMode('pomo'));
    const rs = $('#rm-start');
    if (rs) rs.addEventListener('focus', () => tkRailMode('pomo'));
  }
  const tabs = $('#tabs');
  if (tabs && !tabs._tkMode) {
    tabs._tkMode = true;
    tabs.addEventListener('mouseenter', () => tkRailMode(''));
  }
})();
tasksRefresh();


// Keep optional chrome modules out of the shell's critical initialization
// path. A local script can be unavailable on a renderer reload; retry its
// known packaged asset once without preventing navigation or other handlers.
function restoreSidebarModule(globalName, filename) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  return new Promise(resolve => {
    const script = document.createElement('script');
    script.src = './' + filename + '?sidebar-reload=1';
    function finish() {
      script.remove();
      resolve(window[globalName] || null);
    }
    script.addEventListener('load', finish, { once: true });
    script.addEventListener('error', finish, { once: true });
    document.head.append(script);
  });
}
async function initializeSidebar() {
  const railModule = window.DexTabRail || await restoreSidebarModule('DexTabRail', 'tab-rail.js');
  if (!railModule) throw new Error('Tab sidebar controls could not be reloaded.');
  const tabRail = railModule.mount(document, window, reportChrome);
  tabRailController = tabRail;
  window.DexSidebarRailSettings = { read: tabRail.read, apply: tabRail.apply };
  const toolsModule = window.DexSidebarTools || await restoreSidebarModule('DexSidebarTools', 'sidebar-tools.js');
  if (!toolsModule) throw new Error('Sidebar tools could not be reloaded.');
  window.DexSidebarToolSettings = toolsModule.mount(document, window, tabRail, {
    timer() { if (S) updateTimer(S); },
    tasks() { renderTasks(); },
  });
}
initializeSidebar().catch(error => console.warn('[dexerion]', error.message));

$('#toolbar-controls').addEventListener('scroll', () => addressSuggestions?.updateAnchor(), { passive: true });
windowOverlay?.addEventListener('geometrychange', updateWindowOverlay);
window.dexerion.onRendererEvent('dex:window-fullscreen', on => {
  windowFullscreen = Boolean(on);
  updateWindowOverlay();
});
updateWindowOverlay();
