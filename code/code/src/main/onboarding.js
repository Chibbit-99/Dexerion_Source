'use strict';

const { appearancePatch } = require('./appearance');
const TOUR_URL = 'dexerion://onboarding';
const TOOL_IDS = Object.freeze(['timer', 'notes', 'calculator']);

function needsOnboarding(settings) {
  return settings?.onboardingDecision !== 'skipped' && settings?.onboardingDecision !== 'finished';
}

function isOnboardingUrl(url) {
  return /^dexerion:\/\/onboarding(?:[/?#]|$)/i.test(String(url || ''));
}

function tourToolPatch(patch) {
  const tools = {};
  for (const id of TOOL_IDS) {
    if (['off', 'inline', 'popup'].includes(patch?.[id])) tools[id] = patch[id];
  }
  return tools;
}

function onboardingPatch(action, input) {
  if (action === 'skip') return { decision: 'skipped', appearance: {}, tools: {} };
  if (action !== 'finish') throw new Error('Unknown setup action');
  return {
    decision: 'finished',
    appearance: appearancePatch(input?.appearance),
    tools: tourToolPatch(input?.tools),
  };
}

module.exports = { TOUR_URL, needsOnboarding, isOnboardingUrl, tourToolPatch, onboardingPatch };
