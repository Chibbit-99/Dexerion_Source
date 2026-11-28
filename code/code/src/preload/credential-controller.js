'use strict';

const { loginFields, hasSameOriginAction, canChooseLogin, fillEmpty } = require('./credential-fields');

const ACTIVATION_TTL_MS = 2000;
const OBSERVE_MS = 8000;

// Instantiate only in the private preload of a real top-level tab. The
// document can see form values once filled, as it can with ordinary typing,
// but the bridge for requesting credential records is not exposed to it.
function installCredentialController(win, ipc) {
  const doc = win.document;
  const { protocol, hostname } = win.location;
  if (!doc || (protocol !== 'https:' &&
      (protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(hostname)))) return;
  const edited = new WeakSet();
  const filled = new WeakSet();
  let activeForm = null;
  let activeAt = 0;
  let timer = null;
  let observingUntil = 0;
  let observer;
  let requesting = false;
  let navEpoch = 0;
  let choice = null;

  function oncePageReady() {
    // A successful normal navigation is only a candidate. The main process
    // also correlates it to the submitting tab, origin and HTTP response.
    ipc.send('dex:credential-document-ready', {
      hasPasswordField: Boolean(doc.querySelector('input[type="password"]')),
      hasAlert: Boolean(doc.querySelector('form [role="alert"], form [aria-invalid="true"]')),
    });
  }
  function eligible(fields, target) {
    return fields && !fields.password.value && !edited.has(fields.password) &&
      !filled.has(fields.password) && (!target || target === fields.username || target === fields.password) &&
      hasSameOriginAction(fields, win.location.href);
  }
  function checkChoice(draft) {
    if (!draft || doc.hidden || draft.href !== win.location.href) return null;
    const current = loginFields(doc, draft.form);
    return current?.form === draft.form && current.username === draft.username && current.password === draft.password &&
      eligible(current) && canChooseLogin(current, draft.href) ? current : null;
  }
  function cancelChoice() {
    if (!choice) return;
    const { intent } = choice;
    choice = null;
    ipc.send('dex:credential-choice-cancel', intent);
  }
  function offerChoices(target, keyboard) {
    cancelChoice();
    const fields = loginFields(doc, target);
    if (doc.hidden || !eligible(fields, target) || !canChooseLogin(fields, win.location.href) || fields.username.value) return;
    const intent = win.crypto.randomUUID();
    choice = { ...fields, intent, href: win.location.href };
    ipc.send('dex:credential-choices', { intent, keyboard });
  }
  ipc.on('dex:credential-choice-check', (_event, intent) => {
    if (intent !== choice?.intent) return;
    const current = checkChoice(choice);
    // A website script can mutate the form after the bar opens. Wait for a
    // fresh isolated confirmation, so stale choices do not unlock a record.
    if (!current || current.username.value) { cancelChoice(); return; }
    ipc.send('dex:credential-choice-ready', intent);
  });
  ipc.on('dex:credential-choice-fill', (_event, intent, record) => {
    if (intent !== choice?.intent) return;
    const draft = choice;
    choice = null;
    const current = checkChoice(draft);
    if (!current || current.username.value) return;
    if (fillEmpty(current, record, () => Boolean(checkChoice(draft)))) filled.add(current.password);
  });
  ipc.on('dex:credential-choice-close', (_event, intent) => {
    if (choice?.intent === intent) choice = null;
  });
  async function autofill(preferred, target) {
    if (requesting || doc.hidden) return;
    const fields = loginFields(doc, preferred);
    if (!eligible(fields, target)) return;
    const epoch = navEpoch;
    const origin = win.location.origin;
    requesting = true;
    try {
      // The main process returns at most one credential. It can resolve an
      // exact username if typed; ambiguous matches are not filled silently.
      const candidate = await ipc.invoke('dex:credential-suggest', { username: fields.username?.value || '' });
      if (!candidate || epoch !== navEpoch || win.location.origin !== origin) return;
      const current = loginFields(doc, preferred);
      if (current?.password === fields.password && eligible(current, target) && fillEmpty(current, candidate)) {
        filled.add(current.password);
      }
    } catch {
      // The OS vault may be locked or the tab may have navigated away.
    } finally { requesting = false; }
  }
  function schedule() {
    if (timer) return;
    timer = win.setTimeout(() => {
      timer = null;
      if (Date.now() <= observingUntil) void autofill();
    }, 120);
  }
  function start() {
    oncePageReady();
    observeWhileMounting();
  }
  function observeWhileMounting() {
    observingUntil = Date.now() + OBSERVE_MS;
    schedule();
    if (!doc.documentElement || observer) return;
    observer = new win.MutationObserver(schedule);
    observer.observe(doc.documentElement, { childList: true, subtree: true });
    win.setTimeout(() => { observer?.disconnect(); observer = null; }, OBSERVE_MS);
  }

  doc.addEventListener('input', event => {
    if (!event.isTrusted || event.target?.tagName !== 'INPUT') return;
    cancelChoice();
    if (event.target.type === 'password') edited.add(event.target);
    else if (event.target.value) void autofill(event.target, event.target);
  }, true);
  doc.addEventListener('focusin', event => {
    if (event.isTrusted && event.target?.tagName === 'INPUT') void autofill(event.target, event.target);
  }, true);
  doc.addEventListener('click', event => {
    if (event.isTrusted) {
      if (event.target?.tagName === 'INPUT') offerChoices(event.target, false);
      else cancelChoice();
    }
    const button = event.target?.closest?.('button,input[type="submit"],input[type="image"]');
    if (event.isTrusted && button?.form && ['submit', 'image'].includes(button.type)) {
      activeForm = button.form;
      activeAt = Date.now();
    }
  }, true);
  doc.addEventListener('keydown', event => {
    if (event.isTrusted && !event.isComposing && event.key === 'Escape') cancelChoice();
    if (event.isTrusted && !event.isComposing && event.key === 'ArrowDown' && event.altKey &&
        event.target?.tagName === 'INPUT') offerChoices(event.target, true);
    if (event.isTrusted && !event.isComposing && event.key === 'Enter' && event.target?.form) {
      activeForm = event.target.form;
      activeAt = Date.now();
    }
  }, true);
  doc.addEventListener('submit', event => {
    if (!event.isTrusted || event.target !== activeForm || Date.now() - activeAt > ACTIVATION_TTL_MS) return;
    activeForm = null;
    activeAt = 0;
    const fields = loginFields(doc, event.target);
    if (!fields || (!edited.has(fields.password) && !filled.has(fields.password)) ||
        !fields.password.value || !hasSameOriginAction(fields, win.location.href, event.submitter)) return;
    const submitter = event.submitter;
    const form = fields.form;
    const method = submitter?.getAttribute('formmethod') ?? form?.getAttribute('method');
    const target = submitter?.getAttribute('formtarget') ?? form?.getAttribute('target') ??
      doc.querySelector('base[target]')?.getAttribute('target');
    if (method?.toLowerCase() !== 'post' || (target && target.toLowerCase() !== '_self')) return;
    const action = submitter?.getAttribute('formaction') ?? form?.getAttribute('action');
    // This has not saved anything. Only a confirmed later document and an
    // explicit action in browser chrome can commit a credential to disk.
    ipc.send('dex:credential-submission', {
      action: action ? new URL(action, doc.baseURI).href : win.location.href,
      username: fields.username?.value || '',
      password: fields.password.value,
    });
  }, true);

  doc.addEventListener('visibilitychange', () => {
    if (!doc.hidden) observeWhileMounting();
    else cancelChoice();
  });
  win.addEventListener('pagehide', () => {
    cancelChoice();
    navEpoch++;
    activeForm = null;
    activeAt = 0;
    observer?.disconnect();
    if (timer) win.clearTimeout(timer);
    observer = null;
    timer = null;
  });
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}

module.exports = { installCredentialController };
