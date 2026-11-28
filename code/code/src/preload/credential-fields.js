'use strict';

// This runs in an isolated top-level preload, not in page script. Never
// inspect child frames or accept CSS selectors supplied by the website.
function visibleInput(input) {
  const view = input.ownerDocument.defaultView;
  if (!input.isConnected || input.disabled || input.readOnly ||
      input.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  for (let el = input; el && el !== input.ownerDocument.documentElement; el = el.parentElement) {
    const css = view.getComputedStyle(el);
    if (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse') return false;
  }
  return true;
}

function token(input, value) {
  return String(input.autocomplete || '').toLowerCase().split(/\s+/).includes(value);
}

function loginFields(doc, preferred = null) {
  const entries = [...doc.querySelectorAll('input[type="password"]')].slice(0, 20);
  const active = entries.filter(visibleInput);
  const inspectedForm = preferred?.tagName === 'FORM' ? preferred : preferred?.form;
  const scope = inspectedForm || (active.length === 1 ? active[0].form : null);
  // Automatically treat only one current-password input as a login. Avoid
  // overwriting new-password, confirmation, or password-reset fields.
  const candidates = scope ? active.filter(input => input.form === scope) : active;
  if (candidates.length !== 1) return null;
  const password = candidates[0];
  if (token(password, 'new-password') || token(password, 'one-time-code')) return null;
  if (inspectedForm && password.form !== inspectedForm) return null;

  // Explicit username/email candidates only; do not fill search, payment,
  // or arbitrary text controls near a password manager prompt.
  const inputs = scope ? Array.from(scope.elements) : [...doc.querySelectorAll('input')];
  const ids = inputs.filter(el => el.tagName === 'INPUT' && el !== password &&
    ['text', 'email', 'tel'].includes(el.type) && visibleInput(el));
  const username = ids.find(el => token(el, 'username')) ||
    ids.find(el => (el.type === 'email' || token(el, 'email')) && !token(el, 'one-time-code')) ||
    ids.find(el => /(?:^|[-_])(?:user(?:name)?|login|email)(?:$|[-_])/i.test(el.name || el.id)) || null;
  return { form: password.form, password, username };
}

function hasSameOriginAction(fields, url, submitter = null) {
  try {
    const here = new URL(url);
    const doc = fields.form?.ownerDocument || fields.password.ownerDocument;
    const resolveFrom = doc.baseURI || here.href;
    const matches = action => {
      const dest = action ? new URL(action, resolveFrom) : here;
      return dest.origin === here.origin && !dest.username && !dest.password;
    };
    if (submitter?.hasAttribute('formaction')) return matches(submitter.getAttribute('formaction'));
    if (!matches(fields.form?.getAttribute('action'))) return false;
    if (submitter || !fields.form) return true;
    // Autofill happens before a submit button has been chosen. An associated
    // submitter can even sit outside the form and override its destination.
    const alternatives = doc.querySelectorAll('[formaction]');
    if (alternatives.length > 40) return false;
    return [...alternatives].every(el => el.disabled || el.form !== fields.form ||
      !(['BUTTON', 'INPUT'].includes(el.tagName) && ['submit', 'image'].includes(el.type)) ||
      matches(el.getAttribute('formaction')));
  } catch { return false; }
}

function rendered(el) {
  if (!visibleInput(el)) return false;
  const { width, height } = el.getBoundingClientRect();
  if (width < 4 || height < 4) return false;
  for (let parent = el; parent; parent = parent.parentElement) {
    if (parent.ownerDocument.defaultView.getComputedStyle(parent).opacity === '0') return false;
  }
  return true;
}

function safeCredentialForm(fields, url) {
  const form = fields?.form;
  if (!form || !hasSameOriginAction(fields, url)) return false;
  const basicMethod = form.getAttribute('method');
  const basicTarget = form.getAttribute('target') ?? form.ownerDocument.querySelector('base[target]')?.getAttribute('target');
  const safe = (method, target) => method?.toLowerCase() === 'post' && (!target || target.toLowerCase() === '_self');
  if (!safe(basicMethod, basicTarget)) return false;
  const alternatives = form.ownerDocument.querySelectorAll('[formmethod], [formtarget]');
  return alternatives.length <= 40 && [...alternatives].every(el => el.disabled || el.form !== form ||
    !(['BUTTON', 'INPUT'].includes(el.tagName) && ['submit', 'image'].includes(el.type)) ||
    safe(el.getAttribute('formmethod') ?? basicMethod, el.getAttribute('formtarget') ?? basicTarget));
}

function canChooseLogin(fields, url) {
  return Boolean(fields?.username && fields?.password && rendered(fields.username) &&
    rendered(fields.password) && safeCredentialForm(fields, url));
}

function actionFor(form, url, submitter = null) {
  try {
    const action = submitter?.getAttribute('formaction') ?? form.getAttribute('action');
    return action ? new URL(action, form.ownerDocument.baseURI).href : url;
  } catch { return null; }
}

function stepField(input, url) {
  const form = input?.form;
  if (!form || !rendered(input) || form.elements.length > 32 || !safeCredentialForm({ form }, url)) return null;
  const entries = Array.from(form.elements);
  const submitters = entries.filter(el => ['BUTTON', 'INPUT'].includes(el.tagName) && el.type === 'submit' && !el.disabled);
  if (!submitters.length || entries.some(el => el !== input && el.tagName !== 'BUTTON' &&
      !(el.tagName === 'INPUT' && ['hidden', 'submit'].includes(el.type)))) return null;
  const doc = input.ownerDocument;
  const signIn = text => /^(?:sign[ -]?in|log[ -]?in)(?:\s+to\s+.{1,80})?$/i.test(String(text ?? '').trim());
  const heading = form.querySelector('h1, h2, [role="heading"]') ||
    form.closest('main, [role="main"]')?.querySelector('h1, h2, [role="heading"]') ||
    doc.querySelector('h1');
  const labelId = form.getAttribute('aria-labelledby');
  const label = labelId && doc.getElementById(labelId);
  if (!signIn(form.getAttribute('aria-label')) && !signIn(label?.textContent) && !signIn(heading?.textContent)) return null;
  if (!submitters.every(el => {
    const text = el.getAttribute('aria-label') || (el.tagName === 'INPUT' ? el.value : el.textContent);
    return signIn(text) || /^(?:continue|next)$/i.test(String(text ?? '').trim());
  })) return null;
  if (['email', 'text'].includes(input.type) && token(input, 'username') &&
      !token(input, 'one-time-code') && !entries.some(el => el !== input && token(el, 'username'))) return 'identifier';
  if (input.type === 'password' && token(input, 'current-password') &&
      !token(input, 'new-password') && !entries.some(el => token(el, 'username'))) return 'password';
  return null;
}

function fillInput(input, value) {
  const view = input.ownerDocument.defaultView;
  const setter = Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype, 'value')?.set;
  if (!setter || !input.isConnected || input.value) return false;
  setter.call(input, value);
  input.dispatchEvent(new view.Event('input', { bubbles: true, composed: true }));
  input.dispatchEvent(new view.Event('change', { bubbles: true }));
  return input.value === value;
}

function fillEmpty(fields, record, recheck = null) {
  if (!fields || !record || typeof record.password !== 'string' ||
      typeof record.username !== 'string' || !record.password || fields.password.value) return false;
  if (fields.username && fields.username.value && fields.username.value !== record.username) return false;
  if (fields.username && record.username && !fields.username.value) fillInput(fields.username, record.username);
  // The first event may have replaced/changed the form. Re-check origin
  // and active inputs before inserting a secret, rather than forcing focus.
  if (!visibleInput(fields.password) ||
      !hasSameOriginAction(fields, fields.password.ownerDocument.location.href) || (recheck && !recheck())) return false;
  if (fields.username && (!fields.username.isConnected ||
      (fields.username.value && fields.username.value !== record.username))) return false;
  return fillInput(fields.password, record.password);
}

module.exports = { loginFields, hasSameOriginAction, canChooseLogin, actionFor, stepField, fillInput, fillEmpty };
