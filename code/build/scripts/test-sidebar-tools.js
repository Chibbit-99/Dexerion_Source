'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { catalog, preferences, calculate, convert, textCounts } = require('../../code/src/renderer/sidebar-tools');

test('tools default off and only valid built-in placements persist', () => {
  assert.deepEqual(preferences(), {});
  assert.deepEqual(preferences({ timer: 'inline', tasks: 'off', dice: 'popup', notes: 'popup', text: 'wrong' }), {
    timer: 'inline', notes: 'popup',
  });
  assert.equal(new Set(catalog.map(x => x.id)).size, 10);
});
test('arithmetic refuses unsupported operations, non-finite inputs and division by zero', () => {
  assert.equal(calculate(7, 6, '*'), 42);
  assert.equal(calculate(10, 0, '/'), null);
  assert.equal(calculate(Infinity, 1, '+'), null);
  assert.equal(calculate(2, 3, '**'), null);
});
test('unit conversion handles categories, temperature and invalid units', () => {
  assert.equal(convert(1, 'Length', 'mi', 'm'), 1609.344);
  assert.equal(convert(1, 'Mass', 'kg', 'g'), 1000);
  assert.equal(convert(32, 'Temperature', '°F', '°C'), 0);
  assert.equal(convert(0, 'Temperature', '°C', 'K'), 273.15);
  assert.equal(convert(12, 'Mass', 'm', 'kg'), null);
});
test('text counts handle Unicode and Windows newlines', () => {
  assert.deepEqual(textCounts('one\r\n😊'), { words: 2, characters: 6, lines: 2 });
  assert.deepEqual(textCounts(''), { words: 0, characters: 0, lines: 0 });
});

test('Now Playing observes only open tools, only their own awake tabs, and safely mutes and switches', async () => {
  const { EventEmitter } = require('node:events');
  const { createNowPlaying } = require('../../code/src/main/now-playing');
  class Contents extends EventEmitter {
    constructor(url, audible = false) { super(); this.url = url; this.audible = audible; this.muted = false; }
    isDestroyed() { return false; }
    getURL() { return this.url; }
    getTitle() { return 'Loopback audio'; }
    isCurrentlyAudible() { return this.audible && !this.muted; }
    isAudioMuted() { return this.muted; }
    setAudioMuted(value) { this.muted = value; this.emit('audio-state-changed'); }
  }
  const define = (wc, info = {}) => ({ view: { webContents: wc }, ...info });
  const audio = new Contents('https://example.test/listen'), silent = new Contents('https://example.test/silent');
  const sleeping = new Contents('https://example.test/sleep', true), internal = new Contents('dexerion://newtab', true);
  const foreign = new Contents('https://example.test/foreign', true);
  const first = { active: 'editor', tabs: new Map([
    ['player', define(audio)], ['editor', define(silent)], ['sleep', define(sleeping, { sleeping: true })], ['internal', define(internal)],
  ]) };
  const second = { active: 'foreign', tabs: new Map([['foreign', define(foreign)]]) };
  const reports = new Map(), choices = [];
  const controls = createNowPlaying((st, items) => reports.set(st, items), (st, id) => choices.push({ st, id }));
  controls.sync(first);
  assert.equal(audio.listenerCount('audio-state-changed'), 0);
  assert.equal(controls.action(first, 'player', 'switch'), false);
  controls.setVisible(first, true);
  assert.deepEqual(reports.get(first), []);
  assert.equal(audio.listenerCount('audio-state-changed'), 1);
  assert.equal(sleeping.listenerCount('audio-state-changed'), 0);
  assert.equal(foreign.listenerCount('audio-state-changed'), 0);
  controls.setVisible(second, true);
  assert.equal(reports.get(second)[0].id, 'foreign');
  assert.equal(controls.action(first, 'foreign', 'mute'), false);

  audio.audible = true;
  audio.emit('audio-state-changed');
  await Promise.resolve();
  assert.deepEqual(reports.get(first), [{ id: 'player', title: 'Loopback audio', muted: false, active: false }]);
  assert.equal(controls.action(first, 'player', 'mute'), true);
  assert.equal(audio.muted, true);
  assert.equal(reports.get(first)[0].muted, true);
  controls.setVisible(first, false);
  assert.equal(audio.listenerCount('audio-state-changed'), 0);
  controls.setVisible(first, true);
  assert.equal(reports.get(first)[0].muted, true);
  assert.equal(controls.action(first, 'player', 'unmute'), true);
  assert.equal(controls.action(first, 'player', 'switch'), true);
  assert.deepEqual(choices, [{ st: first, id: 'player' }]);
  controls.action(first, 'player', 'mute');
  controls.forgetDocument(audio);
  first.tabs.get('player').sleeping = true;
  controls.sync(first);
  assert.deepEqual(reports.get(first), []);
  assert.equal(audio.listenerCount('audio-state-changed'), 0);
  controls.setVisible(second, false);
  assert.equal(foreign.listenerCount('audio-state-changed'), 0);
});
