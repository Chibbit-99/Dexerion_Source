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
