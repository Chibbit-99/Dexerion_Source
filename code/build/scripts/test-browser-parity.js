const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const parity = require('../../code/src/main/browser-parity');

describe('reader document', () => {
  it('renders only escaped text and a validated original link', () => {
    const article = { title: '<img src=x>', blocks: [{ tag: 'script', text: '<script>bad()</script>' }, { tag: 'h2', text: 'Heading' }] };
    const html = parity.readerDocument('https://example.com/?x=1&y=2', article);
    assert.match(html, /&lt;img/);
    assert.match(html, /&lt;script&gt;bad\(\)&lt;\/script&gt;/);
    assert.match(html, /<h2>Heading<\/h2>/);
    assert.match(html, /x=1&amp;y=2/);
    assert.doesNotMatch(html, /<script|<img/);
    assert.equal(parity.readerDocument('javascript:alert(1)', article), null);
    assert.equal(parity.readerDocument('https://user:secret@example.com', article), null);
    assert.equal(parity.readerDocument('https://example.com', { blocks: [] }), null);
  });
});

describe('reading list', () => {
  it('deduplicates fragment links and supports toggling and removing entries', () => {
    const list = parity.changeReadingList([], 'add', 'https://example.com/article#intro', 'Example', 123);
    assert.equal(list[0].url, 'https://example.com/article');
    assert.equal(list[0].added, 123);
    assert.equal(parity.changeReadingList(list, 'add', 'https://example.com/article#end'), list);
    const next = parity.changeReadingList(list, 'toggle', list[0].id);
    assert.equal(next[0].read, true);
    assert.equal(list[0].read, false);
    assert.deepEqual(parity.changeReadingList(next, 'remove', next[0].id), []);
    assert.equal(parity.changeReadingList(list, 'add', 'file:///tmp/file'), null);
  });
});

describe('privacy settings', () => {
  const request = (url, pageUrl = 'https://example.com/') => ({ url, pageUrl, resourceType: 'script' });
  const standard = { trackingMode: 'standard' };
  it('blocks listed third-party trackers but not lookalikes, top-level pages, or first-party requests', () => {
    assert.equal(parity.trackingDecision(request('https://a.doubleclick.net/ad'), standard), true);
    assert.equal(parity.trackingDecision(request('https://notdoubleclick.net/ad'), standard), false);
    assert.equal(parity.trackingDecision({ ...request('https://doubleclick.net/'), resourceType: 'mainFrame' }, standard), false);
    assert.equal(parity.trackingDecision(request('https://a.doubleclick.net/ad', 'https://b.doubleclick.net/'), standard), false);
    assert.equal(parity.trackingDecision(request('https://doubleclick.net/ad'), { ...standard, trackingExceptions: ['example.com'] }), false);
    assert.equal(parity.trackingDecision(request('https://clarity.ms/'), standard), false);
    assert.equal(parity.trackingDecision(request('https://clarity.ms/'), { trackingMode: 'strict' }), true);
    assert.equal(parity.trackingDecision(request('https://doubleclick.net/'), { trackingMode: 'off' }), false);
  });
  it('upgrades HTTP unless its exact host is excepted or loopback', () => {
    assert.equal(parity.httpsUpgrade('http://example.com/a?q=1#b'), 'https://example.com/a?q=1#b');
    assert.equal(parity.httpsUpgrade('http://example.com:9090/'), 'https://example.com:9090/');
    for (const url of ['http://localhost:8080/', 'http://127.0.0.1/', 'http://[::1]/', 'https://example.com/']) assert.equal(parity.httpsUpgrade(url), null);
    assert.equal(parity.httpsUpgrade('http://old.example.com/', ['old.example.com']), null);
    assert.equal(parity.httpsUpgrade('http://sub.old.example.com/', ['old.example.com']), 'https://sub.old.example.com/');
    assert.equal(parity.normalizeHost(' EXAMPLE.com '), 'example.com');
    assert.equal(parity.normalizeHost('example.com/path'), null);
  });
});

describe('bookmark HTML', () => {
  it('round-trips web URLs and escaped titles and skips duplicates and non-web links', () => {
    const src = { bar: [{ url: 'https://example.com/?a=1&b=2', title: 'A & B <notes>' }], other: [{ url: 'javascript:alert(1)' }] };
    const html = parity.exportBookmarkHtml(src);
    const imported = parity.importBookmarkHtml(html, []);
    assert.deepEqual(imported.map(({ url, title }) => ({ url, title })), src.bar);
    assert.deepEqual(parity.importBookmarkHtml(html, [src.bar[0].url]), []);
    assert.doesNotMatch(html, /javascript:/);
  });
  it('does not read commented or scripted anchors or href-shaped text in unrelated attributes', () => {
    const html = '<!-- <a href="https://comment.example/">Comment</a> --><script>"<a href=https://script.example/>Script</a>"</script>' +
      '<a title=\' href="https://fake.example/" \' href="HTTPS://REAL.EXAMPLE/?a=1&amp;b=2">Snow &#x41;</a>';
    assert.deepEqual(parity.importBookmarkHtml(html, []).map(v => [v.url, v.title]), [['https://real.example/?a=1&b=2', 'Snow A']]);
  });
});

describe('bookmark all tabs', () => {
  const existing = {
    roots: {
      bar: [{ id: 'one', title: 'Existing', url: 'https://example.com/already' }],
      other: [{ id: 'two', title: 'Keep me', url: 'http://example.com/other' }],
    },
  };

  it('saves unique web URLs in tab order without touching tabs or existing bookmarks', () => {
    const tabs = [
      { title: 'First', url: 'https://example.com/first#here' },
      { title: 'Duplicate', url: 'https://EXAMPLE.com/first#here' },
      { title: 'Sleeping', url: 'https://example.com/sleeping', sleeping: true },
      { title: 'Already', url: 'https://EXAMPLE.com/already' },
      { title: 'Settings', url: 'dexerion://settings' },
      { title: 'Local', url: 'file:///tmp/page.html' },
      { title: 'Private credentials', url: 'https://person:pass@example.com/never' },
      { title: '', url: 'https://example.com/' },
    ];
    const result = parity.bookmarkWindowTabs(existing, tabs, new Date(2026, 10, 28).getTime());
    assert.equal(result.added, 3);
    assert.equal(result.already, 1);
    assert.deepEqual(existing.roots.other.map(b => b.title), ['Keep me']);
    assert.equal(result.bookmarks.roots.bar, existing.roots.bar);
    const [folder] = result.bookmarks.tabFolders;
    assert.match(folder.name, /^Tabs, /);
    const rows = result.bookmarks.roots.other.filter(b => b.tabFolderId === folder.id);
    assert.deepEqual(rows.map(b => b.title), ['First', 'Sleeping', 'example.com']);
    assert.equal(rows[0].url, 'https://example.com/first#here');
    assert.equal(new Set(rows.map(b => b.id)).size, rows.length);
    assert.deepEqual(parity.bookmarkWindowTabs(result.bookmarks, tabs), { added: 0, already: 4 });
    assert.deepEqual(parity.bookmarkWindowTabs(existing, tabs.slice(4, 7)), { added: 0, already: 0 });
  });

  it('uses a distinct same-day name, preserves exported folder markup, and prunes empty folders', () => {
    const now = new Date(2026, 10, 28).getTime();
    const first = parity.bookmarkWindowTabs(existing, [{ url: 'https://example.com/a', title: 'A & B' }], now);
    const second = parity.bookmarkWindowTabs(first.bookmarks, [{ url: 'https://example.com/b' }], now);
    assert.equal(second.name, first.name + ' (2)');
    const bookmarkData = second.bookmarks;
    const html = parity.exportBookmarkHtml(bookmarkData.roots, bookmarkData.tabFolders);
    assert.match(html, /<H3 UNFILED_BOOKMARKS_FOLDER="true">Other bookmarks<\/H3>[\s\S]*<H3>Tabs, [^<]+<\/H3>[\s\S]*A &amp; B/);
    assert.match(parity.exportBookmarkHtml(bookmarkData.roots, [{ ...bookmarkData.tabFolders[0], name: '<img>' }]), /&lt;img&gt;/);
    assert.deepEqual(parity.importBookmarkHtml(html, []).map(b => b.url).sort(),
      ['http://example.com/other', 'https://example.com/a', 'https://example.com/already', 'https://example.com/b']);
    bookmarkData.roots.other = bookmarkData.roots.other.filter(b => b.url !== 'https://example.com/a');
    parity.pruneBookmarkFolders(bookmarkData);
    assert.deepEqual(bookmarkData.tabFolders.map(f => f.name), [second.name]);
  });
});

describe('nested bookmark folders', () => {
  const bookmarkTree = require('../../code/assets/bookmark-tree');
  const bar = { id: 'bar-item', title: 'Toolbar favorite', url: 'https://example.com/bar/' };
  const entry = { id: 'item', title: 'Preserve me', url: 'https://example.com/browse?q=1#about', favicon: 'data:image/png;base64,fixture' };
  const blank = () => ({ roots: { bar: [{ ...bar }], other: [{ ...entry }] }, tabFolders: [] });
  const create = (bookmarks, name, parentId = null) => parity.editBookmarkFolder(bookmarks, { action: 'create', name, parentId });
  const update = (bookmarks, id, name, parentId) => parity.editBookmarkFolder(bookmarks, { action: 'update', id, name, parentId });

  it('creates, renames and moves a folder subtree without rewriting the links inside it', () => {
    const original = blank(), parent = create(original, ' Work '), child = create(parent.bookmarks, 'Reports', parent.folder.id);
    const destination = create(child.bookmarks, 'Travel');
    const organized = parity.placeBookmark(destination.bookmarks, entry.id, child.folder.id);
    const changed = update(organized, parent.folder.id, 'Research', destination.folder.id);
    const tree = bookmarkTree.build(changed.bookmarks.tabFolders);
    assert.equal(tree.path(child.folder.id), 'Travel › Research › Reports');
    assert.equal(changed.folder.id, parent.folder.id);
    assert.deepEqual(changed.bookmarks.roots.other, [{ ...entry, tabFolderId: child.folder.id }]);
    assert.deepEqual(changed.bookmarks.roots.bar, [bar]);
    assert.deepEqual(original, blank());
    const html = parity.exportBookmarkHtml(changed.bookmarks.roots, changed.bookmarks.tabFolders);
    assert.match(html, /<H3>Travel<\/H3>\n<DL><p>\n<DT><H3>Research<\/H3>\n<DL><p>\n<DT><H3>Reports<\/H3>\n<DL><p>\n<DT><A HREF="https:\/\/example.com\/browse\?q=1#about">Preserve me/);
    assert.match(html, /<H3 PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar<\/H3>\n<DL><p>\n<DT><A HREF="https:\/\/example.com\/bar\/">Toolbar favorite/);
    const pinned = parity.placeBookmark(changed.bookmarks, entry.id, 'bar');
    assert.deepEqual(pinned.roots, { bar: [bar, entry], other: [] });
    assert.equal(pinned.tabFolders.length, 3, 'user-created empty folders survive');
    assert.equal(parity.placeBookmark(pinned, entry.id, 'bar'), pinned);
  });

  it('refuses cycles, immutable system roots, missing destinations, unsafe names and over-depth moves', () => {
    const parent = create(blank(), 'Parent');
    const child = create(parent.bookmarks, 'Child', parent.folder.id);
    const data = child.bookmarks;
    assert.throws(() => update(data, parent.folder.id, 'Parent', child.folder.id), /inside itself or one of its subfolders/);
    assert.throws(() => update(data, parent.folder.id, 'Parent', parent.folder.id), /inside itself/);
    for (const root of ['bar', 'other']) assert.throws(() => update(data, root, 'Moved', null), /editable/);
    assert.throws(() => create(data, 'New', 'bar'), /destination/);
    assert.throws(() => create(data, 'New', 'missing'), /destination/);
    assert.throws(() => create(data, 'PARENT'), /already exists/);
    assert.throws(() => create(data, 'Bad\u0000title'), /folder name/);
    assert.throws(() => create(data, 'x'.repeat(121)), /folder name/);
    assert.throws(() => parity.placeBookmark(data, entry.id, null), /destination/);
    assert.throws(() => parity.placeBookmark(data, 'other-profile-bookmark', 'bar'), /no longer exists/);
    let branch = child;
    for (let depth = 3; depth <= bookmarkTree.MAX_DEPTH; depth++) branch = create(branch.bookmarks, 'Level ' + depth, branch.folder.id);
    assert.throws(() => create(branch.bookmarks, 'Too far', branch.folder.id), /too deeply/);
    const detached = create(branch.bookmarks, 'Detached');
    assert.throws(() => update(detached.bookmarks, detached.folder.id, 'Detached', branch.folder.id), /too deeply/);
  });

  it('keeps a legacy parent needed by a custom child, and projects corrupt paths without losing export links', () => {
    const data = blank();
    data.tabFolders.push({ id: 'legacy', name: 'Saved tabs' }, { id: 'loose-legacy', name: 'Old empty' });
    const child = create(data, 'My folder', 'legacy');
    parity.pruneBookmarkFolders(child.bookmarks);
    assert.deepEqual(child.bookmarks.tabFolders.map(folder => folder.id), ['legacy', child.folder.id]);
    const corrupt = [{ id: 'bad1', name: 'First', parentId: 'bad2' }, { id: 'bad2', name: 'Second', parentId: 'bad1' }];
    const roots = { bar: [bar], other: [{ ...entry, tabFolderId: 'bad1' }] };
    const tree = bookmarkTree.build(corrupt);
    assert.deepEqual(tree.children.get(null), ['bad1', 'bad2']);
    assert.throws(() => create({ roots, tabFolders: corrupt }, 'No cycle', 'bad1'), /destination/);
    const html = parity.exportBookmarkHtml(roots, corrupt);
    assert.match(html, /<H3>First<\/H3>[\s\S]*Preserve me/);
    assert.match(html, /<H3>Second<\/H3>/);
    assert.deepEqual(parity.importBookmarkHtml(html, []).map(b => b.url).sort(), [bar.url, entry.url].sort());
  });
});

describe('hierarchical Netscape bookmark transfer', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const tree = require('../../code/assets/bookmark-tree');
  const fixtures = name => fs.readFileSync(path.join(__dirname, '../e2e/fixtures', 'bookmarks-' + name + '.html'), 'utf8');
  const blank = () => ({ roots: { bar: [], other: [] }, tabFolders: [] });
  function shape(bookmarks) {
    const hierarchy = tree.build(bookmarks.tabFolders);
    const roots = ['bar', 'other'];
    return {
      folders: [...hierarchy.folders.keys()].map(id => [hierarchy.rootOf(id), hierarchy.path(id)]).sort(),
      links: roots.flatMap(root => bookmarks.roots[root].map(b =>
        [root, b.tabFolderId ? hierarchy.path(b.tabFolderId) : '', b.url, b.title])).sort(),
    };
  }

  it('keeps localized toolbar/unfiled sections, Unicode paths and empty folders through export to a fresh profile', () => {
    const seed = parity.editBookmarkFolder(blank(), { action: 'create', name: 'Café', parentId: null });
    seed.bookmarks.roots.other.push({ id: 'old', url: 'https://bookmarks.example/already', title: 'Existing title', at: 121, tabFolderId: seed.folder.id });
    const chrome = parity.mergeBookmarkLibrary(fixtures('chromium'), seed.bookmarks, 200);
    assert.equal(chrome.added, 3);
    assert.equal(chrome.foldersAdded, 4);
    assert.equal(chrome.bookmarks.roots.other[0], seed.bookmarks.roots.other[0]);
    assert.equal(seed.bookmarks.roots.bar.length, 0);
    const firefox = parity.mergeBookmarkLibrary(fixtures('firefox'), chrome.bookmarks, 300);
    assert.equal(firefox.added, 5);
    assert.equal(firefox.foldersAdded, 2);
    const expected = shape(firefox.bookmarks);
    assert.deepEqual(expected.folders, [
      ['bar', 'Empty toolbar folder'], ['bar', 'Projects & Research'], ['bar', 'Projects & Research › Deep'],
      ['other', 'Archive'], ['other', 'Café'], ['other', 'Café › Shelf'], ['other', 'Projects & Research'],
    ].sort());
    assert.ok(expected.links.some(row => row.join('|') === 'bar|Projects & Research › Deep|https://bookmarks.example/inside|Nested toolbar link'));
    assert.ok(expected.links.some(row => row.join('|') === 'bar||https://bookmarks.example/bar?a=1&b=2|Direct toolbar link'));
    assert.deepEqual(firefox.bookmarks.roots.other.find(b => b.at === 121), seed.bookmarks.roots.other[0]);
    assert.equal(firefox.bookmarks.roots.other.find(b => b.url.endsWith('/coffee')).tabFolderId, seed.folder.id);

    const saved = parity.exportBookmarkHtml(firefox.bookmarks.roots, firefox.bookmarks.tabFolders);
    const fresh = parity.mergeBookmarkLibrary(saved, blank(), 999);
    assert.deepEqual(shape(fresh.bookmarks), expected);
    assert.equal(fresh.added, firefox.added + chrome.added + 1);
    const again = parity.mergeBookmarkLibrary(saved, fresh.bookmarks);
    assert.deepEqual(again, { bookmarks: fresh.bookmarks, added: 0, foldersAdded: 0 });
    assert.equal(again.bookmarks, fresh.bookmarks);
    const repeatedSibling = parity.mergeBookmarkLibrary('<DL><DT><H3>Café</H3><DL><p></DL>' +
      '<DT><H3>Cafe&#769;</H3><DL><p><A HREF="https://bookmarks.example/another">Another</A></DL></DL>', fresh.bookmarks);
    assert.equal(repeatedSibling.foldersAdded, 0);
    assert.equal(repeatedSibling.bookmarks.roots.other.find(b => b.url.endsWith('/another')).tabFolderId,
      fresh.bookmarks.tabFolders.find(f => f.name === 'Café').id);
  });

  it('keeps links inert, respects quoted attributes and recognises only marked roots or the old Dexerion pair', () => {
    const dirty = `<dl><p>
      <!-- <dt><a href="https://skip.example/comment">ignore</a> -->
      <script>var fake='<a href="https://skip.example/script">ignore</a>';</script>
      <style>p{content:"<a href='https://skip.example/style'>ignore</a>"}</style>
      <template><template><a href="https://skip.example/nested">ignore</a></template>
         <a href="https://skip.example/template">ignore</a></template>
      <iframe srcdoc="<a href='https://skip.example/attr'>ignore</a>"><a href="https://skip.example/iframe">ignore</a></iframe>
      <dt><h3 title='personal_toolbar_folder="true"'>Bookmarks bar</h3>
      <dl><p>
        <a title=' href="https://skip.example/fake"' href="https://bookmarks.example/real?x=1>0">Works <em>as text</em></a>
        <a href="javascript:alert(1)">Bad</a><a href="file:///secret">Bad</a>
        <a href="https://username:pass@skip.example/">Bad</a>
      </dl><p>
    </dl><p>`;
    const result = parity.mergeBookmarkLibrary(dirty, blank());
    assert.equal(result.added, 1);
    assert.equal(result.foldersAdded, 1);
    assert.deepEqual(shape(result.bookmarks), {
      folders: [['other', 'Bookmarks bar']],
      links: [['other', 'Bookmarks bar', 'https://bookmarks.example/real?x=1%3E0', 'Works as text']],
    });
    const legacy = parity.mergeBookmarkLibrary('<DL><p><DT><H3>Bookmarks bar</H3><DL><p><A HREF="https://example.test/bar">Bar</A></DL><p>' +
      '<DT><H3>Other bookmarks</H3><DL><p><A HREF="https://example.test/other">Other</A></DL><p></DL><p>', blank());
    assert.equal(legacy.foldersAdded, 0);
    assert.deepEqual(shape(legacy.bookmarks).links, [
      ['bar', '', 'https://example.test/bar', 'Bar'], ['other', '', 'https://example.test/other', 'Other'],
    ]);
  });

  it('bounds file/nesting/folder limits without editing the starting collection', () => {
    const before = blank(), copy = blank();
    assert.equal(parity.mergeBookmarkLibrary('x'.repeat(parity.BOOKMARK_FILE_LIMIT + 1), before), null);
    assert.equal(parity.mergeBookmarkLibrary(('<DT><H3>Deep</H3><DL>').repeat(tree.MAX_DEPTH + 1), before), null);
    let large = '<DL><p>';
    for (let i = 0; i < tree.MAX_FOLDERS + 1; i++) large += '<DT><H3>Folder ' + i + '</H3><DL><p></DL><p>';
    large += '</DL>';
    assert.throws(() => parity.mergeBookmarkLibrary(large, before), /folder limit/);
    assert.deepEqual(before, copy);
  });
});

const { MAX_RULES, popupRuleOrigin, popupBlockList, blocksSeparatePopup } =
  require('../../code/src/main/site-popups');

it('site popup rules accept exact web origins only and normalize default ports', () => {
  for (const [raw, canonical] of [
    [' HTTPS://Example.COM:443/ ', 'https://example.com'],
    ['https://example.com:8443', 'https://example.com:8443'],
    ['http://127.0.0.1:9000', 'http://127.0.0.1:9000'],
    ['http://[::1]:8080/', 'http://[::1]:8080'],
    ['https://bücher.example', 'https://xn--bcher-kva.example'],
  ]) assert.equal(popupRuleOrigin(raw), canonical);
  for (const bad of ['example.com', 'https://a/path', 'https://a/?q=1', 'https://a/#fragment', 'https://*.example',
    'https://%2a.example', 'https://user:pass@a', 'https://a\\path', 'file:///a', 'dexerion://privacy',
    'data:text/html,site', 'https://abc\tde', {}, null]) assert.equal(popupRuleOrigin(bad), null, String(bad));
  assert.deepEqual([...popupBlockList(['https://A:443', 'https://a/', null])], ['https://a']);
  assert.equal(popupBlockList(Array.from({ length: MAX_RULES + 5 }, (_x, i) => 'https://example.test:' + (1000 + i))).size, MAX_RULES);
});

it('site rules can only deny separate pop-ups at the exact top-level opener origin', () => {
  const blocks = popupBlockList(['https://example.com:8443']);
  for (const kind of ['popup', 'popup-hidden']) assert.equal(blocksSeparatePopup(blocks, kind, 'https://example.com:8443/page?q=some#text'), true);
  for (const kind of ['tab-foreground', 'tab-background', 'ignore']) assert.equal(blocksSeparatePopup(blocks, kind, 'https://example.com:8443'), false);
  for (const origin of ['https://example.com', 'https://sub.example.com:8443', 'http://example.com:8443', 'about:blank',
    'blob:https://example.com:8443/a', 'dexerion://privacy', null]) assert.equal(blocksSeparatePopup(blocks, 'popup', origin), false);
  assert.equal(blocksSeparatePopup(popupBlockList([]), 'popup', 'https://example.com:8443'), false);
});

describe('toolbar bookmark folders', () => {
  const { folderRows, resolveAction } = require('../../code/src/main/bookmark-folder-menu');
  const fixture = () => ({
    tabFolders: [
      { id: 'top', root: 'bar', name: 'Projects' },
      { id: 'child', parentId: 'top', name: 'Research & More' },
      { id: 'elsewhere', root: 'other', name: 'Other projects' },
    ],
    roots: {
      bar: [
        { id: 'valid', title: 'Paper & Draft', tabFolderId: 'child', url: 'https://example.test/q?a=x%2By#part' },
        { id: 'internal', tabFolderId: 'child', url: 'dexerion://settings' },
        { id: 'credential', tabFolderId: 'child', url: 'https://u:p@example.test/' },
      ],
      other: [{ id: 'other', tabFolderId: 'elsewhere', url: 'https://example.test/' }],
    },
  });

  it('only lists ordinary web entries in valid toolbar branches and keeps Library access', () => {
    const data = fixture();
    assert.equal(folderRows(data, 'elsewhere'), null);
    assert.equal(folderRows(data, 'child'), null);
    assert.equal(folderRows(data, 'missing'), null);
    const [row, , manage] = folderRows(data, 'top');
    assert.equal(row.label, 'Research && More');
    assert.deepEqual(row.submenu.map(r => r.label), ['Paper && Draft', undefined, 'Manage this folder…']);
    assert.equal(resolveAction(data, 'top', manage.action), 'dexerion://bookmarks#folder=top');
    const action = row.submenu[0].action;
    assert.equal(resolveAction(data, 'top', action), data.roots.bar[0].url);
    data.roots.bar[0].url = 'https://example.test/changed';
    assert.equal(resolveAction(data, 'top', action), null);
    data.tabFolders[1].parentId = 'elsewhere';
    assert.equal(resolveAction(data, 'top', { folder: 'child' }), null);
  });

  it('bounds huge menus without losing the Library fallback', () => {
    const data = fixture();
    for (let f = 0; f < 40; f++) {
      const id = 'group-' + f;
      data.tabFolders.push({ id, parentId: 'top', name: id });
      for (let n = 0; n < 50; n++) {
        data.roots.bar.push({ id: id + '-' + n, tabFolderId: id, url: `https://example.test/${f}/${n}` });
      }
    }
    const rows = folderRows(data, 'top');
    const count = tree => tree.reduce((n, row) => n + (row.submenu ? 1 + count(row.submenu) : row.action?.bookmark ? 1 : 0), 0);
    assert.ok(count(rows) <= 180);
    assert.equal(rows.at(-1).label, 'More in the Bookmark Library…');
    assert.equal(rows.find(row => row.label === 'group-0').submenu.at(-1).label, 'More in the Bookmark Library…');
  });
});
