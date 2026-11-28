// Pure helpers for the browser's reader, reading list and privacy controls.
const { randomUUID } = require('node:crypto');
const bookmarkTree = require('../../assets/bookmark-tree');

function webUrl(input) {
  if (typeof input !== 'string' || input.length > 8192) return null;
  try {
    const u = new URL(input);
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u : null;
  } catch { return null; }
}

const escapeHtml = text => String(text).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c]);

function readerDocument(source, article) {
  const url = webUrl(source);
  if (!url || !article || !Array.isArray(article.blocks)) return null;
  const allowed = new Set(['p', 'h2', 'h3', 'blockquote', 'pre', 'li']);
  const blocks = article.blocks.slice(0, 1400).map(b => {
    const tag = b && allowed.has(b.tag) ? b.tag : 'p';
    const text = b && typeof b.text === 'string' ? b.text.slice(0, 12000) : '';
    return text.trim() ? `<${tag === 'li' ? 'p' : tag}>${tag === 'li' ? '• ' : ''}${escapeHtml(text)}</${tag === 'li' ? 'p' : tag}>` : '';
  }).join('');
  if (!blocks) return null;
  const title = escapeHtml(String(article.title || url.hostname).slice(0, 500));
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>:root{color-scheme:light dark}body{margin:0;padding:2rem 1.25rem;font:1.2rem/1.7 Georgia,serif}main{max-width:67ch;margin:auto}h1,h2,h3{line-height:1.2}a{color:LinkText}pre{white-space:pre-wrap;overflow-wrap:anywhere}blockquote{border-inline-start:3px solid;padding-inline-start:1em;margin-inline:0}small{font-family:system-ui}</style>
<main><small>Reader view · <a href="${escapeHtml(url.href)}" rel="noreferrer">Open original on ${escapeHtml(url.hostname)}</a></small><h1>${title}</h1>${blocks}</main></html>`;
}

function changeReadingList(items, action, value, title, now = Date.now()) {
  const list = Array.isArray(items) ? items : [];
  if (action === 'add') {
    const url = webUrl(value);
    if (!url) return null;
    url.hash = '';
    if (list.some(item => item.url === url.href)) return list;
    if (list.length >= 2000) return null;
    return [{ id: randomUUID(), url: url.href, title: String(title || url.hostname).slice(0, 500), read: false, added: now }, ...list];
  }
  if (typeof value !== 'string' || !list.some(item => item.id === value)) return null;
  if (action === 'remove') return list.filter(item => item.id !== value);
  if (action === 'toggle') return list.map(item => item.id === value ? { ...item, read: !item.read } : item);
  return null;
}

const TRACKER_HOSTS = [
  'doubleclick.net', 'google-analytics.com', 'googletagmanager.com',
  'googlesyndication.com', 'googleadservices.com', 'scorecardresearch.com',
  'adnxs.com', 'taboola.com', 'outbrain.com', 'hotjar.com', 'segment.io',
  'demdex.net', 'adsrvr.org', 'criteo.com', 'criteo.net', 'quantserve.com',
];
const STRICT_HOSTS = ['clarity.ms', 'mixpanel.com', 'amplitude.com', 'mouseflow.com', 'sentry.io'];
const matchesHost = (host, suffix) => host === suffix || host.endsWith('.' + suffix);

function trackingDecision(details, prefs) {
  if (!['standard', 'strict'].includes(prefs.trackingMode) || details.resourceType === 'mainFrame') return false;
  const request = webUrl(details.url);
  const page = webUrl(details.pageUrl);
  if (!request || !page || request.hostname === page.hostname) return false;
  if (Array.isArray(prefs.trackingExceptions) && prefs.trackingExceptions.includes(page.hostname)) return false;
  const hosts = prefs.trackingMode === 'strict' ? TRACKER_HOSTS.concat(STRICT_HOSTS) : TRACKER_HOSTS;
  return hosts.some(host => matchesHost(request.hostname, host) && !matchesHost(page.hostname, host));
}

function httpsUpgrade(input, exceptions) {
  const url = webUrl(input);
  if (!url || url.protocol !== 'http:') return null;
  const host = url.hostname;
  if (host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(host)) return null;
  if (Array.isArray(exceptions) && exceptions.includes(host)) return null;
  url.protocol = 'https:';
  return url.href;
}

function normalizeHost(input) {
  const raw = typeof input === 'string' ? input.trim() : '';
  const url = webUrl(raw.includes('://') ? raw : 'https://' + raw);
  if (!url || !url.hostname || url.port || url.pathname !== '/' || url.search || url.hash) return null;
  return url.hostname;
}

const BOOKMARK_LIMIT = 20000;
const BOOKMARK_FILE_LIMIT = 10 * 1024 * 1024;
function decodeBookmarkText(input) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, key) => {
    if (key[0] !== '#') return entities[key.toLowerCase()] ?? all;
    const hex = key[1].toLowerCase() === 'x';
    const value = Number.parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
    return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : '\uFFFD';
  });
}

function importBookmarkHtml(input, existing, now = Date.now()) {
  if (typeof input !== 'string' || Buffer.byteLength(input) > BOOKMARK_FILE_LIMIT) return null;
  const out = [];
  const seen = new Set(existing);
  const clean = input.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|template|iframe)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
  for (const match of clean.matchAll(/<a\s+((?:"[^"]*"|'[^']*'|[^'">])*)>([^<]*)<\/a\s*>/gi)) {
    if (out.length >= BOOKMARK_LIMIT) break;
    // Tokenize attributes; don't match a fake href inside a quoted attribute.
    const attrs = match[1].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/g);
    let raw;
    for (const [, name, a, b, c] of attrs) if (name.toLowerCase() === 'href') { raw = a ?? b ?? c; break; }
    const url = raw && webUrl(decodeBookmarkText(raw));
    if (!url || seen.has(url.href)) continue;
    seen.add(url.href);
    const title = decodeBookmarkText(match[2]).trim().slice(0, 500) || url.hostname;
    out.push({ id: randomUUID(), title, url: url.href, at: now });
  }
  return out;
}

// Capture a window's tab metadata without loading its sleeping or restored tabs.
function bookmarkWindowTabs(bookmarks, tabs, now = Date.now()) {
  const seen = new Set(Object.values(bookmarks.roots).flat().map(row => webUrl(row?.url)?.href).filter(Boolean));
  const open = new Set();
  const entries = [];
  for (const tab of tabs) {
    const url = webUrl(tab?.url);
    if (!url || open.has(url.href)) continue;
    open.add(url.href);
    if (seen.has(url.href)) continue;
    const title = typeof tab.title === 'string' ? tab.title.trim().slice(0, 500) : '';
    entries.push({ id: randomUUID(), title: title || url.hostname, url: url.href, at: now });
  }
  const already = open.size - entries.length;
  if (!entries.length) return { added: 0, already };
  const tabFolders = Array.isArray(bookmarks.tabFolders) ? bookmarks.tabFolders : [];
  const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(now);
  const used = new Set(tabFolders.map(folder => folder?.name));
  const base = 'Tabs, ' + day;
  let name = base;
  for (let suffix = 2; used.has(name); suffix++) name = base + ' (' + suffix + ')';
  const folder = { id: randomUUID(), name };
  return {
    added: entries.length, already, name,
    bookmarks: {
      ...bookmarks,
      tabFolders: [folder, ...tabFolders],
      roots: { ...bookmarks.roots, other: [...entries.map(entry => ({ ...entry, tabFolderId: folder.id })), ...bookmarks.roots.other] },
    },
  };
}

function editBookmarkFolder(bookmarks, change) {
  const { action, id, name: rawName, parentId } = change || {};
  if (action !== 'create' && action !== 'update') throw new Error('Unknown folder action.');
  const name = typeof rawName === 'string' ? rawName.trim() : '';
  if (!name || name.length > bookmarkTree.MAX_NAME || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new Error('Enter a folder name of 1–120 characters on one line.');
  }
  const folders = Array.isArray(bookmarks.tabFolders) ? bookmarks.tabFolders : [];
  const tree = bookmarkTree.build(folders);
  if (parentId !== null && !tree.folders.has(parentId)) throw new Error('That destination folder no longer exists.');
  const parentPath = tree.ancestors(parentId);
  if (parentPath.some(ancestor => tree.parents.get(ancestor) !== (tree.folders.get(ancestor).parentId ?? null))) {
    throw new Error('Move that folder to Other bookmarks before using it as a destination.');
  }
  const current = action === 'update' ? tree.folders.get(id) : null;
  if (action === 'update' && !current) throw new Error('Choose an editable bookmark folder.');
  if (action === 'create' && folders.length >= bookmarkTree.MAX_FOLDERS) throw new Error('The bookmark folder limit has been reached.');
  if (current && parentPath.includes(id)) throw new Error('A folder cannot be moved inside itself or one of its subfolders.');
  if (parentPath.length + (current ? tree.regionDepth(id) : 1) > bookmarkTree.MAX_DEPTH) {
    throw new Error('That destination is nested too deeply.');
  }
  if ((!current || tree.parents.get(id) !== parentId || tree.label(id) !== name) &&
      (tree.children.get(parentId) || []).some(sibling => sibling !== id && tree.label(sibling).toLowerCase() === name.toLowerCase())) {
    throw new Error('A folder with that name already exists there.');
  }
  const folder = { ...current, id: current ? id : randomUUID(), name, parentId, kind: 'custom' };
  const tabFolders = current ? folders.map(f => f === current ? folder : f) : [...folders, folder];
  return { folder, bookmarks: { ...bookmarks, tabFolders } };
}

function placeBookmark(bookmarks, id, destination) {
  if (typeof id !== 'string' || !id) throw new Error('Choose a bookmark to move.');
  const root = destination === 'bar' ? 'bar' : 'other';
  const system = destination === 'bar' || destination === 'other';
  const folderId = system ? null : destination;
  if (!system && !bookmarkTree.build(bookmarks.tabFolders).folders.has(folderId)) {
    throw new Error('That destination folder no longer exists.');
  }
  const roots = bookmarks.roots;
  for (const from of ['bar', 'other']) {
    const at = roots[from].findIndex(row => row?.id === id);
    if (at < 0) continue;
    const current = roots[from][at];
    if (from === root && (current.tabFolderId ?? null) === folderId) return bookmarks;
    const entry = { ...current };
    if (folderId === null) delete entry.tabFolderId;
    else entry.tabFolderId = folderId;
    const nextRoots = { ...roots, [from]: roots[from].filter((_row, i) => i !== at) };
    nextRoots[root] = [...nextRoots[root], entry];
    const next = { ...bookmarks, roots: nextRoots };
    pruneBookmarkFolders(next);
    return next;
  }
  throw new Error('That bookmark no longer exists.');
}

function pruneBookmarkFolders(bookmarks) {
  if (!Array.isArray(bookmarks.tabFolders) || !bookmarks.tabFolders.length) return;
  const tree = bookmarkTree.build(bookmarks.tabFolders), used = new Set();
  const keep = id => {
    for (const ancestor of tree.ancestors(id)) used.add(ancestor);
  };
  for (const row of bookmarks.roots.other) keep(row?.tabFolderId);
  for (const [id, folder] of tree.folders) {
    // Auto-created saved-tab groups keep their previous cleanup behavior.
    // A deliberately created/edited folder and any ancestor of one stays.
    if (folder.kind === 'custom' || tree.parents.get(id) !== (folder.parentId ?? null)) keep(id);
  }
  bookmarks.tabFolders = bookmarks.tabFolders.filter(folder => used.has(folder?.id));
}

function exportBookmarkHtml(roots, tabFolders = []) {
  const folder = (name, rows) => `<DT><H3>${escapeHtml(name)}</H3>\n<DL><p>\n` + rows.join('\n') + '\n</DL><p>';
  const links = rows => rows.flatMap(row => {
    const url = webUrl(row?.url);
    return url ? [`<DT><A HREF="${escapeHtml(url.href)}">${escapeHtml(row.title || url.hostname)}</A>`] : [];
  });
  const tree = bookmarkTree.build(tabFolders);
  const groups = new Map(), other = [];
  for (const row of roots.other || []) {
    const id = row?.tabFolderId;
    if (tree.folders.has(id)) {
      const items = groups.get(id) || [];
      items.push(row);
      groups.set(id, items);
    } else other.push(row);
  }
  const renderTree = parent => (tree.children.get(parent) || []).map(id => folder(tree.label(id), [
    ...links(groups.get(id) || []), ...renderTree(id),
  ]));
  return '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n' +
    folder('Bookmarks bar', links(roots.bar || [])) + '\n' +
    folder('Other bookmarks', [...links(other), ...renderTree(null)]) + '\n</DL><p>\n';
}

module.exports = { BOOKMARK_FILE_LIMIT, importBookmarkHtml, exportBookmarkHtml, bookmarkWindowTabs, pruneBookmarkFolders, editBookmarkFolder, placeBookmark, webUrl, escapeHtml, readerDocument, changeReadingList, trackingDecision, httpsUpgrade, normalizeHost };
