// Pure helpers for the browser's reader, reading list and privacy controls.
const { randomUUID } = require('node:crypto');
const bookmarkTree = require('../../assets/bookmark-tree');
const { readerSurface } = require('./reader-appearance');
const { parseBookmarkFile, BOOKMARK_LIMIT, BOOKMARK_FILE_LIMIT } = require('./bookmark-html');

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

function prepareReader(source, article) {
  const url = webUrl(source);
  if (!url || !article || !Array.isArray(article.blocks)) return null;
  const allowed = new Set(['p', 'h2', 'h3', 'blockquote', 'pre', 'li']);
  const blocks = article.blocks.slice(0, 1400).map(b => {
    const tag = b && allowed.has(b.tag) ? b.tag : 'p';
    const text = b && typeof b.text === 'string' ? b.text.slice(0, 12000) : '';
    return text.trim() ? `<${tag === 'li' ? 'p' : tag}>${tag === 'li' ? '• ' : ''}${escapeHtml(text)}</${tag === 'li' ? 'p' : tag}>` : '';
  }).join('');
  if (!blocks) return null;
  return { title: escapeHtml(String(article.title || url.hostname).slice(0, 500)), source: escapeHtml(url.href), blocks };
}

function readerPage(article, prefs, systemDark) {
  if (!article) return null;
  const { title, source, blocks } = article;
  const display = readerSurface(prefs, systemDark);
  // Attributes contain only fixed enum values, never any article/user CSS.
  const attrs = Object.entries(display).map(([key, value]) => `data-reader-${key}="${value}"`).join(' ');
  return `<!doctype html><html lang="en" ${attrs}><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>
:root{color-scheme:light;--r-paper:#faf9f5;--r-text:#191b22;--r-dim:#465160;--r-rule:#c4cbd3;--r-field:#fff;--r-link:#175886;--r-size:19px;--r-leading:1.7;--r-measure:67ch}
:root[data-reader-palette=dark]{color-scheme:dark;--r-paper:#161a24;--r-text:#f0f1f5;--r-dim:#b6c4d5;--r-rule:#536074;--r-field:#202838;--r-link:#8acffc}
:root[data-reader-size=small]{--r-size:16px}
:root[data-reader-size=large]{--r-size:22px}
:root[data-reader-size=larger]{--r-size:25px}
:root[data-reader-spacing=tight]{--r-leading:1.45}
:root[data-reader-spacing=relaxed]{--r-leading:1.95}
:root[data-reader-width=narrow]{--r-measure:52ch}
:root[data-reader-width=wide]{--r-measure:82ch}
body{margin:0;padding:clamp(1rem,4vw,2.6rem) clamp(.85rem,5vw,2.4rem);background:var(--r-paper);color:var(--r-text)}
.reader-tools{max-inline-size:48rem;margin:0 auto 2.2rem;font:500 .875rem/1.4 system-ui,sans-serif}
.reader-tools p{color:var(--r-dim);margin:.25rem 0 .8rem}
fieldset{display:flex;flex-wrap:wrap;gap:.65rem;margin:0;border:0;padding:0}
legend{padding:0;margin-bottom:.55rem;font-weight:700;letter-spacing:.025em}
label{display:flex;min-inline-size:7.2rem;flex-direction:column;gap:.2rem;color:var(--r-dim)}
select{font:inherit;font-weight:600;background:var(--r-field);color:var(--r-text);border:1px solid var(--r-rule);border-radius:.4rem;padding:.42rem .4rem}
select:focus-visible,a:focus-visible{outline:2px solid var(--r-link);outline-offset:2px}
main{max-inline-size:var(--r-measure);margin-inline:auto;font:var(--r-size)/var(--r-leading) Georgia,"Times New Roman",serif;overflow-wrap:anywhere}
article h1{margin:0 0 1.1em;font-size:1.85em;letter-spacing:-.022em}h1,h2,h3{line-height:1.2}
article p{margin:0 0 1em}
a{color:var(--r-link)}
pre{white-space:pre-wrap;padding:1em;background:var(--r-field);border-radius:.35rem}
blockquote{border-inline-start:3px solid var(--r-rule);padding-inline-start:1em;margin-inline:0}
#reader-feedback:empty{display:none}
@media print{.reader-tools{display:none}body{background:white;color:black}main{max-inline-size:none}}
</style>
<header class="reader-tools">
  <p>Reader view · <a href="${source}">Open original article</a></p>
  <fieldset id="reader-appearance" disabled>
    <legend>Reading appearance</legend>
    <label>Theme<select id="reader-theme"><option value="system">System at launch</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
    <label>Text size<select id="reader-size"><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option><option value="larger">Extra large</option></select></label>
    <label>Line spacing<select id="reader-spacing"><option value="tight">Compact</option><option value="normal">Regular</option><option value="relaxed">Relaxed</option></select></label>
    <label>Page width<select id="reader-width"><option value="narrow">Narrow</option><option value="medium">Standard</option><option value="wide">Wide</option></select></label>
  </fieldset>
  <p id="reader-feedback" role="status"></p>
</header>
<main><article><h1>${title}</h1>${blocks}</article></main></html>`;
}

function readerDocument(source, article, prefs, systemDark) {
  return readerPage(prepareReader(source, article), prefs, systemDark);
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

function* newBookmarkLinks(links, existing, now) {
  const seen = new Set(existing);
  let added = 0;
  for (const link of links) {
    const url = webUrl(link.href);
    if (!url || seen.has(url.href)) continue;
    if (added >= BOOKMARK_LIMIT) break;
    seen.add(url.href);
    added += 1;
    yield { parent: link.parent, entry: { id: randomUUID(), title: link.title || url.hostname, url: url.href, at: now } };
  }
}

// A flat projection is still useful for checking transfers as URL/title pairs.
function importBookmarkHtml(input, existing, now = Date.now()) {
  const parsed = parseBookmarkFile(input);
  return parsed ? [...newBookmarkLinks(parsed.links, existing, now)].map(item => item.entry) : null;
}

function mergeBookmarkLibrary(input, bookmarks, now = Date.now()) {
  const parsed = parseBookmarkFile(input);
  if (!parsed) return null;
  const roots = bookmarks.roots;
  const existingUrls = [...roots.bar, ...roots.other].map(item => webUrl(item?.url)?.href).filter(Boolean);
  const previous = Array.isArray(bookmarks.tabFolders) ? bookmarks.tabFolders : [];
  const records = [...previous];
  const saved = bookmarkTree.build(previous);
  const byParent = new Map();
  function siblings(key) {
    if (!byParent.has(key)) byParent.set(key, new Map());
    return byParent.get(key);
  }
  for (const [id, folder] of saved.folders) {
    // A legacy malformed hierarchy is projected safely for display, but
    // never use its detached/cyclic path as an import destination.
    if (saved.ancestors(id).some(at => saved.parents.get(at) !== (saved.folders.get(at).parentId ?? null))) continue;
    const bucket = siblings(folder.parentId ?? saved.rootOf(id));
    const key = bookmarkTree.nameKey(saved.label(id).trim());
    if (!bucket.has(key)) bucket.set(key, id);
  }

  // Resolve every declared folder, not just folders with new links. This
  // preserves intentional empty folders and makes repeat imports idempotent.
  const base = { id: null, root: 'other', depth: 0 };
  const imported = [];
  for (const source of parsed.folders) {
    if (source.root) {
      imported.push({ id: null, root: source.root, depth: 0 });
      continue;
    }
    const parent = imported[source.parent] || base;
    if (parent.depth >= bookmarkTree.MAX_DEPTH) return null;
    const bucket = siblings(parent.id ?? parent.root);
    const key = bookmarkTree.nameKey(source.name);
    let id = bucket.get(key);
    if (!id) {
      if (records.length >= bookmarkTree.MAX_FOLDERS) throw new Error('That file would exceed the bookmark folder limit.');
      id = randomUUID();
      const record = { id, name: source.name, parentId: parent.id, kind: 'custom' };
      if (parent.id === null && parent.root === 'bar') record.root = 'bar';
      records.push(record);
      bucket.set(key, id);
    }
    imported.push({ id, root: parent.root, depth: parent.depth + 1 });
  }

  const pending = { bar: [], other: [] };
  for (const { parent, entry } of newBookmarkLinks(parsed.links, existingUrls, now)) {
    const dest = imported[parent] || base;
    if (dest.id !== null) entry.tabFolderId = dest.id;
    pending[dest.root].push(entry);
  }
  const added = pending.bar.length + pending.other.length;
  const foldersAdded = records.length - previous.length;
  if (!added && !foldersAdded) return { bookmarks, added, foldersAdded };
  return {
    bookmarks: {
      ...bookmarks,
      roots: {
        ...roots,
        bar: pending.bar.length ? [...roots.bar, ...pending.bar] : roots.bar,
        other: pending.other.length ? [...roots.other, ...pending.other] : roots.other,
      },
      tabFolders: records,
    },
    added, foldersAdded,
  };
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
  const { action, id, name: rawName, parentId, root: requestedRoot } = change || {};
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
  const root = parentId === null ? (current ? tree.rootOf(id) : requestedRoot === 'bar' ? 'bar' : 'other') : tree.rootOf(parentId);
  if (current && root !== tree.rootOf(id)) throw new Error('Choose a destination in the same bookmarks section.');
  if (parentPath.length + (current ? tree.regionDepth(id) : 1) > bookmarkTree.MAX_DEPTH) {
    throw new Error('That destination is nested too deeply.');
  }
  const siblings = parentId === null ? tree.top(root) : (tree.children.get(parentId) || []);
  if ((!current || tree.parents.get(id) !== parentId || tree.label(id) !== name) &&
      siblings.some(sibling => sibling !== id && bookmarkTree.nameKey(tree.label(sibling)) === bookmarkTree.nameKey(name))) {
    throw new Error('A folder with that name already exists there.');
  }
  const folder = { ...current, id: current ? id : randomUUID(), name, parentId, kind: 'custom' };
  if (parentId === null && root === 'bar') folder.root = 'bar';
  else delete folder.root;
  const tabFolders = current ? folders.map(f => f === current ? folder : f) : [...folders, folder];
  return { folder, bookmarks: { ...bookmarks, tabFolders } };
}

function placeBookmark(bookmarks, id, destination) {
  if (typeof id !== 'string' || !id) throw new Error('Choose a bookmark to move.');
  const system = destination === 'bar' || destination === 'other';
  const folderId = system ? null : destination;
  const tree = system ? null : bookmarkTree.build(bookmarks.tabFolders);
  if (tree && !tree.folders.has(folderId)) throw new Error('That destination folder no longer exists.');
  const root = system ? destination : tree.rootOf(folderId);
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
  for (const root of ['bar', 'other']) for (const row of bookmarks.roots[root]) keep(row?.tabFolderId);
  for (const [id, folder] of tree.folders) {
    // Auto-created saved-tab groups keep their previous cleanup behavior.
    // A deliberately created/edited folder and any ancestor of one stays.
    if (folder.kind === 'custom' || tree.parents.get(id) !== (folder.parentId ?? null)) keep(id);
  }
  bookmarks.tabFolders = bookmarks.tabFolders.filter(folder => used.has(folder?.id));
}

function exportBookmarkHtml(roots, tabFolders = []) {
  const folder = (name, rows, attrs = '') => `<DT><H3${attrs}>${escapeHtml(name)}</H3>\n<DL><p>\n` + rows.join('\n') + '\n</DL><p>';
  const links = rows => rows.flatMap(row => {
    const url = webUrl(row?.url);
    return url ? [`<DT><A HREF="${escapeHtml(url.href)}">${escapeHtml(row.title || url.hostname)}</A>`] : [];
  });
  const tree = bookmarkTree.build(tabFolders);
  const groups = new Map(), plain = { bar: [], other: [] };
  for (const root of ['bar', 'other']) for (const row of roots[root] || []) {
    const id = row?.tabFolderId;
    if (tree.folders.has(id)) {
      const items = groups.get(id) || [];
      items.push(row);
      groups.set(id, items);
    } else plain[root].push(row);
  }
  const render = id => folder(tree.label(id), [
    ...links(groups.get(id) || []), ...(tree.children.get(id) || []).map(render),
  ]);
  const renderRoot = root => [...links(plain[root]), ...tree.top(root).map(render)];
  return '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>Bookmarks</TITLE>\n<H1>Bookmarks</H1>\n<DL><p>\n' +
    folder('Bookmarks bar', renderRoot('bar'), ' PERSONAL_TOOLBAR_FOLDER="true"') + '\n' +
    folder('Other bookmarks', renderRoot('other'), ' UNFILED_BOOKMARKS_FOLDER="true"') + '\n</DL><p>\n';
}

module.exports = { BOOKMARK_FILE_LIMIT, importBookmarkHtml, mergeBookmarkLibrary, exportBookmarkHtml, bookmarkWindowTabs, pruneBookmarkFolders, editBookmarkFolder, placeBookmark, webUrl, escapeHtml, prepareReader, readerDocument, readerPage, changeReadingList, trackingDecision, httpsUpgrade, normalizeHost };
