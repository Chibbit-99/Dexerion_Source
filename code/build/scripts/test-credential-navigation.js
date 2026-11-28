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
