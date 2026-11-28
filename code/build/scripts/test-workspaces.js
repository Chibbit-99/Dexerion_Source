'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_ID, nameOf, readWorkspaces, visibleIds, pickTab } = require('../../code/src/main/workspaces');

const OTHER = '0f1d49a3-51be-423a-8aa2-f584b719f7cf';

test('legacy and malformed workspace rows fall back to Main', () => {
  assert.equal(readWorkspaces(null).activeWorkspace, DEFAULT_ID);
  assert.equal(nameOf('  hello \n  world '), 'hello world');
  assert.equal(nameOf('😀'.repeat(49)), '😀'.repeat(40));
  assert.equal(nameOf({ toString() { throw new Error('must not coerce'); } }), '');
  const row = readWorkspaces({
    activeWorkspace: OTHER,
    workspaces: [
      { id: DEFAULT_ID, name: 'Untrusted override', activeIndex: 4 },
      { id: '__proto__', name: 'Fake' },
      { id: OTHER, name: 'Research', activeIndex: 2 },
      { id: OTHER, name: 'Duplicate', activeIndex: 10 },
    ],
  });
  assert.equal(row.activeWorkspace, OTHER);
  assert.deepEqual([...row.workspaces].map(([id, w]) => [id, w.name, row.selection.get(id)]),
    [[DEFAULT_ID, 'Main', 4], [OTHER, 'Research', 2]]);
});

test('only shared pinned tabs and the active workspace participate in selection', () => {
  const st = { ...readWorkspaces({ workspaces: [{ id: OTHER, name: 'Research' }] }),
    order: ['pin', 'main', 'hidden'], tabs: new Map([
      ['pin', { id: 'pin', pinned: true, workspaceId: OTHER }],
      ['main', { id: 'main' }], ['hidden', { id: 'hidden', workspaceId: OTHER }],
    ]) };
  assert.deepEqual(visibleIds(st), ['pin', 'main']);
  assert.deepEqual(visibleIds(st, OTHER), ['pin', 'hidden']);
  st.workspaces.get(DEFAULT_ID).lastTab = 'hidden';
  assert.equal(pickTab(st, DEFAULT_ID, 'hidden'), 'main');
  st.workspaces.get(DEFAULT_ID).lastTab = 'pin';
  assert.equal(pickTab(st), 'pin');
  assert.equal(pickTab(st, OTHER, 'main'), 'hidden');
});
