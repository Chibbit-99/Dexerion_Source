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
    assert.match(html, /<H3>Other bookmarks<\/H3>[\s\S]*<H3>Tabs, [^<]+<\/H3>[\s\S]*A &amp; B/);
    assert.match(parity.exportBookmarkHtml(bookmarkData.roots, [{ ...bookmarkData.tabFolders[0], name: '<img>' }]), /&lt;img&gt;/);
    assert.deepEqual(parity.importBookmarkHtml(html, []).map(b => b.url).sort(),
      ['http://example.com/other', 'https://example.com/a', 'https://example.com/already', 'https://example.com/b']);
    bookmarkData.roots.other = bookmarkData.roots.other.filter(b => b.url !== 'https://example.com/a');
    parity.pruneBookmarkFolders(bookmarkData);
    assert.deepEqual(bookmarkData.tabFolders.map(f => f.name), [second.name]);
  });
});
