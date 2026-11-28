'use strict';

const { belongs } = require('./workspaces');

// Validate the entire batch against its original workspace. Reject stale,
// missing, shared pinned or cross-workspace IDs instead of silently using
// whatever tab happened to replace them.
function selectedIds(st, workspace, input) {
  if (workspace !== st.activeWorkspace || !Array.isArray(input) || !input.length || input.length > 500) return null;
  const ids = new Set(input);
  if (ids.size !== input.length) return null;
  for (const id of ids) {
    const tab = st.tabs.get(id);
    if (!belongs(st, tab) || tab.pinned) return null;
  }
  const ordered = st.order.filter(id => ids.has(id));
  return ordered.length === ids.size ? ordered : null;
}

// A complete group stays together. A partial group remains in the source
// workspace; moved members of that group become independent tabs.
function moveSelection(st, ordered, workspace) {
  const ids = new Set(ordered);
  const remainingGroups = new Set([...st.tabs.values()].filter(t => !ids.has(t.id)).map(t => t.groupId));
  for (const id of ordered) {
    const tab = st.tabs.get(id);
    tab.workspaceId = workspace;
    if (remainingGroups.has(tab.groupId)) tab.groupId = null;
  }
  st.order = st.order.filter(id => !ids.has(id)).concat(ordered);
}

function nearestLive(ids, index, eligible) {
  for (let offset = 1; offset <= ids.length; offset++) {
    const next = ids[index + offset], previous = ids[index - offset];
    if (next && eligible(next)) return next;
    if (previous && eligible(previous)) return previous;
  }
  return null;
}

module.exports = { selectedIds, moveSelection, nearestLive };
