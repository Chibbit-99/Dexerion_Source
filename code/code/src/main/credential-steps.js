'use strict';

const { credentialOrigin } = require('./credential-vault');

function documentUrl(raw) {
  if (!credentialOrigin(raw)) return null;
  const url = new URL(raw);
  url.hash = '';
  return url.href;
}

function stageIdentifier(origin, action) {
  const next = documentUrl(action);
  if (!next || credentialOrigin(next) !== origin) return null;
  return { origin, next, phase: 'offered', requested: false, redirected: false };
}

// No carries from page scripts, clicks alone, same-document transitions,
// ordinary GET navigation, a failed response or a cross-origin redirect.
function advanceIdentifier(step, event, url, detail) {
  const here = documentUrl(url);
  if (!step || !here || credentialOrigin(here) !== step.origin) return false;
  if (event === 'submit' && step.phase === 'offered' && here === step.next) {
    step.phase = 'submitted';
  } else if (event === 'start' && step.phase === 'submitted' && here === step.next) {
    step.phase = 'loading';
  } else if (event === 'request' && ['submitted', 'loading'].includes(step.phase)) {
    if (!Number.isInteger(detail?.id) || (detail.initiatorOrigin && detail.initiatorOrigin !== step.origin)) return false;
    if (!step.requested && here === step.next && detail.method === 'POST') {
      step.requested = true;
      step.request = detail.id;
    } else if (!step.requested || step.request !== detail.id ||
        (detail.method !== 'GET' && detail.method !== 'POST')) return false;
  } else if (event === 'redirect' && step.phase === 'loading' && step.requested && !step.redirected) {
    step.next = here;
    step.redirected = true;
  } else if (event === 'commit' && step.phase === 'loading' && step.requested && here === step.next &&
      Number.isInteger(detail) && detail >= 200 && detail < 300 && detail !== 204 && detail !== 205) {
    step.phase = 'document';
  } else return false;
  return true;
}

function isIdentifierDestination(step, url) {
  return Boolean(step?.phase === 'document' && step.next === documentUrl(url));
}

module.exports = { stageIdentifier, advanceIdentifier, isIdentifierDestination };
