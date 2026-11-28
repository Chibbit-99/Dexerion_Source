'use strict';

function pinPrefix(order, tabs) {
  const pins = [], others = [];
  for (const id of order) (tabs.get(id)?.pinned ? pins : others).push(id);
  return [...pins, ...others];
}

function pinBoundary(order, tabs) {
  const firstUnpinned = order.findIndex(id => !tabs.get(id)?.pinned);
  return firstUnpinned < 0 ? order.length : firstUnpinned;
}

function insertionIndex(order, tabs, id, wanted) {
  const at = Math.min(order.length, Math.max(0, Number.isInteger(wanted) ? wanted : order.length));
  const boundary = pinBoundary(order, tabs);
  return tabs.get(id)?.pinned ? Math.min(at, boundary) : Math.max(at, boundary);
}

function setPinned(state, id, pinned) {
  const tab = state.tabs.get(id);
  const index = state.order.indexOf(id);
  if (!tab || index < 0 || typeof pinned !== 'boolean' || Boolean(tab.pinned) === pinned) return false;
  state.order.splice(index, 1);
  tab.pinned = pinned;
  if (pinned) tab.groupId = null;
  state.order.splice(pinBoundary(state.order, state.tabs), 0, id);
  return true;
}

function closeOtherIds(state, keep) {
  return state.order.filter(id => id !== keep && state.tabs.has(id) && !state.tabs.get(id).pinned);
}

module.exports = { pinPrefix, insertionIndex, setPinned, closeOtherIds };
