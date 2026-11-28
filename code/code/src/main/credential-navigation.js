'use strict';

const { credentialOrigin } = require('./credential-vault');

function documentUrl(raw) {
  if (!credentialOrigin(raw)) return null;
  const url = new URL(raw);
  url.hash = '';
  return url.href;
}

// Only attribute a full document response to a recently submitted same-site
// POST. Its HTTP response and DOM are evidence, not proof of authentication;
// the browser still requires an explicit Save / Update gesture.
function beginCredentialSubmission(origin, input) {
  if (!input || typeof input.username !== 'string' || !input.username ||
      input.username.length > 512 || typeof input.password !== 'string' ||
      !input.password || input.password.length > 4096 || credentialOrigin(input.action) !== origin) return null;
  return { origin, username: input.username, password: input.password, next: documentUrl(input.action), phase: 'submission' };
}

function advanceCredentialSubmission(record, event, url, status) {
  if (!record || credentialOrigin(url) !== record.origin) return false;
  const here = documentUrl(url);
  if (event === 'start' && record.phase === 'submission' && here === record.next) {
    record.phase = 'loading';
  } else if (event === 'redirect' && record.phase === 'loading') {
    record.next = here;
  } else if (event === 'commit' && record.phase === 'loading' && here === record.next &&
      Number.isInteger(status) && status >= 200 && status < 300 && status !== 204 && status !== 205) {
    record.phase = 'document';
  } else return false;
  return true;
}

function eligibleCredentialDocument(record, url, state) {
  return Boolean(record?.phase === 'document' && record.next === documentUrl(url) &&
    state?.hasPasswordField === false && state?.hasAlert === false);
}

module.exports = { beginCredentialSubmission, advanceCredentialSubmission, eligibleCredentialDocument };
