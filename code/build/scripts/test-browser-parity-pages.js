const { it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const source = path.resolve(__dirname, '../../code');
const flush = () => new Promise(resolve => setImmediate(resolve));

async function startPage(name, invoke) {
  const dom = new JSDOM(fs.readFileSync(path.join(source, 'src/renderer/pages', name), 'utf8'), {
    url: 'https://fixture.invalid/',
    runScripts: 'outside-only',
  });
  dom.window.dexerion = { invoke };
  for (const script of dom.window.document.querySelectorAll('script:not([src])')) dom.window.eval(script.textContent);
  await flush();
  return dom;
}

it('reading list displays a saved item, marks it read and filters unread items', async () => {
  const item = { id: 'one', url: 'https://example.com/', title: 'Alpine field notes', read: false };
  const second = { id: 'two', url: 'https://archive.example.org/trips', title: 'Walking journal', read: true };
  const calls = [];
  const dom = await startPage('reading.html', async (channel, action, id) => {
    assert.equal(channel, 'dex:reading-list');
    calls.push(action);
    if (action === 'toggle') {
      assert.equal(id, item.id);
      item.read = !item.read;
    }
    return [{ ...item }, second];
  });
  try {
    const $ = id => dom.window.document.getElementById(id);
    assert.match($('list').textContent, /Alpine field notes/);
    assert.equal($('count').textContent, '2 saved · 1 unread');
    const search = value => {
      $('query').value = value;
      $('query').dispatchEvent(new dom.window.Event('input'));
    };
    search('ALPINE example.com');
    assert.match($('list').textContent, /Alpine field notes/);
    assert.doesNotMatch($('list').textContent, /Walking journal/);
    assert.equal($('count').textContent, 'Showing 1 of 2 saved · 1 unread');
    search('archive.example.org');
    assert.match($('list').textContent, /Walking journal/);
    assert.doesNotMatch($('list').textContent, /Alpine field notes/);
    search('does not exist');
    assert.match($('list').textContent, /No pages match/);
    assert.deepEqual(calls, ['list']);
    search('alpine');
    dom.window.document.querySelector('[aria-label="Mark read: Alpine field notes"]').click();
    await flush();
    assert.match($('list').textContent, /Mark unread/);
    $('filter').value = 'unread';
    $('filter').dispatchEvent(new dom.window.Event('change'));
    assert.match($('list').textContent, /No pages match/);
    assert.equal($('query').value, 'alpine');
    assert.equal($('count').textContent, 'Showing 0 of 2 saved · 0 unread');
    search('');
    assert.match($('list').textContent, /No unread pages/);
    assert.deepEqual(calls, ['list', 'toggle']);
  } finally { dom.window.close(); }
});

it('privacy controls show stored settings and submit exact hostname exceptions', async () => {
  const defaults = { trackingMode: 'off', httpsOnly: false, trackingExceptions: [], httpsExceptions: [], blockedTrackers: 4 };
  let patch;
  const dom = await startPage('privacy.html', async (channel, input) => {
    assert.equal(channel, 'dex:privacy-settings');
    patch = input;
    return { ...defaults, ...input };
  });
  try {
    const $ = id => dom.window.document.getElementById(id);
    assert.equal($('controls').disabled, false);
    assert.match($('blocked').textContent, /^4 tracking requests/);
    $('tracking').value = 'strict';
    $('https').checked = true;
    $('https-exceptions').value = 'old.example.com\n\nlocalhost';
    $('privacy').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    assert.match($('status').textContent, /Privacy settings saved/);
    assert.equal(patch.trackingMode, 'strict');
    assert.equal(patch.httpsOnly, true);
    assert.deepEqual(Array.from(patch.httpsExceptions), ['old.example.com', 'localhost']);
  } finally { dom.window.close(); }
});

it('the vendored Readability extraction produces bounded article blocks', () => {
  const main = fs.readFileSync(path.join(source, 'src/main/browser.js'), 'utf8');
  const vendor = fs.readFileSync(path.join(source, 'assets/vendor/readability.js'), 'utf8');
  // Exercise the actual isolated-world program, not a test-only rewrite.
  const marker = 'const article = await wc.executeJavaScriptInIsolatedWorld(792, [{ code: `';
  const start = main.indexOf(marker);
  assert.notEqual(start, -1);
  const code = main.slice(start + marker.length).split('` }])')[0].replace('${readerScript}', () => vendor);
  const dom = new JSDOM('<title>Mountain field notes</title><main><article><h1>Mountain field notes</h1>' +
    '<p>Snowgum trees are a familiar sight on the alpine ridges. At the lake we watched the changing light and noted the tracks left in the snow.</p>' +
    '<p>The second snowgum stood by the walking trail, where we stopped to sketch the view and record the weather before heading home.</p></article></main>', {
      url: 'https://example.com/article',
      runScripts: 'outside-only',
    });
  try {
    const article = dom.window.eval(code);
    assert.equal(article.title, 'Mountain field notes');
    assert.ok(article.blocks.some(b => b.text.startsWith('Snowgum trees')));
  } finally { dom.window.close(); }
});

it('Bookmarks displays saved-tab folders and refreshes without mixing ordinary bookmarks', async () => {
  const item = { id: 'a', title: 'Personal page', url: 'https://other.test/' };
  const grouped = { id: 'b', title: 'From a tab', url: 'https://example.com/', tabFolderId: 'f1' };
  const dom = new JSDOM(fs.readFileSync(path.join(source, 'src/renderer/pages/bookmarks.html'), 'utf8'), {
    url: 'https://fixture.invalid/', runScripts: 'outside-only',
  });
  const bookmarks = { roots: { bar: [], other: [item, grouped] }, tabFolders: [{ id: 'f1', name: 'Tabs, today' }] };
  dom.window.eval(fs.readFileSync(path.join(source, 'assets/bookmark-tree.js'), 'utf8'));
  let onChange;
  let moved;
  dom.window.DexPage = { guard: task => task() };
  dom.window.dexerion = {
    on: (event, fn) => { assert.equal(event, 'dex:bookmarks-changed'); onChange = fn; },
    invoke: async (channel, ...args) => {
      if (channel === 'dex:bookmark-move') {
        moved = args;
        bookmarks.roots.other = [item];
        bookmarks.roots.bar = [{ ...grouped, tabFolderId: undefined }];
        bookmarks.tabFolders = [];
        return;
      }
      assert.equal(channel, 'dex:get-state');
      return { bookmarks };
    },
  };
  try {
    for (const script of dom.window.document.querySelectorAll('script:not([src])')) dom.window.eval(script.textContent);
    await flush();
    const $ = id => dom.window.document.getElementById(id);
    assert.match($('tab-folders').querySelector('summary').textContent, /Tabs, today.*1 bookmark/);
    assert.match($('tab-folders').querySelector('.bookmark-link').textContent, /From a tab/);
    assert.match($('other').textContent, /Personal page/);
    assert.doesNotMatch($('other').textContent, /From a tab/);
    $('tab-folders').querySelector('details').open = false;
    onChange();
    await flush();
    assert.equal($('tab-folders').querySelector('details').open, false);
    $('tab-folders').querySelector('.actions button').click();
    await flush();
    assert.deepEqual(moved, ['b', 'bar']);
    assert.equal($('tab-folders').childElementCount, 0);
    assert.match($('bar').textContent, /From a tab/);
  } finally { dom.window.close(); }
});

it('omnibox protects a draft only while editing the active tab', async () => {
  const renderer = path.join(source, 'src/renderer');
  const dom = new JSDOM(fs.readFileSync(path.join(renderer, 'shell.html'), 'utf8'), {
    url: 'file:///dexerion/renderer/shell.html', runScripts: 'outside-only',
  });
  const { window } = dom;
  const { document } = window;
  const address = document.getElementById('omnibox');
  const first = { id: 'first', url: 'https://example.test/initial' };
  const second = { id: 'second', url: 'dexerion://newtab' };
  const subscriptions = new Map();
  const submissions = [];
  const state = active => ({ active, tabs: [{ ...first }, second], extensions: [] });
  const emit = (channel, arg) => {
    for (const handler of subscriptions.get(channel) || []) handler(arg);
  };
  window.dexerion = {
    on(channel, handler) {
      if (!subscriptions.has(channel)) subscriptions.set(channel, []);
      subscriptions.get(channel).push(handler);
    },
    onRendererEvent(channel, handler) { this.on(channel, handler); },
    async invoke(channel, ...args) {
      if (channel === 'dex:get-state') return state('first');
      if (channel === 'dex:navigate') submissions.push(args);
    },
  };

  try {
    window.eval(fs.readFileSync(path.join(renderer, 'shell.js'), 'utf8'));
    await flush();
    assert.equal(address.value, first.url);
    const pointer = () => new window.PointerEvent('pointerdown', { button: 0, isPrimary: true, bubbles: true, cancelable: true });
    assert.equal(address.dispatchEvent(pointer()), false, 'first press should prevent the default caret placement');
    assert.equal(document.activeElement, address);
    assert.deepEqual([address.selectionStart, address.selectionEnd], [0, first.url.length]);
    assert.equal(address.dispatchEvent(pointer()), true, 'later presses should leave caret behavior to Chromium');

    address.value = 'unsubmitted draft';
    address.dispatchEvent(new window.Event('input', { bubbles: true }));
    first.url = 'https://example.test/after-redirect';
    emit('dex:state', state('first'));
    assert.equal(address.value, 'unsubmitted draft');
    emit('dex:omnibox-release', 'second');
    assert.equal(document.activeElement, address, 'a different tab gaining focus must not affect this draft');
    emit('dex:omnibox-release', 'first');
    assert.notEqual(document.activeElement, address);
    assert.equal(address.value, first.url);

    address.focus();
    address.value = 'fresh query';
    address.dispatchEvent(new window.Event('input', { bubbles: true }));
    address.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true }));
    await flush();
    assert.deepEqual(submissions, []);
    address.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flush();
    assert.deepEqual(submissions.map(([tab, input, source]) => [tab, input, source?.source]), [['first', 'fresh query', 'omnibox']]);
    first.url = 'https://example.test/results?q=fresh%20query';
    emit('dex:state', state('first'));
    assert.equal(address.value, first.url);

    address.focus();
    address.value = '!docs';
    address.dispatchEvent(new window.Event('input', { bubbles: true }));
    address.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flush();
    assert.deepEqual(submissions[1].slice(0, 2), ['first', '!docs']);
    assert.equal(submissions[1][2].source, 'typed');

    address.focus();
    address.value = 'another draft';
    address.dispatchEvent(new window.Event('input', { bubbles: true }));
    emit('dex:state', state('second'));
    assert.equal(address.value, '', 'switching tabs must not leak a draft or show the new-tab special URL');
    assert.notEqual(document.activeElement, address);
  } finally { window.close(); }
});
