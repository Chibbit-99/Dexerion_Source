'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { needsOnboarding, isOnboardingUrl, onboardingPatch } = require('../../code/src/main/onboarding');

test('the setup decision is independent of the daily welcome and accepts only scoped choices', () => {
  assert.equal(needsOnboarding(undefined), true);
  assert.equal(needsOnboarding({ welcomeFirstRunDone: true, welcomeDaily: false }), true);
  for (const onboardingDecision of ['finished', 'skipped']) assert.equal(needsOnboarding({ onboardingDecision }), false);
  assert.equal(isOnboardingUrl('dexerion://onboarding?replay=1'), true);
  assert.equal(isOnboardingUrl('dexerion://onboarding-preview'), false);
  assert.equal(isOnboardingUrl('https://dexerion.test/onboarding'), false);
  const choices = {
    appearance: { theme: 'light', accent: '#7451B3', welcomeDaily: true },
    tools: { timer: 'inline', calculator: 'off', clock: 'popup', notes: 'invalid' },
  };
  assert.deepEqual(onboardingPatch('finish', choices), {
    decision: 'finished', appearance: { theme: 'light', accent: '#7451b3' }, tools: { timer: 'inline', calculator: 'off' },
  });
  assert.deepEqual(onboardingPatch('skip', choices), { decision: 'skipped', appearance: {}, tools: {} });
  assert.throws(() => onboardingPatch('open', {}), /Unknown setup action/);
});

async function launchPage(invoke) {
  const { JSDOM } = require('jsdom');
  const page = path.resolve(__dirname, '../../code/src/renderer/pages/onboarding.html');
  const dom = new JSDOM(fs.readFileSync(page, 'utf8'), { url: 'https://fixture.invalid/', runScripts: 'outside-only' });
  dom.window.dexerion = { invoke };
  for (const script of dom.window.document.querySelectorAll('script:not([src])')) dom.window.eval(script.textContent);
  await new Promise(resolve => setImmediate(resolve));
  return dom;
}

test('the three-step page preserves existing choices, saves only edits, and moves focus', async () => {
  const calls = [];
  const dom = await launchPage(async (...args) => {
    calls.push(JSON.parse(JSON.stringify(args)));
    if (args[0] === 'dex:onboarding-state') {
      return { appearance: { theme: 'dark', accent: '#35c4ff' }, tools: { notes: 'popup' }, toolsAvailable: true };
    }
    return true;
  });
  try {
    const doc = dom.window.document;
    const $ = id => doc.getElementById(id);
    assert.equal(doc.documentElement.dataset.theme, 'dark');
    const light = doc.querySelector('[name=theme][value=light]');
    light.click();
    assert.equal(doc.documentElement.dataset.theme, 'light');
    $('tour-next').click();
    assert.equal(doc.activeElement.id, 'tools-title');
    assert.equal($('tour-notes').value, 'popup');
    assert.equal($('tour-timer').value, 'off');
    $('tour-timer').value = 'inline';
    $('tour-next').click();
    assert.equal(doc.activeElement.id, 'shortcuts-title');
    $('tour-back').click();
    assert.equal(doc.activeElement.id, 'tools-title');
    assert.equal($('tour-timer').value, 'inline');
    $('tour-next').click();
    $('tour-next').click();
    assert.deepEqual(calls.at(-1), ['dex:onboarding-complete', 'finish', { appearance: { theme: 'light' }, tools: { timer: 'inline' } }]);
  } finally { dom.window.close(); }
});

test('Skip never saves preview edits and stays available when choices cannot load', async () => {
  const calls = [];
  const dom = await launchPage(async (...args) => {
    calls.push(args);
    if (args[0] === 'dex:onboarding-state') throw new Error('unavailable');
    return true;
  });
  try {
    const doc = dom.window.document;
    assert.equal(doc.getElementById('tour-next').disabled, true);
    doc.getElementById('tour-skip').click();
    assert.deepEqual(calls.at(-1), ['dex:onboarding-complete', 'skip', null]);
  } finally { dom.window.close(); }
});
