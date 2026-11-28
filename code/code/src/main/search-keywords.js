'use strict';

const MAX_RULES = 40;
const MAX_TARGET = 2048;
const MAX_DRAFT = 2048;

// ASCII only, with an explicit ! marker at use time; never treat a hostname
// or the first word of a normal search as a keyword.
function keywordName(raw) {
  if (typeof raw !== 'string' || raw.length > 80) return null;
  const keyword = raw.trim();
  return /^[A-Za-z][A-Za-z0-9-]{0,23}$/.test(keyword) ? keyword.toLowerCase() : null;
}

function destination(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_TARGET || /[\\\s\x00-\x1f\x7f]/.test(raw) ||
      !/^https?:\/\/[^/]/i.test(raw)) return null;
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.hostname.includes('*')) return null;
    const allowed = url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
    return allowed && url.href.length <= MAX_TARGET ? url : null;
  } catch { return null; }
}

function validateKeywordRule(input) {
  const keyword = keywordName(input?.keyword);
  const kind = input?.kind;
  const url = destination(input?.target);
  if (!keyword || !url || !['search', 'open'].includes(kind)) return null;
  const matches = url.href.match(/%s/g)?.length || 0;
  if (kind === 'open' && matches) return null;
  if (kind === 'search') {
    // Only an entire parameter value may vary. In particular, no path,
    // fragment, credentials, port, hostname or query key can be expanded.
    const parameters = url.search.slice(1).split('&');
    const slot = parameters.find(pair => /^[a-zA-Z0-9_.~-]{1,80}=%s$/.test(pair));
    if (url.hash || matches !== 1 || !slot || url.searchParams.getAll(slot.slice(0, -3)).length !== 1) return null;
  }
  return { keyword, kind, target: url.href };
}

function readKeywordRules(list) {
  const out = new Map();
  if (!Array.isArray(list)) return out;
  for (const entry of list.slice(0, MAX_RULES)) {
    const rule = validateKeywordRule(entry);
    if (rule && !out.has(rule.keyword)) out.set(rule.keyword, rule);
  }
  return out;
}

function changeKeywordRules(before, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Invalid shortcut.');
  const next = new Map(before);
  if (patch.action === 'remove') {
    const keyword = keywordName(patch.keyword);
    if (!keyword || !next.delete(keyword)) throw new Error('That shortcut no longer exists.');
    return next;
  }
  if (patch.action !== 'save') throw new Error('Invalid shortcut.');
  const rule = validateKeywordRule(patch);
  if (!rule) throw new Error('Use a keyword like docs and a valid HTTPS address. Search shortcuts require one whole query value like ?q=%s.');
  const previous = patch.previous === null ? null : keywordName(patch.previous);
  if (patch.previous !== null && (!previous || !next.has(previous))) throw new Error('That shortcut changed. Reload Settings.');
  if (next.has(rule.keyword) && rule.keyword !== previous) throw new Error('That keyword is already in use.');
  if (previous) next.delete(previous);
  next.set(rule.keyword, rule);
  if (next.size > MAX_RULES) throw new Error('You can save up to ' + MAX_RULES + ' shortcuts.');
  return next;
}

function resolveKeywordInput(raw, rules) {
  if (typeof raw !== 'string' || !rules?.size) return null;
  const text = raw.trim();
  // Exactly one bookmark token, or a search token followed by ASCII spaces
  // and a real query. Do not accept another delimiter, a prefix match or an arbitrary URL.
  const match = /^!([a-z][a-z0-9-]{0,23})(?: +(\S.*))?$/i.exec(text);
  if (!match) return null;
  const rule = rules.get(match[1].toLowerCase());
  const query = match[2];
  if (!rule || (rule.kind === 'open' ? Boolean(query) : !query)) return null;
  if (text.length > MAX_DRAFT) return { error: 'That shortcut search is too long.' };
  try {
    const original = new URL(rule.target);
    const url = rule.kind === 'search'
      ? new URL(rule.target.replace('%s', encodeURIComponent(query))) : original;
    if (url.origin !== original.origin || url.username || url.password ||
        url.href.length > 8192) return { error: 'That shortcut search is too long.' };
    return { url: url.href, host: url.host, keyword: rule.keyword, kind: rule.kind, phrase: text };
  } catch { return { error: 'That shortcut search could not use these characters.' }; }
}

module.exports = { MAX_RULES, keywordName, validateKeywordRule, readKeywordRules, changeKeywordRules, resolveKeywordInput };
