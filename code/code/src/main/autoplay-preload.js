'use strict';

// Installed before site scripts in the main world of opted-in web documents.
// This is a browser preference, not a security boundary. It leaves the
// existing Electron preload and its isolation settings unchanged.
function installMediaHold() {
  if (!window.HTMLMediaElement || navigator.userActivation?.hasBeenActive) return;
  const proto = HTMLMediaElement.prototype;
  const play = Object.getOwnPropertyDescriptor(proto, 'play');
  const muted = Object.getOwnPropertyDescriptor(proto, 'muted');
  const volume = Object.getOwnPropertyDescriptor(proto, 'volume');
  const pause = proto.pause;
  const apply = Reflect.apply;
  const NativePromise = Promise;
  const NativeError = DOMException;
  const Mutation = MutationObserver;

  let released = false;

  function silent(media) {
    return apply(muted.get, media, []) || apply(volume.get, media, []) === 0;
  }
  function allow() {
    if (navigator.userActivation?.hasBeenActive) release();
    return released;
  }
  function holdPlay(...args) {
    if (!allow() && this instanceof HTMLMediaElement && !silent(this)) {
      return NativePromise.reject(new NativeError('This site needs a click or key press before playing audio.', 'NotAllowedError'));
    }
    return apply(play.value, this, args);
  }
  function holdUnmute(value) {
    if (!allow() && this instanceof HTMLMediaElement && !value && apply(volume.get, this, []) > 0 && !this.paused) {
      apply(pause, this, []);
    }
    apply(muted.set, this, [value]);
  }
  function holdVolume(value) {
    if (!allow() && this instanceof HTMLMediaElement && typeof value === 'number' && value > 0 && value <= 1 &&
      !apply(muted.get, this, []) && apply(volume.get, this, []) === 0 && !this.paused) {
      apply(pause, this, []);
    }
    apply(volume.set, this, [value]);
  }

  // Capture native controls/attribute autoplay too. Alongside the observer,
  // this catches browser-driven starts that don't call the JavaScript method.
  function observePlayback(event) {
    const media = event.target;
    if (!allow() && media instanceof HTMLMediaElement && !silent(media) && !media.paused) {
      apply(pause, media, []);
    }
  }
  function stripAudibleAutoplay(node) {
    if (node instanceof HTMLMediaElement && node.hasAttribute('autoplay') && !silent(node)) node.removeAttribute('autoplay');
  }
  const observer = new Mutation(records => {
    if (allow()) return;
    for (const record of records) {
      if (record.type === 'attributes') stripAudibleAutoplay(record.target);
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue;
        stripAudibleAutoplay(node);
        if (node.childElementCount) {
          for (const media of node.querySelectorAll('audio[autoplay],video[autoplay]')) stripAudibleAutoplay(media);
        }
      }
    }
  });
  const gestureEvents = ['pointerup', 'mousedown', 'touchend', 'keydown', 'click'];
  const playbackEvents = ['play', 'playing', 'volumechange'];
  function handleGesture(event) {
    if (event.isTrusted && navigator.userActivation?.hasBeenActive) release();
  }
  function release() {
    if (released) return;
    released = true;
    observer.disconnect();
    for (const type of gestureEvents) window.removeEventListener(type, handleGesture, true);
    for (const type of playbackEvents) document.removeEventListener(type, observePlayback, true);
    if (Object.getOwnPropertyDescriptor(proto, 'play')?.value === holdPlay) Object.defineProperty(proto, 'play', play);
    if (Object.getOwnPropertyDescriptor(proto, 'muted')?.set === holdUnmute) Object.defineProperty(proto, 'muted', muted);
    if (Object.getOwnPropertyDescriptor(proto, 'volume')?.set === holdVolume) Object.defineProperty(proto, 'volume', volume);
  }
  Object.defineProperty(proto, 'play', { ...play, value: holdPlay });
  Object.defineProperty(proto, 'muted', { ...muted, set: holdUnmute });
  Object.defineProperty(proto, 'volume', { ...volume, set: holdVolume });
  for (const type of gestureEvents) window.addEventListener(type, handleGesture, true);
  for (const type of playbackEvents) document.addEventListener(type, observePlayback, true);
  observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['autoplay'] });
}

if (typeof window === 'undefined') {
  module.exports = { installMediaHold };
} else if (process.isMainFrame && ['http:', 'https:'].includes(window.location.protocol)) {
  const { contextBridge, ipcRenderer } = require('electron');
  // Enabled only in sessions with an effective rule. The synchronous reply
  // is a single computed Boolean with no file/network IO, before site JS.
  if (ipcRenderer.sendSync('dex:autoplay-document-policy') === true) {
    contextBridge.executeInMainWorld({ func: installMediaHold });
  }
}
