'use strict';

const DEFAULT_ID = 'main';
const MAX_WORKSPACES = 16;
const MAX_NAME = 40;
const CREATE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function nameOf(input) {
  return typeof input === 'string'
    ? Array.from(input.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, MAX_NAME).join('')
    : '';
}

function readWorkspaces(row = {}) {
  const workspaces = new Map([[DEFAULT_ID, { id: DEFAULT_ID, name: 'Main', lastTab: null }]]);
  const selection = new Map();
  for (const raw of Array.isArray(row?.workspaces) ? row.workspaces.slice(0, MAX_WORKSPACES) : []) {
    const id = raw?.id;
    if (id !== DEFAULT_ID && (typeof id !== 'string' || !CREATE_ID.test(id))) continue;
    const name = nameOf(raw?.name);
    if (id !== DEFAULT_ID) {
      if (!name || workspaces.size >= MAX_WORKSPACES || workspaces.has(id) || [...workspaces.values()].some(w => w.name.toLowerCase() === name.toLowerCase())) continue;
      workspaces.set(id, { id, name, lastTab: null });
    }
    if (Number.isInteger(raw.activeIndex) && raw.activeIndex >= 0) selection.set(id, raw.activeIndex);
  }
  return { workspaces, selection, activeWorkspace: workspaces.has(row?.activeWorkspace) ? row.activeWorkspace : DEFAULT_ID };
}

function belongs(st, tab, workspace = st.activeWorkspace) {
  return Boolean(tab && (tab.pinned || tab.workspaceId === workspace || (!tab.workspaceId && workspace === DEFAULT_ID)));
}

function visibleIds(st, workspace = st.activeWorkspace) {
  return st.order.filter(id => belongs(st, st.tabs.get(id), workspace));
}

function pickTab(st, workspace = st.activeWorkspace, preferred) {
  const saved = st.workspaces.get(workspace)?.lastTab;
  for (const id of [preferred, saved]) if (belongs(st, st.tabs.get(id), workspace)) return id;
  const visible = visibleIds(st, workspace);
  return visible.find(id => !st.tabs.get(id)?.pinned) || visible[0] || null;
}

module.exports = { DEFAULT_ID, MAX_WORKSPACES, MAX_NAME, nameOf, readWorkspaces, belongs, visibleIds, pickTab };
