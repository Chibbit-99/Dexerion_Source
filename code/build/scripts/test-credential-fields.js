'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { loginFields, hasSameOriginAction, fillEmpty } = require('../../code/src/preload/credential-fields');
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
