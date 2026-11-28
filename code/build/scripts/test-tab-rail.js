const { it } = require('node:test');
const assert = require('node:assert/strict');
const { createRailController, preferences, defaults } = require('../../code/src/renderer/tab-rail');

function setup() {
  const changes = [];
  let now = 0, nextId = 0;
  const timers = new Map();
  const rail = createRailController(open => changes.push(open), {
    setTimer: (fn, delay) => { const id = ++nextId; timers.set(id, { at: now + delay, fn }); return id; },
    clearTimer: (id) => timers.delete(id),
  });
  const advance = ms => {
    now += ms;
    for (const [id, timer] of timers) if (timer.at <= now) { timers.delete(id); timer.fn(); }
  };
  return { rail, advance, changes, timers };
}

it('cancels a glancing hover and does not collapse while still hovered', () => {
  const { rail, advance, changes, timers } = setup();
  rail.pointerOver(true);
  advance(defaults.railHoverDelay - 1);
  rail.pointerOver(false);
  advance(2000);
  assert.deepEqual(changes, []);
  rail.pointerOver(true);
  advance(defaults.railHoverDelay);
  assert.deepEqual(changes, [true]);
  advance(2000);
  assert.equal(timers.size, 0);
  assert.deepEqual(changes, [true]);
});

it('cancels a pending collapse on re-entry, and closes only once after leaving', () => {
  const { rail, advance, changes } = setup();
  rail.pointerOver(true);
  advance(500);
  rail.pointerOver(false);
  advance(300);
  rail.pointerOver(true);
  advance(500);
  assert.deepEqual(changes, [true]);
  rail.pointerOver(false);
  advance(defaults.railCloseDelay);
  assert.deepEqual(changes, [true, false]);
});

it('keeps the rail open for keyboard focus and drag without a recurring timer', () => {
  const { rail, advance, changes, timers } = setup();
  rail.keyboardFocus(true);
  assert.deepEqual(changes, [true]);
  rail.drag(true);
  rail.keyboardFocus(false);
  advance(2000);
  assert.equal(timers.size, 0);
  rail.drag(false);
  advance(defaults.railCloseDelay);
  assert.deepEqual(changes, [true, false]);
});

it('respects compact, expanded and explicit dismissal', () => {
  const { rail, advance, changes } = setup();
  rail.pointerOver(true);
  rail.setPreferences({ railMode: 'compact' });
  advance(2000);
  assert.deepEqual(changes, []);
  rail.setPreferences({ railMode: 'expanded' });
  rail.pointerOver(false);
  advance(2000);
  assert.deepEqual(changes, [true]);
  rail.pointerOver(true);
  rail.setPreferences({ railMode: 'auto' });
  rail.dismiss();
  advance(2000);
  assert.deepEqual(changes, [true, false]);
  rail.pointerOver(false);
  rail.pointerOver(true);
  advance(defaults.railHoverDelay);
  assert.deepEqual(changes, [true, false, true]);
});

it('validates preference patches and supports intentional zero delays', () => {
  const base = preferences({ railMode: 'compact', railShowTasks: false });
  const result = preferences({ railMode: 'bad', railWidth: 2000, railHoverDelay: 0, railCloseDelay: -1, railShowTasks: 'true' }, base);
  assert.deepEqual(result, { ...base, railWidth: 300, railHoverDelay: 0, railCloseDelay: 0 });
});
