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

test('rename is normalized, case insensitive for duplicates, and protects Main', () => {
  const { renameWorkspace } = require('../../code/src/main/workspaces');
  const st = readWorkspaces({ workspaces: [{ id: OTHER, name: 'Research' }] });
  assert.equal(renameWorkspace(st, OTHER, '  MAin  ').error, 'A workspace already has that name.');
  assert.equal(renameWorkspace(st, OTHER, '  ').error, 'Enter a workspace name.');
  assert.equal(renameWorkspace(st, DEFAULT_ID, 'Ignored').error, 'That workspace cannot be renamed.');
  assert.equal(renameWorkspace(st, OTHER, '  RESEARCH ').name, 'RESEARCH');
  assert.equal(st.workspaces.get(OTHER).name, 'RESEARCH');
  assert.equal(renameWorkspace(st, 'missing', 'Ignored').error, 'That workspace cannot be renamed.');
});

test('rehome changes ownership without mutating pin, group, renderer, ordering or active tab', () => {
  const { rehomeWorkspace } = require('../../code/src/main/workspaces');
  const view = {};
  const st = { ...readWorkspaces({ activeWorkspace: OTHER, workspaces: [{ id: OTHER, name: 'Research' }] }),
    active: 'tab', order: ['pin', 'tab', 'cold'], tabs: new Map([
      ['pin', { id: 'pin', workspaceId: OTHER, pinned: true }],
      ['tab', { id: 'tab', workspaceId: OTHER, groupId: 'same', view }],
      ['cold', { id: 'cold', workspaceId: OTHER, groupId: 'same', view: null }],
    ]) };
  assert.equal(rehomeWorkspace(st, DEFAULT_ID), false);
  assert.equal(rehomeWorkspace(st, OTHER), true);
  assert.equal(rehomeWorkspace(st, OTHER), false);
  assert.deepEqual([...st.workspaces.keys()], [DEFAULT_ID]);
  assert.deepEqual(st.order, ['pin', 'tab', 'cold']);
  assert.equal(st.active, 'tab');
  assert.deepEqual([...st.tabs.values()], [
    { id: 'pin', workspaceId: DEFAULT_ID, pinned: true },
    { id: 'tab', workspaceId: DEFAULT_ID, groupId: 'same', view },
    { id: 'cold', workspaceId: DEFAULT_ID, groupId: 'same', view: null },
  ]);
  assert.equal(st.tabs.get('tab').view, view);
});
