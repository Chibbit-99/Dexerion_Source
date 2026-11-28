'use strict';

const DEFAULT_THEME = 'dark';
const DEFAULT_ACCENT = '#35c4ff';

function appearancePatch(input) {
  const patch = {};
  if (input?.theme === 'dark' || input?.theme === 'light') patch.theme = input.theme;
  if (typeof input?.accent === 'string' && /^#[0-9a-f]{6}$/i.test(input.accent)) patch.accent = input.accent.toLowerCase();
  return patch;
}

module.exports = { DEFAULT_THEME, DEFAULT_ACCENT, appearancePatch };
