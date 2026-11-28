'use strict';

const OPTIONS = Object.freeze({
  theme: Object.freeze(['system', 'light', 'dark']),
  size: Object.freeze(['small', 'medium', 'large', 'larger']),
  spacing: Object.freeze(['tight', 'normal', 'relaxed']),
  width: Object.freeze(['narrow', 'medium', 'wide']),
});
const DEFAULTS = Object.freeze({ theme: 'system', size: 'medium', spacing: 'normal', width: 'medium' });

function readerAppearance(input) {
  const output = { ...DEFAULTS };
  for (const [key, options] of Object.entries(OPTIONS)) {
    if (options.includes(input?.[key])) output[key] = input[key];
  }
  return output;
}

function readerPatch(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const keys = Object.keys(input);
  const key = keys[0];
  if (keys.length !== 1 || !Object.hasOwn(OPTIONS, key) || !OPTIONS[key].includes(input[key])) return null;
  return { [key]: input[key] };
}

function readerSurface(input, systemDark = false) {
  const options = readerAppearance(input);
  return { ...options, palette: options.theme === 'system' ? (systemDark ? 'dark' : 'light') : options.theme };
}

module.exports = { OPTIONS, DEFAULTS, readerAppearance, readerPatch, readerSurface };
