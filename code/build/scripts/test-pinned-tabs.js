'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pinPrefix, insertionIndex, setPinned, closeOtherIds } = require('../../code/src/main/pinned-tabs');

test('pin and unpin move only that tab and preserve the active identity', () => {
  const state = { order: ['first', 'p', 'third'], active: 'first',
    tabs: new Map([['first', { groupId: 'g' }], ['p', { pinned: true }], ['third', {}]]) };
  state.order = pinPrefix(state.order, state.tabs);
  assert.deepEqual(state.order, ['p', 'first', 'third']);
  assert.equal(setPinned(state, 'first', true), true);
  assert.deepEqual(state.order, ['p', 'first', 'third']);
  assert.equal(state.tabs.get('first').groupId, null);
  assert.equal(state.active, 'first');
  assert.deepEqual(closeOtherIds(state, 'third'), []);
  assert.equal(setPinned(state, 'p', false), true);
  assert.deepEqual(state.order, ['first', 'p', 'third']);
  assert.deepEqual(closeOtherIds(state, 'third'), ['p']);
  assert.equal(setPinned(state, 'missing', true), false);
});

test('pinned and ordinary tabs cannot move across the pin boundary', () => {
  const tabs = new Map([['p', { pinned: true }], ['q', { pinned: true }], ['a', {}], ['b', {}]]);
  assert.equal(insertionIndex(['p', 'a', 'b'], tabs, 'q', 3), 1);
  assert.equal(insertionIndex(['p', 'q', 'b'], tabs, 'a', 0), 2);
  assert.equal(insertionIndex(['p', 'a', 'b'], tabs, 'q', 0), 0);
});
