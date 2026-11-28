'use strict';

const { randomUUID } = require('node:crypto');

const JSON_WORLD = 1041;
const LIMITS = Object.freeze({ chars: 1024 * 1024, depth: 40, nodes: 5000 });
const VIEW_STYLE = `
  :host { all: initial; display: block; color-scheme: light dark; }
  .page { --paper:#f7f8fc; --ink:#212539; --line:#d9ddec; --accent:#5341af; --str:#176b4f; --literal:#9b4016;
    color: var(--ink); background:var(--paper); font:14px/1.55 ui-monospace,Consolas,monospace; }
  @media(prefers-color-scheme:dark) { .page { --paper:#181a26; --ink:#eceef8; --line:#383b53;
    --accent:#bfa8ff; --str:#82dfb4; --literal:#ffc18f; } }
  .toolbar { display:flex; flex-wrap:wrap; align-items:center; gap:6px; padding:8px 12px;
    border-bottom: 1px solid var(--line); font:14px system-ui,sans-serif; }
  .toolbar strong { margin-inline-end: 8px; }
  button { font:inherit; color:inherit; border:1px solid var(--line); background:transparent; border-radius:6px; padding:4px 8px; cursor:pointer; }
  button[aria-pressed=true] { color:var(--accent); border-color:var(--accent); }
  :focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .tree { padding:10px 12px 18px; overflow-wrap:anywhere; }
  .branch { margin-inline-start:1%; padding-inline-start:8px; border-inline-start:1px solid var(--line); }
  summary { cursor:pointer; }
  .key { color:var(--accent); }
  .string { color:var(--str); }
  .number,.literal { color:var(--literal); }
  .token { white-space:pre-wrap; unicode-bidi:isolate; }
  .more { margin:6px 0; }
  .hint { margin:0 0 8px; font:12px system-ui,sans-serif; }
  [hidden] { display:none !important; }
`;

// Keep source spans rather than JavaScript values: duplicate keys, original
// order, JSON escapes and large integers/negative zero must survive viewing.
function parseJsonTree(raw, limits) {
  if (raw.length > limits.chars) return { status: 'limit' };
  let at = 0, count = 0;
  const numberPattern = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;
  const hex = /[0-9a-fA-F]/;
  const invalid = {};
  const tooComplex = {};
  function whitespace() {
    let ch;
    while ((ch = raw.charCodeAt(at)) === 32 || ch === 9 || ch === 10 || ch === 13) at++;
  }
  function stringEnd() {
    if (raw[at++] !== '"') throw invalid;
    while (at < raw.length) {
      const code = raw.charCodeAt(at++);
      if (code === 34) return at;
      if (code < 32) throw invalid;
      if (code === 92) {
        const esc = raw[at++];
        if (esc === 'u') {
          for (let j = 0; j < 4; j++) if (at >= raw.length || !hex.test(raw[at++])) throw invalid;
        } else if (!esc || !'"\\/bfnrt'.includes(esc)) throw invalid;
      }
    }
    throw invalid;
  }
  function read(depth) {
    if (depth > limits.depth || ++count > limits.nodes) throw tooComplex;
    const from = at;
    const start = raw[at];
    if (start === '{' || start === '[') {
      const object = start === '{';
      const end = object ? '}' : ']';
      const entries = [];
      at++;
      whitespace();
      if (raw[at] !== end) {
        for (;;) {
          let key = null;
          if (object) {
            const first = at;
            key = [first, stringEnd()];
            whitespace();
            if (raw[at++] !== ':') throw invalid;
            whitespace();
          }
          entries.push({ key, value: read(depth + 1) });
          whitespace();
          if (raw[at] === end) break;
          if (raw[at++] !== ',') throw invalid;
          whitespace();
        }
      }
      at++;
      return { kind: object ? 'object' : 'array', from, to: at, entries };
    }
    let kind = 'literal';
    if (start === '"') {
      stringEnd();
      kind = 'string';
    } else if (raw.startsWith('true', at)) at += 4;
    else if (raw.startsWith('false', at)) at += 5;
    else if (raw.startsWith('null', at)) at += 4;
    else {
      numberPattern.lastIndex = at;
      if (!numberPattern.test(raw)) throw invalid;
      at = numberPattern.lastIndex;
      kind = 'number';
    }
    return { kind, from, to: at };
  }
  try {
    whitespace();
    const root = read(0);
    whitespace();
    return at === raw.length ? { status: 'ok', root } : { status: 'invalid' };
  } catch (reason) {
    return { status: reason === tooComplex ? 'limit' : 'invalid' };
  }
}

// Serialized below for a dedicated isolated world in the current native
// text document. There is deliberately no access to Electron APIs here.
function jsonDocumentAction(mode, expected, nonce, limits, style, parse) {
  const doc = document;
  if (location.href !== expected || window.self !== window.top ||
      doc.readyState !== 'complete' || !/^https?:$/.test(location.protocol) ||
      !/^(?:application|text)\/(?:json|[a-z0-9_.+-]+\+json)$/i.test(doc.contentType)) return 'unsupported';
  const existing = globalThis.dexJsonViewer;
  if (existing?.doc === doc && existing.host.isConnected) return 'shown';
  const pre = doc.body?.firstElementChild;
  if (pre?.tagName !== 'PRE' || pre.hidden || pre.childNodes.length > 4096) return 'unsupported';
  const formatter = pre.nextElementSibling;
  // Blink's documented JSONDocument puts its built-in Pretty print control
  // after the PRE in a user-agent shadow tree. Accept only this exact
  // native shape (or a plain PRE). Do not interact with its shadow content.
  if ((doc.body.childElementCount !== 1 || formatter) &&
      !(doc.body.childElementCount === 2 && formatter?.tagName === 'DIV' &&
        formatter.getAttribute('class') === 'json-formatter-container' &&
        formatter.attributes.length === 1 && formatter.childNodes.length === 0 &&
        !formatter.shadowRoot)) return 'unsupported';
  let chars = 0;
  for (const part of pre.childNodes) {
    if (part.nodeType !== 3) return 'unsupported';
    chars += part.length;
    if (chars > limits.chars) return 'limit';
  }
  if (mode === 'inspect') {
    globalThis.dexJsonCandidate = { doc, pre, formatter, nonce };
    return 'candidate';
  }
  const candidate = globalThis.dexJsonCandidate;
  globalThis.dexJsonCandidate = null;
  if (!candidate || candidate.doc !== doc || candidate.pre !== pre ||
      candidate.formatter !== formatter || candidate.nonce !== nonce) return 'changed';

  const raw = pre.textContent;
  const parsed = parse(raw, limits);
  if (parsed.status !== 'ok') return parsed.status;
  const element = (tag, css, text) => {
    const el = doc.createElement(tag);
    if (css) el.className = css;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const host = element('div');
  host.id = 'dexerion-json-tree';
  const shadow = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(style);
  shadow.adoptedStyleSheets = [sheet];
  const page = element('section', 'page');
  page.setAttribute('aria-label', 'JSON viewer');
  const toolbar = element('div', 'toolbar');
  const tree = element('div', 'tree');
  const treeButton = element('button', '', 'Tree');
  treeButton.id = 'tree';
  const rawButton = element('button', '', 'Raw');
  rawButton.id = 'raw';
  const originalButton = element('button', '', 'Original page');
  originalButton.id = 'original';
  toolbar.append(element('strong', '', 'JSON viewer'), treeButton, rawButton, originalButton);
  const span = (from, to, css) => {
    const preview = raw.slice(from, Math.min(to, from + 640));
    return element('span', 'token ' + css, preview + (to - from > 640 ? '…' : ''));
  };
  const label = (where, key) => {
    if (typeof key === 'number') where.append(element('span', 'key', key + ': '));
    else if (key) where.append(span(key[0], key[1], 'key'), doc.createTextNode(': '));
  };
  function node(value, key = null, expand = false) {
    if (!value.entries) {
      const line = element('div', 'row');
      label(line, key);
      line.append(span(value.from, value.to, value.kind));
      return line;
    }
    const fold = element('details');
    const summary = element('summary');
    const branch = element('div', 'branch');
    label(summary, key);
    const length = value.entries.length;
    const object = value.kind === 'object';
    summary.append(element('span', '', object ? '{ ' + length + ' keys }' : '[ ' + length + ' items ]'));
    fold.append(summary, branch);
    if (length) {
      let cursor = 0;
      const more = element('button', 'more');
      function batch() {
        const end = Math.min(cursor + 80, length);
        const fragment = doc.createDocumentFragment();
        for (; cursor < end; cursor++) {
          const child = value.entries[cursor];
          fragment.append(node(child.value, object ? child.key : cursor));
        }
        more.remove();
        branch.append(fragment);
        if (cursor < length) {
          more.textContent = 'Show ' + Math.min(80, length - cursor) + ' more';
          branch.append(more);
        }
      }
      more.onclick = () => batch();
      fold.addEventListener('toggle', () => { if (fold.open && cursor === 0) batch(); });
      if (expand) { fold.open = true; batch(); }
    }
    return fold;
  }
  tree.append(element('p', 'hint', 'Long values are shortened here. Raw shows the text Chromium was displaying.'), node(parsed.root, null, true));
  function view(pretty) {
    pre.hidden = pretty;
    tree.hidden = !pretty;
    treeButton.setAttribute('aria-pressed', String(pretty));
    rawButton.setAttribute('aria-pressed', String(!pretty));
  }
  treeButton.onclick = () => view(true);
  rawButton.onclick = () => view(false);
  originalButton.onclick = () => {
    pre.hidden = false;
    if (formatter) formatter.hidden = false;
    host.remove();
    globalThis.dexJsonViewer = null;
  };
  page.append(toolbar, tree);
  shadow.append(page);
  pre.before(host);
  if (formatter) formatter.hidden = true;
  view(true);
  globalThis.dexJsonViewer = { doc, host };
  return 'shown';
}

async function showJsonView(wc, isActive) {
  const source = wc.getURL();
  const frame = wc.mainFrame;
  if (!/^https?:\/\//i.test(source)) return { ok: false, error: 'Open a JSON response in this tab first.' };
  let changed = false;
  function started(event, _url, _inPlace, isMainFrame) {
    if (event?.isMainFrame ?? isMainFrame) changed = true;
  }
  // Both main-side frame checks and a renderer-local document nonce are
  // required. A same-URL replacement between asynchronous evaluations never
  // inherits the candidate from the previous document.
  const stillCurrent = () => !changed && !wc.isDestroyed() && !wc.isLoadingMainFrame() &&
    isActive() && wc.mainFrame === frame && frame?.parent === null && frame.url === source && wc.getURL() === source;
  const nonce = randomUUID();
  const run = (mode) => wc.executeJavaScriptInIsolatedWorld(JSON_WORLD, [{
    code: '(' + jsonDocumentAction.toString() + ')(' +
      [mode, source, nonce, LIMITS, mode === 'render' ? VIEW_STYLE : null].map(arg => JSON.stringify(arg)).join(',') +
      ',' + (mode === 'render' ? '(' + parseJsonTree.toString() + ')' : 'null') + ')',
  }]);
  const errors = {
    unsupported: 'Open a JSON response in this tab first.',
    invalid: 'This response is not valid JSON. The original is unchanged.',
    limit: 'This JSON is too large or nested for the tree. The original is unchanged.',
    changed: 'The active page changed or is still loading. Try again.',
  };
  wc.on('did-start-navigation', started);
  try {
    if (!stillCurrent()) return { ok: false, error: errors.changed };
    let result = await run('inspect');
    if (!stillCurrent()) return { ok: false, error: errors.changed };
    if (result === 'candidate') result = await run('render');
    if (!stillCurrent()) return { ok: false, error: errors.changed };
    return result === 'shown' ? { ok: true } : { ok: false, error: errors[result] || errors.unsupported };
  } catch {
    return { ok: false, error: 'JSON view could not open. The original is unchanged.' };
  } finally { wc.removeListener('did-start-navigation', started); }
}

module.exports = { LIMITS, parseJsonTree, showJsonView };
