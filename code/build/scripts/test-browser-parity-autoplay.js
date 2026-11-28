'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { autoplayPatch, compileAutoplay, normalizeAutoplayHost } = require('../../code/src/main/autoplay');
const { installMediaHold } = require('../../code/src/main/autoplay-preload');

test('default and exact-host overrides work for both scheme directions without wildcard matching', () => {
  const globalAllow = compileAutoplay({});
  assert.equal(globalAllow.needed, false);
  const allowByDefault = compileAutoplay({ autoplayBlockedHosts: ['Example.COM.'] });
  assert.equal(allowByDefault.needed, true);
  assert.equal(allowByDefault.holds('https://example.com:8042/a'), true);
  assert.equal(allowByDefault.holds('http://example.com./'), true);
  assert.equal(allowByDefault.holds('https://sub.example.com/'), false);
  assert.equal(allowByDefault.holds('https://example.com.other.test/'), false);
  const blockByDefault = compileAutoplay({ autoplayDefault: 'block', autoplayAllowedHosts: ['Music.Example.Com'] });
  assert.equal(blockByDefault.holds('http://music.example.com:8042/a'), false);
  assert.equal(blockByDefault.holds('https://other.test/'), true);
  assert.equal(blockByDefault.holds('dexerion://settings'), false);
  assert.equal(blockByDefault.holds('file:///tmp/recording.html'), false);
});

test('autoplay preferences canonicalize IDNs and validate bounded host-only input', () => {
  assert.equal(normalizeAutoplayHost(' BÜCHER.example. '), 'xn--bcher-kva.example');
  assert.equal(normalizeAutoplayHost('[::1]'), '[::1]');
  assert.equal(normalizeAutoplayHost('127.0.0.1'), '127.0.0.1');
  for (const input of ['*', '*.example.org', 'https://example.org', 'example.org:80', 'example.org/a', 'user@example.org', 'example.org\\path', 'not a host']) {
    assert.equal(normalizeAutoplayHost(input), null, input);
  }
  assert.deepEqual(autoplayPatch({ autoplayBlockedHosts: ['EXAMPLE.org', 'example.org'] }), { autoplayBlockedHosts: ['example.org'] });
  assert.throws(() => autoplayPatch({ autoplayDefault: 'pause' }), /Choose/);
  assert.throws(() => autoplayPatch({ autoplayBlockedHosts: Array(201).fill('example.org') }), /200/);
  assert.throws(() => autoplayPatch({ autoplayAllowedHosts: ['https://example.org'] }), /host name/);
});

test('document hold rejects scripted audible playback, strips automatic play, and lifts after interaction', async () => {
  const { window } = new JSDOM('<!doctype html>', { runScripts: 'outside-only' });
  try {
    const userActivation = { hasBeenActive: false };
    Object.defineProperty(window.navigator, 'userActivation', { value: userActivation });
    const native = window.HTMLMediaElement.prototype;
    native.play = function () { this._playing = true; return Promise.resolve(); };
    native.pause = function () { this._playing = false; };
    Object.defineProperty(native, 'paused', { get() { return !this._playing; } });
    const original = native.play;
    window.eval('(' + installMediaHold.toString() + ')()');
    const audio = window.document.createElement('audio');
    audio.autoplay = true;
    window.document.body.append(audio);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(audio.autoplay, false);
    await assert.rejects(audio.play(), { name: 'NotAllowedError' });
    audio.muted = true;
    await audio.play();
    assert.equal(audio.paused, false);
    audio.muted = false;
    assert.equal(audio.paused, true);
    userActivation.hasBeenActive = true;
    await audio.play();
    assert.equal(native.play, original);
    assert.equal(audio.paused, false);
  } finally { window.close(); }
});
