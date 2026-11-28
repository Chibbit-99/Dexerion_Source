'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { selectedIds, moveSelection, nearestLive } = require('../../code/src/main/tab-selection');

function fixture() {
  const rows = [
    { id: 'pin', pinned: true, workspaceId: 'main' },
    { id: 'a', workspaceId: 'main', groupId: 'all', view: null },
    { id: 'b', workspaceId: 'main', groupId: 'all' },
    { id: 'c', workspaceId: 'main', groupId: 'partial' },
    { id: 'd', workspaceId: 'main', groupId: 'partial' },
    { id: 'hidden', workspaceId: 'other' },
  ];
  return { activeWorkspace: 'main', order: rows.map(tab => tab.id), tabs: new Map(rows.map(t => [t.id, t])) };
}

test('bulk actions require one intact selection of ordinary tabs in the current workspace', () => {
  const st = fixture();
  assert.deepEqual(selectedIds(st, 'main', ['c', 'b']), ['b', 'c']);
  for (const input of [null, [], ['a', 'a'], ['pin', 'a'], ['a', 'hidden'], ['a', 'missing']]) {
    assert.equal(selectedIds(st, 'main', input), null);
  }
  assert.equal(selectedIds(st, 'other', ['a']), null);
});

test('moving a selection preserves order, cold views, pins and complete groups', () => {
  const st = fixture();
  moveSelection(st, selectedIds(st, 'main', ['c', 'a', 'b']), 'other');
  assert.deepEqual(st.order, ['pin', 'd', 'hidden', 'a', 'b', 'c']);
  assert.equal(st.activeWorkspace, 'main');
  assert.deepEqual(st.tabs.get('a'), { id: 'a', workspaceId: 'other', groupId: 'all', view: null });
  assert.equal(st.tabs.get('b').groupId, 'all');
  assert.equal(st.tabs.get('c').groupId, null);
  assert.equal(st.tabs.get('d').groupId, 'partial');
  assert.deepEqual(st.tabs.get('pin'), { id: 'pin', pinned: true, workspaceId: 'main' });
});

test('the fallback stays near the active tab without choosing excluded or cold tabs', () => {
  assert.equal(nearestLive(['a', 'b', 'c', 'd'], 1, id => id === 'a' || id === 'd'), 'a');
  assert.equal(nearestLive(['a', 'b', 'c'], 1, id => id !== 'b'), 'c');
  assert.equal(nearestLive(['a', 'b', 'c'], 1, () => false), null);
});
