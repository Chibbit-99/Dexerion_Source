'use strict';

// Parse Netscape bookmark transfers as text, never as a live HTML document.
// The scanner is linear, quoted attributes stay inside their tag, and both
// the file size and the retained shape have explicit limits.
const { MAX_DEPTH, MAX_FOLDERS, MAX_NAME } = require('../../assets/bookmark-tree');
const BOOKMARK_FILE_LIMIT = 10 * 1024 * 1024;
const BOOKMARK_LIMIT = 20000;
const TOKEN_LIMIT = 350000, TEXT_LIMIT = 16384, ATTRIBUTE_LIMIT = 32768, RAW_LINK_LIMIT = 50000;
const whitespace = c => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';
const alpha = c => c && /[A-Za-z]/.test(c);
const wantedAttrs = new Set(['href', 'personal_toolbar_folder', 'unfiled_bookmarks_folder']);
const rawNames = new Set(['script', 'style', 'iframe', 'textarea', 'xmp']);
const inertNames = new Set(['template', 'noscript', 'object', 'svg', 'math']);
const rawEnds = new Map([...rawNames].map(name => [name, new RegExp('</' + name + '(?=[\\s/>])', 'gi')]));

function decode(input) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, key) => {
    if (key[0] !== '#') return Object.hasOwn(entities, key.toLowerCase()) ? entities[key.toLowerCase()] : all;
    const hex = key[1].toLowerCase() === 'x';
    const value = Number.parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
    return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : '\uFFFD';
  });
}

function tagAt(input, at) {
  let cursor = at + 1;
  const closing = input[cursor] === '/';
  if (closing) cursor += 1;
  const start = cursor;
  if (!alpha(input[cursor]) && input[cursor] !== '!' && input[cursor] !== '?') return null;
  while (cursor < input.length && !whitespace(input[cursor]) && input[cursor] !== '>' && input[cursor] !== '/') cursor += 1;
  // Do not allocate an unbounded pseudo-name on malformed input.
  const name = cursor - start <= 32 ? input.slice(start, cursor).toLowerCase() : '';
  const attrsAt = cursor;
  let quote = '';
  for (; cursor < input.length; cursor += 1) {
    const c = input[cursor];
    if (quote) { if (c === quote) quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '>') return { name, closing, attrsAt, attrsEnd: cursor, end: cursor + 1 };
  }
  return { name: '', closing, attrsAt, attrsEnd: cursor, end: cursor };
}

function attributes(input, { attrsAt, attrsEnd }) {
  const out = new Map();
  if (attrsEnd - attrsAt > ATTRIBUTE_LIMIT) return out;
  let i = attrsAt;
  while (i < attrsEnd) {
    while (i < attrsEnd && (whitespace(input[i]) || input[i] === '/')) i += 1;
    const start = i;
    while (i < attrsEnd && !whitespace(input[i]) && input[i] !== '=' && input[i] !== '/' &&
           input[i] !== '"' && input[i] !== "'" && input[i] !== '<') i += 1;
    if (start === i) { i += 1; continue; }
    const name = input.slice(start, i).toLowerCase();
    while (i < attrsEnd && whitespace(input[i])) i += 1;
    let value = '';
    if (input[i] === '=') {
      i += 1;
      while (i < attrsEnd && whitespace(input[i])) i += 1;
      const quote = input[i] === '"' || input[i] === "'" ? input[i++] : '';
      const valueStart = i;
      while (i < attrsEnd && (quote ? input[i] !== quote : !whitespace(input[i]))) i += 1;
      if (wantedAttrs.has(name)) {
        value = decode(input.slice(valueStart, i)).trim();
      }
      if (quote && i < attrsEnd) i += 1;
    }
    if (!out.has(name) && wantedAttrs.has(name)) out.set(name, value);
  }
  return out;
}

function parseBookmarkFile(input) {
  if (typeof input !== 'string' || Buffer.byteLength(input) > BOOKMARK_FILE_LIMIT) return null;
  const folders = [], links = [], lists = [], inert = [];
  let cursor = 0, tokens = 0, capture = null, pending = null;
  const append = (from, to) => {
    if (capture && !inert.length && capture.text.length < TEXT_LIMIT) {
      capture.text += input.slice(from, Math.min(to, from + TEXT_LIMIT - capture.text.length));
    }
  };
  while (cursor < input.length) {
    if (++tokens > TOKEN_LIMIT) return null;
    const at = input.indexOf('<', cursor);
    if (at < 0) break;
    append(cursor, at);
    if (input.startsWith('<!--', at)) {
      const end = input.indexOf('-->', at + 4);
      cursor = end < 0 ? input.length : end + 3;
      continue;
    }
    const tag = tagAt(input, at);
    if (!tag) { append(at, at + 1); cursor = at + 1; continue; }
    cursor = tag.end;
    const { name, closing } = tag;
    if (!closing && name === 'plaintext') break;
    if (!closing && rawNames.has(name)) {
      const endTag = rawEnds.get(name);
      endTag.lastIndex = cursor;
      const match = endTag.exec(input);
      cursor = match ? tagAt(input, match.index).end : input.length;
      continue;
    }
    if (inert.length || inertNames.has(name)) {
      if (!closing && inertNames.has(name)) {
        if (inert.length >= MAX_DEPTH) return null;
        inert.push(name);
      } else if (closing && inert.at(-1) === name) inert.pop();
      continue;
    }
    if (name === 'a' || name === 'h3') {
      if (!closing) {
        if (name === 'a') pending = null;
        capture = { name, text: '', attrs: attributes(input, tag) };
      } else if (capture?.name === name) {
        const label = decode(capture.text).trim();
        const parent = lists.at(-1) ?? null;
        if (name === 'h3') {
          const root = /^true$/i.test(capture.attrs.get('personal_toolbar_folder') || '') ? 'bar'
            : /^true$/i.test(capture.attrs.get('unfiled_bookmarks_folder') || '') ? 'other' : null;
          const name = label.replace(/[\u0000-\u001f\u007f]+/g, ' ').normalize('NFC').trim().slice(0, MAX_NAME) || 'Folder';
          pending = { name, root, parent };
        } else if (capture.attrs.get('href')) {
          if (links.length >= RAW_LINK_LIMIT) return null;
          links.push({ href: capture.attrs.get('href'), title: label.slice(0, 500), parent });
        }
        capture = null;
      }
    } else if (name === 'dl') {
      capture = null;
      if (closing) lists.pop();
      else if (pending) {
        if (folders.length >= MAX_FOLDERS + 4) return null; // system wrappers don't count toward the stored limit
        lists.push(folders.push(pending) - 1);
      } else lists.push(lists.at(-1) ?? null);
      if (lists.length > MAX_DEPTH + 4) return null;
      pending = null;
    } else if (name === 'dt' && !closing) {
      capture = null;
      pending = null;
    }
  }
  const top = folders.filter(f => f.parent === null);
  // Dexerion's older exporter wrote exactly these two unmarked wrappers.
  // Do not flatten an ordinary, similarly named user folder by name alone.
  if (top.length === 2 && !top.some(f => f.root) && !links.some(b => b.parent === null) &&
      top[0].name === 'Bookmarks bar' && top[1].name === 'Other bookmarks') {
    top[0].root = 'bar';
    top[1].root = 'other';
  }
  return { folders, links };
}

module.exports = { parseBookmarkFile, BOOKMARK_FILE_LIMIT, BOOKMARK_LIMIT };
