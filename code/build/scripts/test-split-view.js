'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { splitRects, readyToSplit } = require('../../code/src/main/split-view');

test('split panes fill the native page area without spilling into chrome or each other', () => {
  const area = { x: 224, y: 104, width: 815, height: 610 };
  const [left, right] = splitRects(area);
  assert.deepEqual(left, { x: 224, y: 104, width: 404, height: 610 });
  assert.deepEqual(right, { x: 634, y: 104, width: 405, height: 610 });
  assert.equal(right.x + right.width, area.x + area.width);
  assert.equal(splitRects({ ...area, width: 505 }), null);
  assert.equal(splitRects({ ...area, height: 0 }), null);
});

test('only existing usable tab contents can be included in split view', () => {
  const view = { webContents: { isDestroyed: () => false, getURL: () => 'https://example.com' } };
  assert.equal(readyToSplit({ view }), true);
  for (const state of ['sleeping', 'lazy', 'loading', 'failure']) assert.equal(readyToSplit({ view, [state]: true }), false);
  assert.equal(readyToSplit({ view: null }), false);
  assert.equal(readyToSplit({ view: { webContents: { ...view.webContents, getURL: () => '' } } }), false);
  assert.equal(readyToSplit({ view: { webContents: { ...view.webContents, isDestroyed: () => true } } }), false);
});
