'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { beginCredentialSubmission, advanceCredentialSubmission, eligibleCredentialDocument } =
  require('../../code/src/main/credential-navigation');

const origin = 'https://example.com';
const action = origin + '/submit';
const success = origin + '/account';
const clean = { hasPasswordField: false, hasAlert: false };
const submission = (extra = {}) => beginCredentialSubmission(origin, {
  username: 'test@example.com', password: 'fixture', action, ...extra,
});

test('a login candidate tracks one exact same-origin POST destination, redirect and clean successful document', () => {
  const rec = submission();
  assert.equal(eligibleCredentialDocument(rec, success, clean), false);
  assert.equal(advanceCredentialSubmission(rec, 'start', action + '#form'), true);
  assert.equal(advanceCredentialSubmission(rec, 'redirect', success), true);
  assert.equal(advanceCredentialSubmission(rec, 'commit', success, 200), true);
  assert.equal(eligibleCredentialDocument(rec, success, clean), true);
  assert.equal(eligibleCredentialDocument(rec, action, clean), false);
});

test('abandon any wrong route, external redirect, conflicting navigation or unsuccessful HTTP response', () => {
  assert.equal(submission({ action: 'https://example.com:8443/submit' }), null);
  assert.equal(submission({ username: '' }), null);
  assert.equal(advanceCredentialSubmission(submission(), 'start', action + '?other'), false);
  for (const status of [undefined, 204, 205, 302, 401, 500]) {
    const rec = submission();
    assert.equal(advanceCredentialSubmission(rec, 'start', action), true);
    assert.equal(advanceCredentialSubmission(rec, 'redirect', 'https://www.example.com/account'), false);
    assert.equal(advanceCredentialSubmission(rec, 'start', action), false);
    assert.equal(advanceCredentialSubmission(rec, 'commit', action, status), false);
    assert.equal(eligibleCredentialDocument(rec, action, clean), false);
  }
});

test('a still-present password field, failure alert or malformed page result never offers to save', () => {
  const rec = submission();
  advanceCredentialSubmission(rec, 'start', action);
  advanceCredentialSubmission(rec, 'commit', action, 200);
  for (const state of [null, {}, { ...clean, hasPasswordField: true }, { ...clean, hasAlert: true }]) {
    assert.equal(eligibleCredentialDocument(rec, action, state), false);
  }
});

const { stageIdentifier, advanceIdentifier, isIdentifierDestination } =
  require('../../code/src/main/credential-steps');

test('identifier requires a trusted-submit candidate, observed main-frame POST and successful exact same-origin commit', () => {
  const step = stageIdentifier(origin, action);
  assert.equal(isIdentifierDestination(step, success), false);
  assert.equal(advanceIdentifier(step, 'submit', action), true);
  assert.equal(advanceIdentifier(step, 'start', action), true);
  assert.equal(advanceIdentifier(step, 'request', action, { method: 'POST', id: 7 }), true);
  assert.equal(advanceIdentifier(step, 'redirect', success), true);
  assert.equal(advanceIdentifier(step, 'request', success, { method: 'GET', id: 7 }), true);
  assert.equal(advanceIdentifier(step, 'commit', success, 200), true);
  assert.equal(isIdentifierDestination(step, success), true);
  assert.equal(isIdentifierDestination(step, success + '?changed'), false);
});

test('identifier handoff fails on manual navigation, wrong method, origin, route, ID or unsuccessful response', () => {
  assert.equal(stageIdentifier(origin, 'http://example.com/submit'), null);
  assert.equal(stageIdentifier(origin, 'https://example.com:8443/submit'), null);
  assert.equal(advanceIdentifier(stageIdentifier(origin, action), 'start', action), false);
  for (const [event, url, detail] of [
    ['start', action + '?replaced'],
    ['request', action, { method: 'GET', id: 7 }],
    ['commit', action, 200],
  ]) {
    const step = stageIdentifier(origin, action);
    advanceIdentifier(step, 'submit', action);
    if (event !== 'start') advanceIdentifier(step, 'start', action);
    assert.equal(advanceIdentifier(step, event, url, detail), false);
  }
  for (const [event, url, detail] of [
    ['redirect', 'https://example.com:8443/next'],
    ['request', success, { method: 'GET', id: 8 }],
    ['commit', action, 401],
    ['commit', action, 204],
    ['commit', success, 200],
    ['start', action],
  ]) {
    const step = stageIdentifier(origin, action);
    advanceIdentifier(step, 'submit', action);
    advanceIdentifier(step, 'start', action);
    advanceIdentifier(step, 'request', action, { method: 'POST', id: 7 });
    assert.equal(advanceIdentifier(step, event, url, detail), false);
  }
});
