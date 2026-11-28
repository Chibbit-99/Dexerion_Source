'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { loginFields, hasSameOriginAction, canChooseLogin, fillEmpty } = require('../../code/src/preload/credential-fields');
const create = markup => new JSDOM(markup, { url: 'https://example.test/signin' }).window.document;
const hint = { username: 'hello@example.test', password: 'demo only' };

test('choose a visible same-origin login, not a signup or reset form', () => {
  let doc = create('<form><input autocomplete="username"><input type="password"></form><input type="password" hidden>');
  assert.equal(loginFields(doc).username.autocomplete, 'username');
  assert.equal(hasSameOriginAction(loginFields(doc), doc.location.href), true);
  for (const markup of [
    '<form><input type="password" autocomplete="new-password"></form>',
    '<form><input type="password"><input type="password"></form>',
    '<div style="display:none"><input type="password"></div>',
  ]) {
    doc = create(markup);
    assert.equal(loginFields(doc), null);
  }
});

test('form actions match exact origin, including base URLs and submit button overrides', () => {
  const doc = create('<base href="https://elsewhere.test/"><form action="login"><input type="password"><button formaction="https://example.test:8443/">Send</button></form>');
  const f = loginFields(doc);
  assert.equal(hasSameOriginAction(f, doc.location.href), false);
  assert.equal(hasSameOriginAction(f, doc.location.href, doc.querySelector('button')), false);
  f.form.action = 'https://example.test/login';
  assert.equal(hasSameOriginAction(f, doc.location.href), false);
  doc.querySelector('button').disabled = true;
  assert.equal(hasSameOriginAction(f, doc.location.href), true);
});

test('fill waits for an exact typed username and never overwrites the user or shifts focus', () => {
  const doc = create('<input autofocus id="search"><form><input type="email" value="different@example.test"><input type="password"></form>');
  const f = loginFields(doc);
  doc.querySelector('#search').focus();
  assert.equal(fillEmpty(f, hint), false);
  assert.equal(f.password.value, '');
  f.username.value = hint.username;
  assert.equal(fillEmpty(f, hint), true);
  assert.equal(f.password.value, hint.password);
  assert.equal(doc.activeElement.id, 'search');
  assert.equal(fillEmpty(f, { ...hint, password: 'replacement' }), false);
});

test('a username event that changes form destination does not fill the password', () => {
  const doc = create('<form><input type="email"><input type="password"></form>');
  const fields = loginFields(doc);
  fields.username.addEventListener('input', () => { fields.form.action = 'https://other.test/'; });
  assert.equal(fillEmpty(fields, hint), false);
  assert.equal(fields.password.value, '');
});

test('an ambiguous login chooser is limited to rendered same-frame POST forms', () => {
  const doc = create('<form method="post"><input type="email"><input type="password"><button>Send</button></form>');
  const f = loginFields(doc);
  const button = doc.querySelector('button');
  for (const field of [f.username, f.password]) field.getBoundingClientRect = () => ({ width: 100, height: 20 });
  const check = () => canChooseLogin(f, doc.location.href);
  assert.equal(check(), true);
  for (const [el, attr, value] of [
    [f.form, 'method', 'get'], [button, 'formmethod', 'get'], [button, 'formtarget', '_blank'],
    [button, 'formaction', 'https://example.test:8443/signin'], [f.username, 'style', 'opacity: 0'],
  ]) {
    const old = el.getAttribute(attr);
    el.setAttribute(attr, value);
    assert.equal(check(), false, attr);
    if (old === null) el.removeAttribute(attr); else el.setAttribute(attr, old);
  }
  f.password.getBoundingClientRect = () => ({ width: 0, height: 0 });
  assert.equal(check(), false);
});

test('ambiguous fill rechecks the exact form after inserting the username', () => {
  const doc = create('<form method="post"><input type="email"><input type="password"></form>');
  const f = loginFields(doc);
  for (const field of [f.username, f.password]) field.getBoundingClientRect = () => ({ width: 100, height: 20 });
  f.username.addEventListener('input', () => { f.form.method = 'get'; });
  assert.equal(fillEmpty(f, hint, () => canChooseLogin(f, doc.location.href)), false);
  assert.equal(f.password.value, '');
});

test('two-step choices require unambiguous, rendered, same-origin POST sign-in forms', () => {
  const { stepField, actionFor, fillInput } = require('../../code/src/preload/credential-fields');
  const inspect = (input, attributes = '', heading = 'Sign in', button = '<button>Continue</button>', extra = '') => {
    const doc = create('<main><h1>' + heading + '</h1><form method="post" action="/step" ' + attributes + '>' +
      input + extra + button + '</form></main>');
    const el = doc.querySelector('input');
    el.getBoundingClientRect = () => ({ width: 120, height: 24 });
    return [stepField(el, doc.location.href), el];
  };
  const username = '<input name="email" autocomplete="username" type="email">';
  const password = '<input name="pass" autocomplete="current-password" type="password">';
  const [mode, field] = inspect(username, '', 'Sign in to Dexerion');
  assert.equal(mode, 'identifier');
  assert.equal(actionFor(field.form, field.ownerDocument.location.href), 'https://example.test/step');
  assert.equal(inspect(password)[0], 'password');
  assert.equal(fillInput(field, hint.username), true);
  assert.equal(fillInput(field, 'no overwrite'), false);
  for (const test of [
    [username, '', 'Newsletter'],
    [username, '', 'Sign in', '<button>Subscribe</button>'],
    [username, '', 'Sign in', '<button formaction="https://other.test/">Continue</button>'],
    [username, '', 'Sign in', '<button formmethod="get">Continue</button>'],
    [username, '', 'Sign in', '<button formtarget="_blank">Continue</button>'],
    [username, '', 'Sign in', '<button>Continue</button>', password],
    [password, '', 'Sign in', '<button>Continue</button>', '<input type="hidden" autocomplete="username" value="someone else">'],
    ['<input type="email" autocomplete="email">'],
    ['<input type="password" autocomplete="new-password">'],
    ['<input type="password" autocomplete="current-password" style="opacity:0">'],
  ]) assert.equal(inspect(...test)[0], null, test[0]);
});
