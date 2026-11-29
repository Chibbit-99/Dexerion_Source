'use strict';

// Electron allows a single native listener per WebRequest event. Normal
// browser features share this read-only listener, rather than replacing or
// unregistering each other's handlers. Keep the permanent private/session
// policy unchanged: enable only sessions with an existing native request guard.
function createMainFrameResponses() {
  const enabled = new WeakSet();
  const slots = new WeakMap();
  function enable(session) { enabled.add(session); }
  function subscribe(session, receive) {
    if (!enabled.has(session)) return null;
    let slot = slots.get(session);
    if (!slot) {
      slot = new Set();
      try {
        session.webRequest.onResponseStarted({ urls: ['http://*/*', 'https://*/*'], types: ['mainFrame'] }, details => {
          for (const handler of slot) {
            try { handler(details); } catch {}
          }
        });
      } catch { return null; }
      slots.set(session, slot);
    }
    const consumer = details => receive(details);
    slot.add(consumer);
    return () => {
      if (!slot.delete(consumer) || slot.size || slots.get(session) !== slot) return;
      slots.delete(session);
      try { session.webRequest.onResponseStarted(null); } catch {}
    };
  }
  return { enable, subscribe };
}

module.exports = { createMainFrameResponses };
